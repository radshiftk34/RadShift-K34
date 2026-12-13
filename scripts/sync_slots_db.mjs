import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

// Load credentials from .env (never hardcode dead/private URLs)
const envPath = path.resolve(process.cwd(), '.env');
const envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const urlRaw =
  process.env.VITE_SUPABASE_URL ||
  (envText.match(/^VITE_SUPABASE_URL=(.+)$/m)?.[1] || '').trim();
const SUPABASE_URL = urlRaw.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  (envText.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m)?.[1] || '').trim();

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_URL.includes('your-project-id')) {
  console.error('❌ .env 파일에 유효한 VITE_SUPABASE_URL 및 VITE_SUPABASE_ANON_KEY를 설정해주세요.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  console.log('Connecting to Supabase...');
  
  // 1. Fetch current slots
  const { data: currentSlots, error: fetchErr } = await supabase
    .from('rotation_slots')
    .select('*')
    .order('slot_no');
    
  if (fetchErr) {
    console.error('Fetch error:', fetchErr);
    process.exit(1);
  }
  
  console.log('Current slots in DB:', currentSlots?.length || 0);
  for (const s of currentSlots || []) {
    console.log(`Slot ${s.slot_no}: ${s.member_name} (${s.work_start_date} ~ ${s.work_end_date || '9999-12-31'}, ${s.status})`);
  }

  // 2. Prepare target slot members including Jeong Yeong-cheol
  const targetMembers = [
    {
      slot_no: 1,
      unit: '3호기',
      member_name: '최창호',
      phone: '010-1123-1001',
      telegram_id: '@choi_hp',
      email: 'choi@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '2026-12-31',
      termination_reason: '2026년 고정순번 ① (2027년 퇴직/교체)',
      status: '교체완료',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 1,
      unit: '3호기',
      member_name: '정영철',
      phone: '010-7182-1001',
      telegram_id: '@jeong_yc',
      email: 'jeong_yc@khnp.co.kr',
      work_start_date: '2027-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '2027-01-01 최창호 후임 신규 교체 투입 (정상 9인 체제)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 2,
      unit: '3호기',
      member_name: '손정기',
      phone: '010-5923-2002',
      telegram_id: '@son_hp',
      email: 'son@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 3,
      unit: '3호기',
      member_name: '박경욱',
      phone: '010-8274-3003',
      telegram_id: '@park_hp',
      email: 'park@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 4,
      unit: '3호기',
      member_name: '임원택',
      phone: '010-4491-4004',
      telegram_id: '@lim_hp',
      email: 'lim@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 5,
      unit: '4호기',
      member_name: '나상흠',
      phone: '010-5512-5001',
      telegram_id: '@na_hp',
      email: 'na@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '2026-12-31',
      termination_reason: '2026년 고정순번 ⑤ (2026말 정년퇴직)',
      status: '퇴직',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 5,
      unit: '4호기',
      member_name: '박상현',
      phone: '010-7712-5005',
      telegram_id: '@park_sh',
      email: 'park_sh@khnp.co.kr',
      work_start_date: '2027-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '2027-01-01 나상흠 후임 임피 교체 투입',
      status: '임금피크',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 6,
      unit: '4호기',
      member_name: '권재호',
      phone: '010-6318-6006',
      telegram_id: '@kwon_hp',
      email: 'kwon@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 7,
      unit: '4호기',
      member_name: '이근현',
      phone: '010-9182-7007',
      telegram_id: '@lee_hp',
      email: 'lee@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 8,
      unit: '4호기',
      member_name: '신욱제',
      phone: '010-3841-1008',
      telegram_id: '@shin_hp',
      email: 'shin@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (고정순번 ⑧ 본래 슬롯)',
      status: '재직중',
      updated_at: new Date().toISOString()
    },
    {
      slot_no: 9,
      unit: '4호기',
      member_name: '송명관',
      phone: '010-2234-9009',
      telegram_id: '@song_hp',
      email: 'song@khnp.co.kr',
      work_start_date: '2026-01-01',
      work_end_date: '9999-12-31',
      termination_reason: '재직중 (정상 근무 / 통상Day)',
      status: '재직중',
      updated_at: new Date().toISOString()
    }
  ];

  console.log('Upserting target members to rotation_slots table in shared DB...');
  const { error: upsertErr } = await supabase
    .from('rotation_slots')
    .upsert(targetMembers, { onConflict: 'slot_no,member_name' });
    
  if (upsertErr) {
    console.error('Upsert error:', upsertErr);
    process.exit(1);
  }
  
  console.log('Successfully upserted slot members to shared DB!');

  // Verify DB state
  const { data: verifiedSlots } = await supabase
    .from('rotation_slots')
    .select('*')
    .order('slot_no');
    
  console.log('--- VERIFIED DB SLOTS ---');
  for (const s of verifiedSlots || []) {
    console.log(`[Slot ${s.slot_no}] ${s.member_name} (${s.work_start_date}~${s.work_end_date || '계속'}) - ${s.termination_reason}`);
  }
}

main().catch(console.error);
