import { supabase, isSupabaseConfigured } from './supabaseClient';
import { CoreShift, WorkRecord } from '../engine/reliefEngine';
import { ShiftCode } from '../engine/types';
import { recordRemoteAuditLog, RemoteOverrideRow } from './dbSyncService';
import { getAliasCode, sanitizeWorkRecordsForStorage } from '../utils/privacy';

const STORAGE_KEY = 'radshift_work_records_history_v1';

export interface LeaveReliefJsonFile {
  meta?: {
    project?: string;
    service?: string;
    source?: string;
    total_leaves?: number;
    total_reliefs?: number;
    same_unit_match_rate_pct?: number;
  };
  workers?: Array<{ slot_no: number; name: string }>;
  records: WorkRecord[];
}

export interface WorkRecordsImportPreview {
  isValid: boolean;
  error?: string;
  sourceLabel: string;
  totalRecords: number;
  totalLeaves: number;
  totalReliefs: number;
  octToDec2026Count: number;
  leavesBySubType: Record<string, number>;
  reliefsByShift: Record<CoreShift, number>;
  sameUnitMatchRatePct: number;
  records: WorkRecord[];
}

export function getRecordDedupKey(r: Pick<WorkRecord, 'date' | 'slot_no' | 'record_type' | 'relief_shift'>): string {
  return `${r.date}__${r.slot_no}__${r.record_type}__${r.relief_shift || ''}`;
}

export function loadLocalWorkRecords(): WorkRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalWorkRecords(records: WorkRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (err) {
    console.error('Failed to save work records locally:', err);
  }
}

export function mergeWorkRecords(existing: WorkRecord[], incoming: WorkRecord[]): WorkRecord[] {
  const map = new Map<string, WorkRecord>();
  for (const r of existing) {
    map.set(getRecordDedupKey(r), r);
  }
  for (const r of incoming) {
    map.set(getRecordDedupKey(r), {
      ...r,
      comp_type: r.comp_type || 'OT_PAY',
      status: r.status || 'APPROVED',
    });
  }
  return Array.from(map.values()).sort(
    (a, b) => a.date.localeCompare(b.date) || a.slot_no - b.slot_no || a.record_type.localeCompare(b.record_type)
  );
}

export interface PairedRestoreResult {
  nextOverrides: Record<string, ShiftCode>;
  nextWorkRecords: WorkRecord[];
  removedOverrideKeys: string[];
  /** All override cell_keys (including counterpart) that should also be deleted from remote DB */
  targetOverrideKeys: string[];
  removedRecordIds: string[];
  removedRecords: WorkRecord[];
}

function matchesCounterpart(
  counterpartLabel: string | null | undefined,
  candidate: Pick<WorkRecord, 'slot_no' | 'worker_name'>,
  slotNameByDate?: Record<number, string>
): boolean {
  if (!counterpartLabel) return false;
  const label = counterpartLabel.trim();
  if (!label) return false;
  const candidateNames = [
    candidate.worker_name?.trim(),
    `Slot ${candidate.slot_no}`,
    getAliasCode(candidate.slot_no),
    slotNameByDate?.[candidate.slot_no]?.trim(),
  ].filter(Boolean);
  return candidateNames.includes(label);
}

/**
 * Restore a manual override together with its paired LEAVE <-> RELIEF counterpart
 * and remove the matching WorkRecord entries so both the override list and calendar stay in sync.
 */
export function resolvePairedOverrideRestore(
  overrideKey: string,
  overrides: Record<string, ShiftCode>,
  workRecords: WorkRecord[],
  slotNameByDate?: Record<number, string>,
  preferredRecordId?: string
): PairedRestoreResult {
  const [dateStr, slotNoStr] = overrideKey.split('_');
  const slotNo = Number(slotNoStr);

  if (!dateStr || Number.isNaN(slotNo)) {
    const nextOverrides = { ...overrides };
    const removedOverrideKeys: string[] = [];
    if (overrideKey in nextOverrides) {
      delete nextOverrides[overrideKey];
      removedOverrideKeys.push(overrideKey);
    }
    return {
      nextOverrides,
      nextWorkRecords: workRecords,
      removedOverrideKeys,
      targetOverrideKeys: [overrideKey],
      removedRecordIds: [],
      removedRecords: [],
    };
  }

  const targetCode = overrides[overrideKey];
  const dayRecords = workRecords.filter(
    (r) => r.date === dateStr && r.status !== 'CANCELLED'
  );

  // 1. Identify primary WorkRecord for the clicked override / record
  let primaryRecord: WorkRecord | undefined;
  if (preferredRecordId) {
    primaryRecord = dayRecords.find((r) => r.id === preferredRecordId);
  }
  if (!primaryRecord) {
    if (targetCode === '연차') {
      primaryRecord =
        dayRecords.find((r) => r.slot_no === slotNo && r.record_type === 'LEAVE') ||
        dayRecords.find((r) => r.slot_no === slotNo);
    } else if (targetCode && targetCode !== 'X') {
      primaryRecord =
        dayRecords.find(
          (r) =>
            r.slot_no === slotNo &&
            r.record_type === 'RELIEF' &&
            r.relief_shift === targetCode
        ) ||
        dayRecords.find((r) => r.slot_no === slotNo && r.record_type === 'RELIEF') ||
        dayRecords.find((r) => r.slot_no === slotNo);
    } else {
      primaryRecord = dayRecords.find((r) => r.slot_no === slotNo);
    }
  }

  // 2. Identify paired counterpart WorkRecord (LEAVE <-> RELIEF)
  let counterpartRecord: WorkRecord | undefined;
  if (primaryRecord) {
    const oppositeType = primaryRecord.record_type === 'LEAVE' ? 'RELIEF' : 'LEAVE';
    if (primaryRecord.pair_id) {
      counterpartRecord = dayRecords.find(
        (r) => r.id !== primaryRecord!.id && r.pair_id === primaryRecord!.pair_id
      );
    }
    if (!counterpartRecord) {
      counterpartRecord = dayRecords.find(
        (r) =>
          r.id !== primaryRecord!.id &&
          r.record_type === oppositeType &&
          r.slot_no !== primaryRecord!.slot_no &&
          (matchesCounterpart(primaryRecord!.matched_counterpart, r, slotNameByDate) ||
            matchesCounterpart(r.matched_counterpart, primaryRecord!, slotNameByDate))
      );
    }
  }

  // 3. Collect override keys to remove
  const overrideKeysToRemove = new Set<string>([overrideKey]);
  if (counterpartRecord) {
    overrideKeysToRemove.add(`${dateStr}_${counterpartRecord.slot_no}`);
  } else {
    // Fallback: if overrides on the same date have a unique LEAVE <-> RELIEF counterpart
    const sameDateOtherEntries = Object.entries(overrides).filter(([k]) => {
      const [d] = k.split('_');
      return d === dateStr && k !== overrideKey;
    });

    if (targetCode === '연차') {
      const reliefCandidates = sameDateOtherEntries.filter(
        ([, code]) => code !== '연차' && code !== 'X'
      );
      if (reliefCandidates.length === 1) {
        overrideKeysToRemove.add(reliefCandidates[0][0]);
      }
    } else if (targetCode && targetCode !== 'X') {
      const leaveCandidates = sameDateOtherEntries.filter(([, code]) => code === '연차');
      if (leaveCandidates.length === 1) {
        overrideKeysToRemove.add(leaveCandidates[0][0]);
      }
    }
  }

  // 4. Collect WorkRecord IDs to remove
  const recordIdsToRemove = new Set<string>();
  if (primaryRecord) recordIdsToRemove.add(primaryRecord.id);
  if (counterpartRecord) recordIdsToRemove.add(counterpartRecord.id);

  for (const key of overrideKeysToRemove) {
    if (key === overrideKey) continue;
    const [, otherSlotStr] = key.split('_');
    const otherSlot = Number(otherSlotStr);
    if (Number.isNaN(otherSlot)) continue;
    const otherCode = overrides[key];
    const desiredType = otherCode === '연차' ? 'LEAVE' : 'RELIEF';
    const matchedOther = dayRecords.find(
      (r) => r.slot_no === otherSlot && r.record_type === desiredType
    );
    if (matchedOther) {
      recordIdsToRemove.add(matchedOther.id);
    }
  }

  const nextOverrides = { ...overrides };
  const removedOverrideKeys: string[] = [];
  for (const key of overrideKeysToRemove) {
    if (key in nextOverrides) {
      delete nextOverrides[key];
      removedOverrideKeys.push(key);
    }
  }

  const removedRecords =
    recordIdsToRemove.size > 0
      ? workRecords.filter((r) => recordIdsToRemove.has(r.id))
      : [];

  const nextWorkRecords =
    recordIdsToRemove.size > 0
      ? workRecords.filter((r) => !recordIdsToRemove.has(r.id))
      : workRecords;

  return {
    nextOverrides,
    nextWorkRecords,
    removedOverrideKeys,
    targetOverrideKeys: Array.from(overrideKeysToRemove),
    removedRecordIds: Array.from(recordIdsToRemove),
    removedRecords,
  };
}

/**
 * Upsert one or more newly created work records directly into Supabase work_records_history
 * so leave reasons (e.g. 출장/교육/연차) and leave-relief pairs survive logout/login and cross-device sync.
 */
export async function upsertWorkRecordsRemote(records: WorkRecord[]): Promise<boolean> {
  if (!isSupabaseConfigured || records.length === 0) return false;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return false;

    const rows = records.map((r) => ({
      external_id: r.id,
      record_date: r.date,
      slot_no: r.slot_no,
      worker_name: r.worker_name,
      record_type: r.record_type,
      sub_type: r.sub_type,
      relief_shift: r.relief_shift || null,
      relief_shift_key: r.relief_shift || '',
      time_range: r.time_range || null,
      own_scheduled_shift: r.own_scheduled_shift || 'X',
      unit_no: r.unit_no,
      cycle_phase: r.cycle_phase ?? null,
      matched_counterpart: r.matched_counterpart || null,
      same_unit_match: r.same_unit_match ?? null,
      comp_type: r.comp_type || 'OT_PAY',
      status: r.status || 'APPROVED',
      created_by: session.user.id,
    }));

    const { error } = await supabase
      .from('work_records_history')
      .upsert(rows, { onConflict: 'record_date,slot_no,record_type,relief_shift_key' });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Reconstruct missing WorkRecord pairs from Supabase shift_overrides note metadata
 * (e.g. "출장 (대근: S9)" + "대근 투입 [N] (결원: S5)") so existing overrides saved before
 * remote work_records_history sync still preserve exact leave reasons and paired cards.
 */
export function synthesizeWorkRecordsFromRemoteOverrides(
  overrideRows: RemoteOverrideRow[],
  existingRecords: WorkRecord[]
): WorkRecord[] {
  if (!overrideRows || overrideRows.length === 0) return [];

  const existingKeys = new Set(existingRecords.map((r) => getRecordDedupKey(r)));
  const rowsByDate: Record<string, RemoteOverrideRow[]> = {};
  for (const row of overrideRows) {
    if (!row.target_date) continue;
    if (!rowsByDate[row.target_date]) rowsByDate[row.target_date] = [];
    rowsByDate[row.target_date].push(row);
  }

  const synthesized: WorkRecord[] = [];

  for (const [dateStr, rows] of Object.entries(rowsByDate)) {
    const dow = ['일', '월', '화', '수', '목', '금', '토'][new Date(dateStr + 'T00:00:00Z').getUTCDay()] || '';

    for (const row of rows) {
      const note = (row.note || '').trim();
      if (row.new_code === '연차') {
        // Parse e.g. "출장 (대근: S9)" or "연차휴가 (대근: S5)" or "출장 (대근 미배정)"
        const leaveMatch = note.match(/^(.+?)\s*\(대근:\s*S(\d+)\)$/);
        const unmatchedLeaveMatch = note.match(/^(.+?)\s*\(대근\s*미배정\)$/);
        const subType = (leaveMatch?.[1] || unmatchedLeaveMatch?.[1] || '연차휴가').trim();
        const reliefSlotNo = leaveMatch ? Number(leaveMatch[2]) : null;
        const reliefRow = reliefSlotNo
          ? rows.find((r) => r.slot_no === reliefSlotNo && r.new_code !== '연차')
          : undefined;
        const pairId = reliefSlotNo
          ? `ovr-pair-${dateStr}-S${row.slot_no}-S${reliefSlotNo}`
          : null;

        const rec: WorkRecord = {
          id: `ovr-leave-${dateStr}-S${row.slot_no}`,
          date: dateStr,
          weekday: dow,
          worker_name: row.member_name || `Slot ${row.slot_no}`,
          slot_no: row.slot_no,
          record_type: 'LEAVE',
          sub_type: subType,
          time_range: null,
          relief_shift: null,
          own_scheduled_shift: row.orig_code || 'D',
          unit_no: row.slot_no <= 4 ? 3 : 4,
          cycle_phase: null,
          matched_counterpart: reliefRow?.member_name || (reliefSlotNo ? `Slot ${reliefSlotNo}` : null),
          same_unit_match: reliefSlotNo ? (row.slot_no <= 4) === (reliefSlotNo <= 4) : null,
          comp_type: 'OT_PAY',
          status: 'APPROVED',
          pair_id: pairId,
        };
        if (!existingKeys.has(getRecordDedupKey(rec))) {
          synthesized.push(rec);
          existingKeys.add(getRecordDedupKey(rec));
        }
      } else if (note.startsWith('대근')) {
        // Parse e.g. "대근 투입 [N] (결원: S5)" or "대근 단독 투입 [N]"
        const shiftMatch = note.match(/\[([DAN])\]/);
        const reqMatch = note.match(/결원:\s*S(\d+)/);
        const reliefShift = (shiftMatch?.[1] ||
          (row.new_code === 'A' || row.new_code === 'N' ? row.new_code : 'D')) as CoreShift;
        const reqSlotNo = reqMatch ? Number(reqMatch[1]) : null;
        const reqRow = reqSlotNo
          ? rows.find((r) => r.slot_no === reqSlotNo && r.new_code === '연차')
          : undefined;
        const pairId = reqSlotNo ? `ovr-pair-${dateStr}-S${reqSlotNo}-S${row.slot_no}` : null;
        const timeRange =
          reliefShift === 'N' ? '00:00~08:00' : reliefShift === 'A' ? '16:00~24:00' : '08:00~16:00';

        const rec: WorkRecord = {
          id: `ovr-relief-${dateStr}-S${row.slot_no}-${reliefShift}`,
          date: dateStr,
          weekday: dow,
          worker_name: row.member_name || `Slot ${row.slot_no}`,
          slot_no: row.slot_no,
          record_type: 'RELIEF',
          sub_type: '대근/특근',
          time_range: timeRange,
          relief_shift: reliefShift,
          own_scheduled_shift: row.orig_code || 'X',
          unit_no: reqSlotNo ? (reqSlotNo <= 4 ? 3 : 4) : row.slot_no <= 4 ? 3 : 4,
          cycle_phase: null,
          matched_counterpart: reqRow?.member_name || (reqSlotNo ? `Slot ${reqSlotNo}` : null),
          same_unit_match: reqSlotNo ? (row.slot_no <= 4) === (reqSlotNo <= 4) : null,
          comp_type: 'OT_PAY',
          status: 'APPROVED',
          pair_id: pairId,
        };
        if (!existingKeys.has(getRecordDedupKey(rec))) {
          synthesized.push(rec);
          existingKeys.add(getRecordDedupKey(rec));
        }
      }
    }
  }

  return synthesized;
}

/**
 * Delete specific work records from Supabase work_records_history (when authenticated)
 */
export async function deleteRemoteWorkRecords(records: WorkRecord[]): Promise<boolean> {
  if (!isSupabaseConfigured || records.length === 0) return false;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return false;

    for (const r of records) {
      await supabase
        .from('work_records_history')
        .delete()
        .eq('record_date', r.date)
        .eq('slot_no', r.slot_no)
        .eq('record_type', r.record_type)
        .eq('relief_shift_key', r.relief_shift || '');
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate and summarize an uploaded RadShift_K34_2026_Leave_Relief_Data.json file
 */
export function parseAndValidateWorkRecordsJson(jsonText: string): WorkRecordsImportPreview {
  const emptyFail = (error: string): WorkRecordsImportPreview => ({
    isValid: false,
    error,
    sourceLabel: '',
    totalRecords: 0,
    totalLeaves: 0,
    totalReliefs: 0,
    octToDec2026Count: 0,
    leavesBySubType: {},
    reliefsByShift: { N: 0, D: 0, A: 0 },
    sameUnitMatchRatePct: 0,
    records: [],
  });

  try {
    const parsed = JSON.parse(jsonText) as LeaveReliefJsonFile | WorkRecord[];
    const rawRecords = Array.isArray(parsed) ? parsed : parsed?.records;

    if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
      return emptyFail('유효한 records 배열이 비어있거나 형식이 올바르지 않습니다.');
    }

    const normalized: WorkRecord[] = [];
    const leavesBySubType: Record<string, number> = {};
    const reliefsByShift: Record<CoreShift, number> = { N: 0, D: 0, A: 0 };
    let totalLeaves = 0;
    let totalReliefs = 0;
    let octToDec2026Count = 0;
    let matchedPairs = 0;
    let sameUnitMatched = 0;

    for (let i = 0; i < rawRecords.length; i++) {
      const r = rawRecords[i];
      if (!r.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
        return emptyFail(`${i + 1}번째 레코드의 date 형식이 올바르지 않습니다.`);
      }
      if (!r.slot_no || r.slot_no < 1 || r.slot_no > 9) {
        return emptyFail(`${i + 1}번째 레코드의 slot_no(${r.slot_no})가 1~9 범위를 벗어났습니다.`);
      }
      if (r.record_type !== 'LEAVE' && r.record_type !== 'RELIEF') {
        return emptyFail(`${i + 1}번째 레코드의 record_type(${r.record_type})이 LEAVE/RELIEF가 아닙니다.`);
      }

      const rec: WorkRecord = {
        id: r.id || `${r.date}-${r.slot_no}-${r.record_type}-${i}`,
        date: r.date,
        weekday: r.weekday,
        worker_name: r.worker_name || `Slot ${r.slot_no}`,
        slot_no: Number(r.slot_no),
        record_type: r.record_type,
        sub_type: r.sub_type || (r.record_type === 'RELIEF' ? '대근/특근' : '연차휴가'),
        time_range: r.time_range ?? null,
        relief_shift: r.relief_shift ?? null,
        own_scheduled_shift: r.own_scheduled_shift || 'X',
        unit_no: r.unit_no === 3 ? 3 : 4,
        cycle_phase: r.cycle_phase ?? null,
        matched_counterpart: r.matched_counterpart ?? null,
        same_unit_match: r.same_unit_match ?? null,
        comp_type: r.comp_type || 'OT_PAY',
        status: r.status || 'APPROVED',
      };

      normalized.push(rec);

      if (rec.record_type === 'LEAVE') {
        totalLeaves++;
        leavesBySubType[rec.sub_type] = (leavesBySubType[rec.sub_type] || 0) + 1;
      } else {
        totalReliefs++;
        if (rec.relief_shift && reliefsByShift[rec.relief_shift] !== undefined) {
          reliefsByShift[rec.relief_shift]++;
        }
        if (rec.same_unit_match !== null && rec.same_unit_match !== undefined) {
          matchedPairs++;
          if (rec.same_unit_match) sameUnitMatched++;
        }
      }

      if (rec.date >= '2026-10-01' && rec.date <= '2026-12-31') {
        octToDec2026Count++;
      }
    }

    const meta = !Array.isArray(parsed) ? parsed.meta : undefined;
    const sameUnitRate =
      meta?.same_unit_match_rate_pct ??
      (matchedPairs > 0 ? Number(((sameUnitMatched / matchedPairs) * 100).toFixed(1)) : 0);

    return {
      isValid: true,
      sourceLabel: meta?.source || '업로드된 근태 JSON 데이터',
      totalRecords: normalized.length,
      totalLeaves,
      totalReliefs,
      octToDec2026Count,
      leavesBySubType,
      reliefsByShift,
      sameUnitMatchRatePct: sameUnitRate,
      records: normalized,
    };
  } catch (err: any) {
    return emptyFail(`JSON 파싱 오류: ${err.message}`);
  }
}

/**
 * Fetch remote work_records_history from Supabase (ONLY for authenticated approved users via strict RLS)
 */
export async function fetchRemoteWorkRecords(): Promise<WorkRecord[] | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      // Zero-Trust: never query personal attendance history while unauthenticated
      return null;
    }

    const { data, error } = await supabase
      .from('work_records_history')
      .select('*')
      .order('record_date', { ascending: true });

    if (error || !data) return null;

    return data.map((row: any) => ({
      id: row.external_id || row.id,
      date: row.record_date,
      worker_name: row.worker_name,
      slot_no: row.slot_no,
      record_type: row.record_type,
      sub_type: row.sub_type,
      time_range: row.time_range,
      relief_shift: row.relief_shift,
      own_scheduled_shift: row.own_scheduled_shift,
      unit_no: row.unit_no === 3 ? 3 : 4,
      cycle_phase: row.cycle_phase,
      matched_counterpart: row.matched_counterpart,
      same_unit_match: row.same_unit_match,
      comp_type: row.comp_type || 'OT_PAY',
      status: row.status || 'APPROVED',
    }));
  } catch {
    return null;
  }
}

export interface WorkRecordsUploadOptions {
  /** Replace worker_name & matched_counterpart with HP-01..HP-09 before DB storage (default: true) */
  pseudonymizeNames?: boolean;
  /** Replace sensitive medical/caregiving leave reasons with '휴가(비공개)' before DB storage (default: false) */
  generalizeSensitiveLeaves?: boolean;
  nameToSlotMap?: Record<string, number>;
}

/**
 * Upsert batch work records into Supabase (chunked by 100) + local storage
 * Enforces Zero-Trust privacy:
 *  - Applies pseudonymization before remote upload by default (eliminating raw real names in DB)
 *  - Requires real authenticated L3_ADMIN session for remote DB writes (RLS enforced)
 */
export async function upsertWorkRecordsBatch(
  records: WorkRecord[],
  options: WorkRecordsUploadOptions = {}
): Promise<{
  localCount: number;
  remoteSaved: boolean;
  sanitizedRecords: WorkRecord[];
  message: string;
}> {
  const pseudonymizeNames = options.pseudonymizeNames ?? true;
  const generalizeSensitiveLeaves = options.generalizeSensitiveLeaves ?? false;

  const sanitized = sanitizeWorkRecordsForStorage(records, {
    pseudonymizeNames,
    generalizeSensitiveLeaves,
    nameToSlotMap: options.nameToSlotMap,
  });

  const existing = loadLocalWorkRecords();
  const merged = mergeWorkRecords(existing, sanitized);
  saveLocalWorkRecords(merged);

  if (!isSupabaseConfigured) {
    return {
      localCount: merged.length,
      remoteSaved: false,
      sanitizedRecords: merged,
      message: `로컬 저장소에 총 ${merged.length}건(${
        pseudonymizeNames ? '익명코드 비식별화 적용' : '원본'
      })이 적재되었습니다. (Supabase 미연결 상태)`,
    };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      return {
        localCount: merged.length,
        remoteSaved: false,
        sanitizedRecords: merged,
        message: `브라우저 로컬에 ${merged.length}건 임시 적재됨 — [개인정보 보호] 원격 Supabase DB 업로드는 L3 관리자 계정으로 로그인 후 실행할 수 있습니다.`,
      };
    }

    const rows = sanitized.map((r) => ({
      external_id: r.id,
      record_date: r.date,
      slot_no: r.slot_no,
      worker_name: r.worker_name,
      record_type: r.record_type,
      sub_type: r.sub_type,
      relief_shift: r.relief_shift || null,
      relief_shift_key: r.relief_shift || '',
      time_range: r.time_range || null,
      own_scheduled_shift: r.own_scheduled_shift || 'X',
      unit_no: r.unit_no,
      cycle_phase: r.cycle_phase ?? null,
      matched_counterpart: r.matched_counterpart || null,
      same_unit_match: r.same_unit_match ?? null,
      comp_type: r.comp_type || 'OT_PAY',
      status: r.status || 'APPROVED',
      created_by: session.user.id,
    }));

    // Idempotent chunk upsert in batches of 100
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      const { error } = await supabase
        .from('work_records_history')
        .upsert(chunk, { onConflict: 'record_date,slot_no,record_type,relief_shift_key' });
      if (error) {
        const isRlsDenied = error.code === '42501' || error.message.toLowerCase().includes('row-level security');
        return {
          localCount: merged.length,
          remoteSaved: false,
          sanitizedRecords: merged,
          message: isRlsDenied
            ? `로컬 적재 완료(${merged.length}건) — [RLS 보안 차단] 승인된 L3_ADMIN 권한 계정만 원격 DB에 적재할 수 있습니다.`
            : `로컬 적재 완료(${merged.length}건), DB 저장 오류: ${error.message}`,
        };
      }
    }

    await recordRemoteAuditLog(
      'IMPORT_WORK_RECORDS_2026',
      `관리자(L3)가 근태 데이터 ${sanitized.length}건을 ${
        pseudonymizeNames ? '익명코드(HP-01~09) 비식별화 모드' : '실명 모드'
      }로 work_records_history에 안전 적재함`
    );

    return {
      localCount: merged.length,
      remoteSaved: true,
      sanitizedRecords: merged,
      message: `로컬 및 Supabase RLS DB에 총 ${merged.length}건(${
        pseudonymizeNames ? '실명 제거 · HP코드 비식별화 완료' : '적재 완료'
      })이 안전하게 저장되었습니다!`,
    };
  } catch (err: any) {
    return {
      localCount: merged.length,
      remoteSaved: false,
      sanitizedRecords: merged,
      message: `로컬 적재 완료(${merged.length}건), DB 통신 예외: ${err.message}`,
    };
  }
}

export function exportWorkRecordsToJson(
  records: WorkRecord[],
  options: { pseudonymize?: boolean; generalizeSensitive?: boolean } = {}
): void {
  const pseudonymize = options.pseudonymize ?? true;
  const generalizeSensitive = options.generalizeSensitive ?? true;
  const safeRecords = sanitizeWorkRecordsForStorage(records, {
    pseudonymizeNames: pseudonymize,
    generalizeSensitiveLeaves: generalizeSensitive,
  });

  const payload: LeaveReliefJsonFile = {
    meta: {
      project: 'RadShift_K34',
      service: '한수원 HP 교대근무 관리(고리3,4호기)',
      source: pseudonymize
        ? 'RadShift_K34 비식별화 백업 (HP-01~09 익명코드)'
        : 'RadShift_K34 원본 백업 (외부 유출 및 Git 커밋 절대 금지)',
      total_leaves: safeRecords.filter((r) => r.record_type === 'LEAVE').length,
      total_reliefs: safeRecords.filter((r) => r.record_type === 'RELIEF').length,
    },
    records: safeRecords,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RadShift_K34_Work_Records_${pseudonymize ? 'Anon' : 'Raw'}_${new Date()
    .toISOString()
    .slice(0, 10)}.private.json`;
  a.click();
  URL.revokeObjectURL(url);
}
