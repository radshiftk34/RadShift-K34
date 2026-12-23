import { supabase, isSupabaseConfigured } from './supabaseClient';
export { isSupabaseConfigured };
import { ShiftCode, Holiday } from '../engine/types';
import { SlotMemberData } from '../components/SlotMemberAdmin';
import { HOLIDAYS_2026, HOLIDAYS_2027 } from '../engine/holidays';

export interface TableSchemaCheck {
  table: string;
  label: string;
  exists: boolean;
  rlsProtected?: boolean;
  rowCount?: number;
  error?: string;
}

export interface DbStatus {
  isConfigured: boolean;
  isConnected: boolean;
  pingMs?: number;
  url: string;
  message: string;
  schemaChecks?: TableSchemaCheck[];
  needsMigration?: boolean;
}

/**
 * Checks connection health and table schema status with the shared Supabase PostgreSQL database
 */
export async function checkDbConnection(): Promise<DbStatus> {
  const rawUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const url = rawUrl.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');

  if (!isSupabaseConfigured) {
    return {
      isConfigured: false,
      isConnected: false,
      url: '미설정 (로컬 메모리 모드)',
      message: '.env 파일에 VITE_SUPABASE_URL 및 VITE_SUPABASE_ANON_KEY가 설정되지 않았습니다.',
    };
  }

  const start = performance.now();
  try {
    const { error } = await supabase
      .from('rotation_slots')
      .select('slot_no', { count: 'exact', head: true });

    const pingMs = Math.round(performance.now() - start);

    if (error) {
      return {
        isConfigured: true,
        isConnected: false,
        pingMs,
        url,
        message: `DB 연결 실패: ${error.message} (Supabase 프로젝트 활성화 및 complete_setup.sql 실행 여부를 확인하세요)`,
      };
    }

    // Inspect core + new v1.6 Zero-Trust RLS tables (avoid head:true so missing tables surface cleanly)
    const targetTables: Array<{ table: string; label: string; probeCol: string; rlsStrict?: boolean }> = [
      { table: 'rotation_slots', label: '9슬롯 인원 (공용)', probeCol: 'slot_no' },
      { table: 'shift_overrides', label: '2-Layer 수동변경 (공용)', probeCol: 'cell_key' },
      { table: 'leave_relief_requests', label: '휴가·대근 신청 (RLS 보호)', probeCol: 'constraint_tier', rlsStrict: true },
      { table: 'work_records_history', label: '2026~2027 근태 원장 (RLS 보호)', probeCol: 'relief_shift_key', rlsStrict: true },
      { table: 'user_dc_strategy_profiles', label: '개인 DB→DC 설정 (본인전용 RLS)', probeCol: 'user_id', rlsStrict: true },
      { table: 'user_dc_planned_actions', label: '개인 DC 대근플랜 (본인전용 RLS)', probeCol: 'id', rlsStrict: true },
    ];

    const schemaChecks: TableSchemaCheck[] = await Promise.all(
      targetTables.map(async ({ table, label, probeCol, rlsStrict }) => {
        const { count, error: tErr } = await supabase
          .from(table)
          .select(probeCol, { count: 'exact' })
          .limit(1);
        if (tErr) {
          // 42501 on strict RLS tables means the table EXISTS and anon access is securely blocked!
          if (tErr.code === '42501' && rlsStrict) {
            return {
              table,
              label,
              exists: true,
              rlsProtected: true,
            };
          }
          const isMissing =
            tErr.code === '42P01' ||
            tErr.code === '42703' ||
            tErr.code === 'PGRST205' ||
            tErr.message.includes('Could not find the table') ||
            tErr.message.includes('does not exist');
          return {
            table,
            label,
            exists: !isMissing,
            error: isMissing
              ? '테이블/컬럼 미생성 (마이그레이션 SQL 실행 필요)'
              : tErr.message,
          };
        }
        return { table, label, exists: true, rowCount: count ?? 0 };
      })
    );

    const needsMigration = schemaChecks.some((c) => !c.exists);

    return {
      isConfigured: true,
      isConnected: true,
      pingMs,
      url,
      schemaChecks,
      needsMigration,
      message: needsMigration
        ? `공유 DB 연결 성공(${pingMs}ms) — 단, Zero-Trust 개인정보 RLS 및 신규 테이블 적용을 위해 마이그레이션 SQL 실행이 필요합니다.`
        : `공유 PostgreSQL DB 및 Zero-Trust 개인정보 RLS 스키마가 모두 정상 적용되었습니다. (지연시간: ${pingMs}ms)`,
    };
  } catch (err: any) {
    return {
      isConfigured: true,
      isConnected: false,
      url,
      message: `네트워크 또는 호스트 접근 오류: ${err.message} (Supabase 프로젝트가 일시중지/삭제되었거나 URL 오타인지 확인하세요)`,
    };
  }
}

export interface RemoteOverrideRow {
  cell_key: string;
  target_date: string;
  slot_no: number;
  member_name: string;
  orig_code: string;
  new_code: ShiftCode;
  note?: string | null;
}

/**
 * Fetch full 2-Layer manual shift override rows (including note metadata) from DB
 */
export async function fetchRemoteOverrideRows(): Promise<RemoteOverrideRow[]> {
  if (!isSupabaseConfigured) return [];

  try {
    const { data, error } = await supabase.from('shift_overrides').select('*');
    if (error || !data) return [];
    return data as RemoteOverrideRow[];
  } catch {
    return [];
  }
}

/**
 * Fetch 2-Layer manual shift overrides from DB
 */
export async function fetchRemoteOverrides(): Promise<Record<string, ShiftCode>> {
  const rows = await fetchRemoteOverrideRows();
  const map: Record<string, ShiftCode> = {};
  for (const row of rows) {
    map[row.cell_key] = row.new_code as ShiftCode;
  }
  return map;
}

/**
 * Save single cell override to DB
 */
export async function saveRemoteOverride(
  dateStr: string,
  slotNo: number,
  memberName: string,
  origCode: string,
  newCode: ShiftCode,
  note?: string
): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  const cell_key = `${dateStr}_${slotNo}`;
  try {
    const { error } = await supabase.from('shift_overrides').upsert(
      {
        cell_key,
        target_date: dateStr,
        slot_no: slotNo,
        member_name: memberName,
        orig_code: origCode,
        new_code: newCode,
        note: note || '관리자 수동 조정',
        created_by: '관리자',
      },
      { onConflict: 'cell_key' }
    );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Delete one or more manual shift overrides from Supabase DB
 */
export async function deleteRemoteOverrides(cellKeys: string[]): Promise<boolean> {
  if (!isSupabaseConfigured || cellKeys.length === 0) return false;

  try {
    const { error } = await supabase
      .from('shift_overrides')
      .delete()
      .in('cell_key', cellKeys);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Delete all manual shift overrides from Supabase DB
 */
export async function deleteAllRemoteOverrides(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  try {
    const { error } = await supabase
      .from('shift_overrides')
      .delete()
      .neq('cell_key', '');
    return !error;
  } catch {
    return false;
  }
}

/**
 * Fetch 1~9 Slots & Member Configurations from DB
 */
export async function fetchRemoteSlots(): Promise<SlotMemberData[] | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const { data, error } = await supabase
      .from('rotation_slots')
      .select('*')
      .order('slot_no', { ascending: true });

    if (error || !data || data.length === 0) return null;

    return data.map((r) => ({
      id: `slot-${r.slot_no}-${r.member_name}-${r.work_start_date || 'default'}`,
      slotNo: r.slot_no,
      unit: r.unit as '3호기' | '4호기',
      name: r.member_name,
      phone: r.phone || '',
      telegramId: r.telegram_id || '',
      email: r.email || '',
      workStartDate: r.work_start_date || '2026-01-01',
      workEndDate: r.work_end_date || '9999-12-31',
      terminationReason: r.termination_reason || '재직중',
      status: (r.status || '재직중') as any,
      role: 'L2_HP',
      accountStatus: 'approved',
    }));
  } catch {
    return null;
  }
}

/**
 * Save Slots & Member Configurations to DB (All slots batch)
 */
export async function saveRemoteSlots(slots: SlotMemberData[]): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, error: 'Supabase가 설정되지 않았습니다.' };

  const rows = slots.map((s) => ({
    slot_no: s.slotNo,
    unit: s.unit,
    member_name: s.name,
    phone: s.phone,
    telegram_id: s.telegramId,
    email: s.email,
    work_start_date: s.workStartDate,
    work_end_date: s.workEndDate || null,
    termination_reason: s.terminationReason,
    status: s.status,
    updated_at: new Date().toISOString(),
  }));

  try {
    const { error } = await supabase
      .from('rotation_slots')
      .upsert(rows, { onConflict: 'slot_no,member_name' });
    if (error) {
      console.error('saveRemoteSlots error:', error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Save or Update a single slot member immediately to DB
 */
export async function saveSingleRemoteSlot(
  member: SlotMemberData,
  originalSlotNo?: number,
  originalName?: string
): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured) {
    return { success: false, error: 'Supabase가 설정되지 않았습니다.' };
  }

  try {
    // If slotNo or member name was changed, delete the previous record first
    if (
      originalSlotNo &&
      originalName &&
      originalName.trim() &&
      (originalSlotNo !== member.slotNo || originalName !== member.name)
    ) {
      await supabase
        .from('rotation_slots')
        .delete()
        .eq('slot_no', originalSlotNo)
        .eq('member_name', originalName);
    }

    const row = {
      slot_no: member.slotNo,
      unit: member.unit,
      member_name: member.name,
      phone: member.phone,
      telegram_id: member.telegramId,
      email: member.email,
      work_start_date: member.workStartDate,
      work_end_date: member.workEndDate || null,
      termination_reason: member.terminationReason,
      status: member.status,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('rotation_slots')
      .upsert([row], { onConflict: 'slot_no,member_name' });

    if (error) {
      console.error('saveSingleRemoteSlot error:', error);
      return { success: false, error: error.message };
    }

    await recordRemoteAuditLog(
      'UPDATE_SLOT_MEMBER',
      `[Slot ${member.slotNo}] ${member.name} 인원 정보 수정/저장 (${member.unit}, ${member.workStartDate}~${member.workEndDate || '9999-12-31'})`,
      member.name
    );

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Delete a single slot member from DB
 */
export async function deleteRemoteSlot(slotNo: number, memberName: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  try {
    const { error } = await supabase
      .from('rotation_slots')
      .delete()
      .eq('slot_no', slotNo)
      .eq('member_name', memberName);

    if (!error) {
      await recordRemoteAuditLog(
        'DELETE_SLOT_MEMBER',
        `[Slot ${slotNo}] ${memberName} 근무 이력 삭제`,
        memberName
      );
    }

    return !error;
  } catch {
    return false;
  }
}

/**
 * Fetch Holidays for Year from DB
 */
export async function fetchRemoteHolidays(year: number): Promise<Holiday[] | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const { data, error } = await supabase
      .from('holidays')
      .select('*')
      .eq('year', year)
      .order('holiday_date', { ascending: true });

    if (error || !data || data.length === 0) return null;

    return data.map((r) => ({
      dateStr: r.holiday_date,
      name: r.name,
      isSubstitute: r.is_substitute,
    }));
  } catch {
    return null;
  }
}

/**
 * Save Holidays to DB
 */
export async function saveRemoteHolidays(year: number, holidays: Holiday[]): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  const rows = holidays.map((h) => ({
    holiday_date: h.dateStr,
    name: h.name,
    is_substitute: Boolean(h.isSubstitute),
    year: year,
  }));

  try {
    const { error } = await supabase
      .from('holidays')
      .upsert(rows, { onConflict: 'holiday_date' });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Record Action to Audit Logs
 */
export async function recordRemoteAuditLog(
  actionType: string,
  description: string,
  target?: string
): Promise<void> {
  if (!isSupabaseConfigured) return;

  try {
    await supabase.from('audit_logs').insert({
      action_type: actionType,
      description: description,
      target: target || null,
    });
  } catch {
    // silent fail for audit logs
  }
}

/**
 * Seed all master data to the shared Supabase DB
 */
export async function seedAllMasterDataToDb(
  slots: SlotMemberData[],
  holidays: Holiday[],
  year: number
): Promise<{ success: boolean; message: string }> {
  if (!isSupabaseConfigured) {
    return {
      success: false,
      message: 'Supabase가 설정되지 않았습니다. .env 파일에 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 입력해주세요.',
    };
  }

  try {
    // 1. Slots
    const slotRes = await saveRemoteSlots(slots);
    if (!slotRes.success) {
      return { success: false, message: `슬롯 인원 데이터 저장에 실패했습니다: ${slotRes.error || ''}` };
    }

    // 2. Holidays (Save both 2026 and 2027 holidays)
    await saveRemoteHolidays(2026, HOLIDAYS_2026);
    await saveRemoteHolidays(2027, HOLIDAYS_2027);
    if (year !== 2026 && year !== 2027 && holidays.length > 0) {
      await saveRemoteHolidays(year, holidays);
    }

    // 3. Scenarios (2026 Normal 9-person & 2027 8+1 Support mode)
    const scenarioList: Array<Record<string, any>> = [
      {
        name: '2026년 9인 정상 운영 시나리오',
        mode: 'NORMAL_9',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
        vacant_slot_no: null,
        temp_cover_slot_no: null,
        support_name: null,
        support_department: null,
        support_start_date: null,
        support_end_date: null,
        is_active: true,
      },
      {
        name: '2027년 8+1 방안부 지원 및 9인 원복 시나리오',
        mode: 'EIGHT_PLUS_DAYTIME',
        start_date: '2027-01-01',
        end_date: '2027-12-31',
        vacant_slot_no: 1,
        temp_cover_slot_no: 8,
        support_name: '방안부지원',
        support_department: '방사선안전부',
        support_start_date: '2027-01-04',
        support_end_date: '2027-03-07',
        is_active: true,
      },
    ];

    for (const sc of scenarioList) {
      const { data: existing } = await supabase.from('scenarios').select('id').eq('name', sc.name);
      if (existing && existing.length > 0) {
        await supabase.from('scenarios').update(sc as any).eq('id', existing[0].id);
      } else {
        await supabase.from('scenarios').insert(sc as any);
      }
    }

    // 4. Audit Log
    await recordRemoteAuditLog(
      'SEED_DATABASE',
      '관리자가 2026/2027 슬롯, 법정공휴일(지방선거 포함), 9인 정상/8+1 시나리오 마스터 데이터를 공유 DB에 전체 업로드함'
    );

    return {
      success: true,
      message: '공유 데이터베이스(Supabase)에 2026 및 2027년 슬롯, 공휴일, 시나리오 마스터 데이터가 성공적으로 저장되었습니다!',
    };
  } catch (err: any) {
    return {
      success: false,
      message: `DB 저장 중 오류 발생: ${err.message}`,
    };
  }
}
