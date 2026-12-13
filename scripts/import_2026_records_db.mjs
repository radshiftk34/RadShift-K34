import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

/**
 * RadShift_K34 Zero-Trust 2026 Work Records Importer
 *
 * [개인정보 보호 원칙]
 * 1. 비로그인(anon) 키 단독으로는 work_records_history에 절대 쓰기 불가 (DB RLS 차단).
 * 2. 아래 두 가지 인증 방식 중 하나를 반드시 사용:
 *    - 방식 A (권장 · 관리자 JWT): SUPABASE_ADMIN_EMAIL + SUPABASE_ADMIN_PASSWORD 환경변수
 *    - 방식 B (서버 전용 키):      SUPABASE_SERVICE_ROLE_KEY 환경변수 (절대 .env 커밋 금지)
 * 3. 기본값으로 실명을 제거하고 슬롯 익명코드(HP-01~HP-09)로 비식별화하여 DB에 적재합니다.
 *    (--keep-names 옵션을 명시한 경우에만 실명 유지, --mask-sensitive 옵션 시 질병/돌봄 휴가 사유도 비공개 치환)
 */

const args = process.argv.slice(2);
const fileArg = args.find((a) => !a.startsWith('--'));
const keepNames = args.includes('--keep-names');
const maskSensitive = args.includes('--mask-sensitive');

if (!fileArg) {
  console.error(
    '사용법: node scripts/import_2026_records_db.mjs <path-to-json> [--mask-sensitive] [--keep-names]'
  );
  console.error('인증 환경변수: SUPABASE_ADMIN_EMAIL + SUPABASE_ADMIN_PASSWORD 또는 SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const envPath = path.resolve(process.cwd(), '.env');
const envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const urlRaw =
  process.env.VITE_SUPABASE_URL ||
  (envText.match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1] || '').trim();
const SUPABASE_URL = urlRaw.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  (envText.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m)?.[1] || '').trim();
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_EMAIL = process.env.SUPABASE_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.SUPABASE_ADMIN_PASSWORD || '';

if (!SUPABASE_URL) {
  console.error('❌ .env에 VITE_SUPABASE_URL이 설정되지 않았습니다.');
  process.exit(1);
}

if (!SERVICE_ROLE_KEY && (!ADMIN_EMAIL || !ADMIN_PASSWORD)) {
  console.error(
    '🔒 [보안 차단] work_records_history는 개인 근태 정보이므로 anon 키만으로 적재할 수 없습니다.'
  );
  console.error(
    '   SUPABASE_ADMIN_EMAIL / SUPABASE_ADMIN_PASSWORD (승인된 L3 관리자 계정) 또는 SUPABASE_SERVICE_ROLE_KEY를 지정하세요.'
  );
  process.exit(1);
}

const SENSITIVE_KEYWORDS = ['질병', '병가', '돌봄', '경조', '산재', '난임', '출산'];
const getAlias = (slotNo) => `HP-${String(slotNo).padStart(2, '0')}`;

const jsonData = JSON.parse(fs.readFileSync(path.resolve(fileArg), 'utf8'));
const records = Array.isArray(jsonData) ? jsonData : jsonData.records || [];

// Build name -> slot_no lookup so counterpart names are also cleanly pseudonymized
const nameToSlot = {};
for (const r of records) {
  if (r.worker_name && r.slot_no >= 1 && r.slot_no <= 9) {
    nameToSlot[String(r.worker_name).trim()] = Number(r.slot_no);
  }
}

async function main() {
  console.log(`📡 Supabase 연결: ${SUPABASE_URL}`);
  console.log(
    `🔒 프라이버시 모드: 이름 ${keepNames ? '실명 유지(--keep-names)' : 'HP-01~HP-09 비식별화(기본)'}, 민감휴가 사유 ${
      maskSensitive ? '비공개 마스킹(--mask-sensitive)' : '원본 유형 유지(화면 마스킹)'
    }`
  );

  const supabase = createClient(
    SUPABASE_URL,
    SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
    { auth: { persistSession: false } }
  );

  if (!SERVICE_ROLE_KEY) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    });
    if (error || !data.session) {
      console.error('❌ L3 관리자 로그인 실패:', error?.message || '세션 없음');
      process.exit(1);
    }
    console.log(`✓ L3 관리자 인증 완료 (${ADMIN_EMAIL})`);
  } else {
    console.log('✓ Service Role 키 인증 사용');
  }

  console.log(`📦 적재 대상 레코드: ${records.length}건`);

  const rows = records.map((r) => {
    const slotNo = Number(r.slot_no);
    const rawSubType = r.sub_type || (r.record_type === 'RELIEF' ? '대근/특근' : '연차휴가');
    const isSensitive =
      r.record_type === 'LEAVE' && SENSITIVE_KEYWORDS.some((kw) => rawSubType.includes(kw));

    let workerName = r.worker_name || getAlias(slotNo);
    let counterpart = r.matched_counterpart || null;

    if (!keepNames) {
      workerName = getAlias(slotNo);
      if (counterpart) {
        const cpSlot = nameToSlot[String(counterpart).trim()];
        counterpart = cpSlot ? getAlias(cpSlot) : '동료(비식별)';
      }
    }

    return {
      external_id: r.id,
      record_date: r.date,
      slot_no: slotNo,
      worker_name: workerName,
      record_type: r.record_type,
      sub_type: maskSensitive && isSensitive ? '휴가(비공개)' : rawSubType,
      relief_shift: r.relief_shift || null,
      relief_shift_key: r.relief_shift || '',
      time_range: r.time_range || null,
      own_scheduled_shift: r.own_scheduled_shift || 'X',
      unit_no: r.unit_no === 3 ? 3 : 4,
      cycle_phase: r.cycle_phase ?? null,
      matched_counterpart: counterpart,
      same_unit_match: r.same_unit_match ?? null,
      comp_type: r.comp_type || 'OT_PAY',
      status: r.status || 'APPROVED',
    };
  });

  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const { error } = await supabase
      .from('work_records_history')
      .upsert(chunk, { onConflict: 'record_date,slot_no,record_type,relief_shift_key' });
    if (error) {
      console.error(`❌ Upsert 실패 (offset ${i}):`, error.message);
      process.exit(1);
    }
    console.log(`  ✓ ${Math.min(i + 100, rows.length)} / ${rows.length}건 Upsert 완료`);
  }

  const { count } = await supabase
    .from('work_records_history')
    .select('id', { count: 'exact' })
    .limit(1);
  console.log(`✅ 최종 검증: 원격 work_records_history 테이블 총 ${count}건 저장됨!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
