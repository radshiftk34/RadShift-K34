import { DaySchedule, ShiftCode } from './types';

export type CoreShift = 'N' | 'D' | 'A';
export type TimelineShiftCode = 'N' | 'D' | 'A' | '3D' | '4D' | 'X';
export type ConstraintTier = 'SAFE_52H' | 'FLEX_56H' | 'CAUTION_64H';

export type LeaveSubType =
  | '연차휴가'
  | '공가'
  | '질병휴가'
  | '돌봄휴가'
  | '장기재직휴가'
  | '교육'
  | '출장'
  | '휴가(기타)'
  | '대근/특근';

export interface WorkRecord {
  id: string;
  date: string; // 'YYYY-MM-DD'
  weekday?: string;
  worker_name: string;
  slot_no: number; // 1~9
  record_type: 'LEAVE' | 'RELIEF';
  sub_type: LeaveSubType | string;
  time_range?: string | null;
  relief_shift?: CoreShift | null;
  own_scheduled_shift: string;
  unit_no: 3 | 4;
  cycle_phase?: number | null;
  matched_counterpart?: string | null;
  same_unit_match?: boolean | null;
  comp_type?: 'OT_PAY' | 'SWAP_CREDIT';
  status?: 'APPROVED' | 'PENDING' | 'CANCELLED';
  pair_id?: string | null;
}

export interface ReliefRequest {
  date: string; // 'YYYY-MM-DD'
  targetShift: CoreShift; // 결원 직 ('N' | 'D' | 'A')
  targetUnit: 3 | 4; // 결원 호기 (3 | 4)
  absentWorkerId: string; // 결원자 ID (e.g. `slot-3`)
}

export interface WorkerContext {
  id: string;
  name: string;
  slotNo: number; // 1~9
  unitOnDate: 3 | 4; // 대상일 소속 호기
  isAvailableOnDate: boolean; // 당일 휴가/공가/교육/질병/임피제외 시 false
  cyclePhase: number | null; // 12일 주기 위상 0..11 (예비조 3D/4D 주간은 null)
  ownShiftOnDate: TimelineShiftCode; // 대상일 본인 정규근무
  workedSlotIndices: Set<number>; // 기준일(2025-12-29=0) 대비 8시간 슬롯 인덱스 집합
  recent90dReliefCount: number; // 최근 90일 대근 횟수
  recent90dLeaveCount: number; // 최근 90일 휴가 횟수
}

export interface CandidateResult {
  workerId: string;
  name: string;
  slotNo: number;
  eligible: boolean;
  rejectReason?: string;
  tier?: ConstraintTier;
  score: number; // 0 ~ 100
  scoreBreakdown?: {
    unitScore: number;
    patternScore: number;
    weeklyScore: number;
    fatigue48hScore: number;
    fairnessScore: number;
  };
  metrics: {
    maxShiftsIn48h: number;
    maxHoursIn7d: number;
    maxHoursIn90d: number;
    avgWeeklyHoursIn90d: number;
    sameUnit: boolean;
    patternLabel: string;
    netRelief90d: number;
  };
}

/**
 * Backward-compatible rich ReliefCandidate used across UI, Telegram Bot, and Diagnostics.
 * Backed by the 2026 WTMS710 8-hour continuous timeline & 100-point scoring engine.
 */
export interface ReliefCandidate {
  slotNo: number;
  memberName: string;
  score: number; // 0~100 when eligible, -1 when ineligible
  isPhase11: boolean;
  sameUnit: boolean;
  monthlyShifts: number;
  reliefCount: number;
  leaveCount90d: number;
  netRelief90d: number;
  creditBalance: number;
  consecutiveDays: number;
  isEligible: boolean;
  disqualificationReason?: string;
  warningNotice?: string;
  tier?: ConstraintTier;
  ownShiftOnDate: TimelineShiftCode;
  unitOnDate: 3 | 4;
  cyclePhase: number | null;
  patternLabel: string;
  metrics: {
    maxShiftsIn48h: number;
    maxHoursIn7d: number;
    maxHoursIn90d: number;
    avgWeeklyHoursIn90d: number;
  };
  scoreBreakdown: {
    unitScore: number;
    patternScore: number;
    weeklyScore: number;
    fatigue48hScore: number;
    fairnessScore: number;
    // Legacy aliases preserved for compatibility
    phase11Bonus: number;
    unitBonus: number;
    shiftPenalty: number;
    reliefPenalty: number;
    creditPenalty: number;
    consecutivePenalty?: number;
  };
}

export interface WorkerSafetyMetric {
  slotNo: number;
  memberName: string;
  unitOnDate: 3 | 4;
  hours7d: number;
  hours90d: number;
  avgWeeklyHours90d: number;
  maxShiftsIn48h: number;
  tier7d: ConstraintTier;
  is90dWarning: boolean; // >= 48h/week
  ytdLeaveCount: number;
  ytdReliefCount: number;
  recent90dLeaveCount: number;
  recent90dReliefCount: number;
  netBalanceYtd: number;
}

const ANCHOR_UTC_MS = Date.UTC(2025, 11, 29); // 2025-12-29 = Day 0
const SLOT_OFFSET: Record<CoreShift, number> = { N: 0, D: 1, A: 2 };
export const MAX_90D_HOURS = (52 * 90) / 7; // 668.5714h -> 8h 직 기준 최대 83직(664h)

export function dateStrToDayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return Math.floor((Date.UTC(y, m - 1, d) - ANCHOR_UTC_MS) / 86400000);
}

export function toSlotIndex(dayIndex: number, shift: CoreShift): number {
  return dayIndex * 3 + SLOT_OFFSET[shift];
}

export function mapShiftCodeToCore(code: string): CoreShift | null {
  if (!code) return null;
  if (code === 'N' || code === '3N') return 'N';
  if (code === 'A') return 'A';
  if (
    code === 'D' ||
    code === '3D' ||
    code === '4D' ||
    code === '3D*' ||
    code === '4D*' ||
    code === '일근'
  ) {
    return 'D';
  }
  return null;
}

export function mapShiftCodeToTimelineCode(code: string): TimelineShiftCode {
  if (code === 'N' || code === '3N') return 'N';
  if (code === 'A') return 'A';
  if (code === '3D' || code === '3D*') return '3D';
  if (code === '4D' || code === '4D*') return '4D';
  if (code === 'D' || code === '일근') return 'D';
  return 'X';
}

// 2026년 1~12월 실데이터(134건) 기반 위상·연근 적합도 점수 (최대 30점)
export function getPatternScore(
  targetShift: CoreShift,
  ownShift: TimelineShiftCode,
  phase: number | null
): { score: number; label: string } {
  if (targetShift === 'D') {
    if (phase === 3) return { score: 30, label: 'D대근+본인A 16h연근 (전날X 최적 · 1위)' };
    if (phase === 10) return { score: 26, label: '전날N 후 24h휴식 단독D (48h 2직)' };
    if (phase === 4) return { score: 25, label: 'D대근+본인A 16h연근 (A연속 중)' };
    if (phase === 5) return { score: 23, label: 'D대근+본인A 16h연근 (익일X)' };
    if (ownShift === 'X') return { score: 18, label: '휴무일(X) 단독D 출근' };
    return { score: 10, label: '기타 D 대근' };
  }
  if (targetShift === 'A') {
    if (phase === 0) return { score: 30, label: '본인D+A대근 16h연근 (전날X 최적 · 1위)' };
    if (phase === 1 || ownShift === '3D' || ownShift === '4D')
      return { score: 26, label: '본인주간+A대근 16h연근' };
    if (phase === 6) return { score: 21, label: '휴무일 A대근+익일N 연근' };
    if (ownShift === 'X') return { score: 16, label: '휴무일(X) 단독A 출근' };
    if (ownShift === 'N') return { score: 8, label: '당일N 후 8h휴식+A대근' };
    return { score: 10, label: '기타 A 대근' };
  }
  // targetShift === 'N'
  if (phase === 10 || phase === 11) return { score: 30, label: '휴무일 단독N (48h 2직 최적)' };
  if (phase === 6) return { score: 25, label: '휴무일(A-X-N) 단독N 대근' };
  if (phase === 3) return { score: 22, label: 'N대근+8h휴식+본인A' };
  if (ownShift === 'X') return { score: 18, label: '휴무일(X) 단독N 출근' };
  if (phase === 4 || phase === 5) return { score: 14, label: '전날A+당일N 16h연근' };
  return { score: 10, label: '기타 N 대근' };
}

/**
 * Compute sliding-window legal metrics for a set of worked 8-hour slots around a target slot.
 */
export function evaluateWindowMetricsAtSlot(
  slots: Set<number>,
  targetSlot: number
): {
  maxShiftsIn48h: number;
  maxHoursIn7d: number;
  maxHoursIn90d: number;
  avgWeeklyHoursIn90d: number;
} {
  let max48h = 0;
  for (let start = targetSlot - 5; start <= targetSlot; start++) {
    let cnt = 0;
    for (let s = start; s < start + 6; s++) {
      if (slots.has(s)) cnt++;
    }
    if (cnt > max48h) max48h = cnt;
  }

  let max7dShifts = 0;
  for (let start = targetSlot - 20; start <= targetSlot; start++) {
    let cnt = 0;
    for (let s = start; s < start + 21; s++) {
      if (slots.has(s)) cnt++;
    }
    if (cnt > max7dShifts) max7dShifts = cnt;
  }
  const maxHoursIn7d = max7dShifts * 8;

  let max90dShifts = 0;
  // Efficient O(270) sliding window instead of O(270*270) nested loop
  let rollingCnt = 0;
  const firstStart = targetSlot - 269;
  for (let s = firstStart; s < firstStart + 270; s++) {
    if (slots.has(s)) rollingCnt++;
  }
  max90dShifts = rollingCnt;
  for (let start = firstStart + 1; start <= targetSlot; start++) {
    if (slots.has(start - 1)) rollingCnt--;
    if (slots.has(start + 269)) rollingCnt++;
    if (rollingCnt > max90dShifts) max90dShifts = rollingCnt;
  }

  const maxHoursIn90d = max90dShifts * 8;
  const avgWeeklyHoursIn90d = Number(((maxHoursIn90d * 7) / 90).toFixed(1));

  return {
    maxShiftsIn48h: max48h,
    maxHoursIn7d,
    maxHoursIn90d,
    avgWeeklyHoursIn90d,
  };
}

/**
 * Core 2026 WTMS710-calibrated Optimal Relief Recommendation Algorithm
 */
export function recommendReliefCandidates(
  req: ReliefRequest,
  targetDayIndex: number,
  workers: WorkerContext[]
): CandidateResult[] {
  const targetSlot = toSlotIndex(targetDayIndex, req.targetShift);
  const results: CandidateResult[] = [];

  for (const w of workers) {
    if (w.id === req.absentWorkerId) continue;

    const netRelief90d = w.recent90dReliefCount - w.recent90dLeaveCount;
    const baseFail = (
      reason: string,
      metricsOverride?: Partial<CandidateResult['metrics']>
    ): CandidateResult => ({
      workerId: w.id,
      name: w.name,
      slotNo: w.slotNo,
      eligible: false,
      rejectReason: reason,
      score: -1,
      metrics: {
        maxShiftsIn48h: metricsOverride?.maxShiftsIn48h ?? 0,
        maxHoursIn7d: metricsOverride?.maxHoursIn7d ?? 0,
        maxHoursIn90d: metricsOverride?.maxHoursIn90d ?? 0,
        avgWeeklyHoursIn90d: metricsOverride?.avgWeeklyHoursIn90d ?? 0,
        sameUnit: w.unitOnDate === req.targetUnit,
        patternLabel: '배정 불가',
        netRelief90d,
      },
    });

    // [Hard 0] 본인 휴가/교육/제외 및 동일 시간대 중복 근무 차단
    if (!w.isAvailableOnDate) {
      results.push(baseFail('당일 휴가/공가/교육/출장/제외 인원'));
      continue;
    }
    if (w.workedSlotIndices.has(targetSlot)) {
      results.push(baseFail('동일 시간대 본인 근무 또는 기배정 대근 존재'));
      continue;
    }

    // 가상 투입 슬롯 집합
    const simSlots = new Set(w.workedSlotIndices);
    simSlots.add(targetSlot);

    // [Hard 1] 당일 N(00~08) -> D(08~16) 연속 근무 절대 금지
    const dayN = toSlotIndex(targetDayIndex, 'N');
    const dayD = toSlotIndex(targetDayIndex, 'D');
    if (simSlots.has(dayN) && simSlots.has(dayD)) {
      results.push(baseFail('규칙 위반: 당일 N → D 연속 근무 금지'));
      continue;
    }

    const { maxShiftsIn48h, maxHoursIn7d, maxHoursIn90d, avgWeeklyHoursIn90d } =
      evaluateWindowMetricsAtSlot(simSlots, targetSlot);

    // [Hard 2] 48시간(연속 6슬롯) 내 최대 3직(24h) 제한
    if (maxShiftsIn48h > 3) {
      results.push(
        baseFail(`규칙 위반: 48시간 내 ${maxShiftsIn48h}직 초과 (상한 3직)`, {
          maxShiftsIn48h,
          maxHoursIn7d,
          maxHoursIn90d,
          avgWeeklyHoursIn90d,
        })
      );
      continue;
    }

    // [Hard 3] 7일(연속 21슬롯) 52h 기본 / 최대 64h(8직) 제한
    if (maxHoursIn7d > 64) {
      results.push(
        baseFail(`규칙 위반: 7일 누적 ${maxHoursIn7d}h (최대 64h 초과)`, {
          maxShiftsIn48h,
          maxHoursIn7d,
          maxHoursIn90d,
          avgWeeklyHoursIn90d,
        })
      );
      continue;
    }

    // [Hard 4] 90일(연속 270슬롯) 평균 주 52시간 (668.57h -> 83직=664h) 제한
    if (maxHoursIn90d > MAX_90D_HOURS) {
      results.push(
        baseFail(
          `규칙 위반: 90일 누적 ${maxHoursIn90d}h (주평균 ${avgWeeklyHoursIn90d}h > 52h)`,
          {
            maxShiftsIn48h,
            maxHoursIn7d,
            maxHoursIn90d,
            avgWeeklyHoursIn90d,
          }
        )
      );
      continue;
    }

    // --- 2단계: 100점 만점 현장 패턴 가중치 점수화 ---
    const sameUnit = w.unitOnDate === req.targetUnit;
    const unitScore = sameUnit ? 30 : 0; // (1) 동일 호기 30점 (실데이터 90.8%)

    const { score: patternScore, label: patternLabel } = getPatternScore(
      req.targetShift,
      w.ownShiftOnDate,
      w.cyclePhase
    ); // (2) 위상·연근 적합도 30점

    // (3) 7일 근로시간 여유도 20점 (실데이터 70.9%가 56h 탄력 구간임을 반영한 3단계)
    const tier: ConstraintTier =
      maxHoursIn7d <= 52 ? 'SAFE_52H' : maxHoursIn7d <= 56 ? 'FLEX_56H' : 'CAUTION_64H';
    const weeklyScore = tier === 'SAFE_52H' ? 20 : tier === 'FLEX_56H' ? 14 : 4;

    // (4) 48시간 피로도 여유 10점 (2직 이하 10점, 3직 상한 도달 5점)
    const fatigue48hScore = maxShiftsIn48h <= 2 ? 10 : 5;

    // (5) 90일 대근-휴가 품앗이 밸런스 10점 (순차이가 낮을수록 가점)
    const fairnessScore = Math.max(0, Math.min(10, 5 - netRelief90d));

    const totalScore =
      unitScore + patternScore + weeklyScore + fatigue48hScore + fairnessScore;

    results.push({
      workerId: w.id,
      name: w.name,
      slotNo: w.slotNo,
      eligible: true,
      tier,
      score: totalScore,
      scoreBreakdown: {
        unitScore,
        patternScore,
        weeklyScore,
        fatigue48hScore,
        fairnessScore,
      },
      metrics: {
        maxShiftsIn48h,
        maxHoursIn7d,
        maxHoursIn90d,
        avgWeeklyHoursIn90d,
        sameUnit,
        patternLabel,
        netRelief90d,
      },
    });
  }

  return results.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.metrics.maxHoursIn90d !== b.metrics.maxHoursIn90d)
      return a.metrics.maxHoursIn90d - b.metrics.maxHoursIn90d;
    return a.metrics.maxHoursIn7d - b.metrics.maxHoursIn7d;
  });
}

/**
 * Build 8-hour continuous worked slot sets W for all 9 slots from schedule + workRecords + overrides.
 * Formula: W = (Base regular shift + 3D/4D) - (approved LEAVE on that date) + (approved RELIEF slot)
 * Same-day leave + relief edge case is handled accurately by removing base shift first, then adding relief slot.
 */
export function buildWorkedSlotsBySlot(
  allDays: DaySchedule[],
  workRecords: WorkRecord[] = [],
  overrides: Record<string, ShiftCode> = {}
): Record<number, Set<number>> {
  const slotsMap: Record<number, Set<number>> = {};
  for (let s = 1; s <= 9; s++) slotsMap[s] = new Set<number>();

  // Index active records by slot_no & date
  const leaveDatesBySlot: Record<number, Set<string>> = {};
  for (let s = 1; s <= 9; s++) leaveDatesBySlot[s] = new Set<string>();

  const activeRecords = workRecords.filter((r) => r.status !== 'CANCELLED');
  for (const r of activeRecords) {
    if (r.slot_no >= 1 && r.slot_no <= 9 && r.record_type === 'LEAVE') {
      leaveDatesBySlot[r.slot_no].add(r.date);
    }
  }

  // 1) Base schedule + manual overrides (excluding approved LEAVE dates)
  for (const day of allDays) {
    const dIdx = dateStrToDayIndex(day.dateStr);
    for (const shift of day.shifts) {
      if (shift.slotNo < 1 || shift.slotNo > 9) continue;

      const overrideCode = overrides[`${day.dateStr}_${shift.slotNo}`];
      const effectiveCode = overrideCode || shift.shiftCode;

      if (effectiveCode === '연차') continue;
      if (leaveDatesBySlot[shift.slotNo].has(day.dateStr) && !overrideCode) {
        continue;
      }

      const core = mapShiftCodeToCore(effectiveCode);
      if (core) {
        slotsMap[shift.slotNo].add(toSlotIndex(dIdx, core));
      }
    }
  }

  // 2) Add approved RELIEF slots (including records outside or inside schedule, and same-day leave+relief)
  for (const r of activeRecords) {
    if (r.slot_no < 1 || r.slot_no > 9) continue;
    if (r.record_type === 'RELIEF' && r.relief_shift) {
      const dIdx = dateStrToDayIndex(r.date);
      slotsMap[r.slot_no].add(toSlotIndex(dIdx, r.relief_shift));
    }
  }

  return slotsMap;
}

/**
 * Build WorkerContext[] for a target date using full schedule, workRecords (incl. 2026 Oct-Dec carry-over), and overrides.
 */
export function buildWorkerContextsForDate(
  allDays: DaySchedule[],
  targetDateStr: string,
  workRecords: WorkRecord[] = [],
  overrides: Record<string, ShiftCode> = {}
): WorkerContext[] {
  const targetDay = allDays.find((d) => d.dateStr === targetDateStr);
  if (!targetDay) return [];

  const targetDayIdx = dateStrToDayIndex(targetDateStr);
  const workedSlotsMap = buildWorkedSlotsBySlot(allDays, workRecords, overrides);
  const activeRecords = workRecords.filter((r) => r.status !== 'CANCELLED');

  const contexts: WorkerContext[] = [];

  for (const shift of targetDay.shifts) {
    if (shift.slotNo < 1 || shift.slotNo > 9) continue;

    const overrideCode = overrides[`${targetDateStr}_${shift.slotNo}`];
    const hasLeaveToday =
      overrideCode === '연차' ||
      activeRecords.some(
        (r) =>
          r.record_type === 'LEAVE' &&
          r.date === targetDateStr &&
          r.slot_no === shift.slotNo
      );

    // Count recent 90-day reliefs & leaves (including 2026 Oct-Dec carry-over for 2027 Q1!)
    let recent90dReliefCount = 0;
    let recent90dLeaveCount = 0;
    for (const r of activeRecords) {
      if (r.slot_no !== shift.slotNo) continue;
      const rDayIdx = dateStrToDayIndex(r.date);
      if (rDayIdx <= targetDayIdx && rDayIdx > targetDayIdx - 90) {
        if (r.record_type === 'RELIEF') recent90dReliefCount++;
        if (r.record_type === 'LEAVE') recent90dLeaveCount++;
      }
    }

    const ownCode = mapShiftCodeToTimelineCode(shift.shiftCode);
    const isFloatDay = ownCode === '3D' || ownCode === '4D';
    const unitOnDate: 3 | 4 =
      shift.unit === '3U' ? 3 : shift.unit === '4U' ? 4 : shift.slotNo <= 4 ? 3 : 4;

    contexts.push({
      id: `slot-${shift.slotNo}`,
      name: shift.memberName,
      slotNo: shift.slotNo,
      unitOnDate,
      isAvailableOnDate: !hasLeaveToday,
      cyclePhase: isFloatDay ? null : shift.phase !== undefined ? ((shift.phase % 12) + 12) % 12 : null,
      ownShiftOnDate: ownCode,
      workedSlotIndices: workedSlotsMap[shift.slotNo],
      recent90dReliefCount,
      recent90dLeaveCount,
    });
  }

  return contexts;
}

/**
 * Compute 9-member real-time work-hours safety dashboard metrics for any reference date.
 */
export function calculateWorkersSafetyMetrics(
  allDays: DaySchedule[],
  referenceDateStr: string,
  workRecords: WorkRecord[] = [],
  overrides: Record<string, ShiftCode> = {}
): WorkerSafetyMetric[] {
  const refDay = allDays.find((d) => d.dateStr === referenceDateStr) || allDays[0];
  if (!refDay) return [];

  const refDayIdx = dateStrToDayIndex(refDay.dateStr);
  const refYearPrefix = refDay.dateStr.slice(0, 4);
  const workedSlotsMap = buildWorkedSlotsBySlot(allDays, workRecords, overrides);
  const activeRecords = workRecords.filter((r) => r.status !== 'CANCELLED');

  const endSlot = toSlotIndex(refDayIdx, 'A'); // inclusive end of reference day

  const metrics: WorkerSafetyMetric[] = [];

  for (const shift of refDay.shifts) {
    if (shift.slotNo < 1 || shift.slotNo > 9) continue;
    const slots = workedSlotsMap[shift.slotNo];

    let shifts48h = 0;
    for (let s = endSlot - 5; s <= endSlot; s++) {
      if (slots.has(s)) shifts48h++;
    }
    let shifts7d = 0;
    for (let s = endSlot - 20; s <= endSlot; s++) {
      if (slots.has(s)) shifts7d++;
    }
    let shifts90d = 0;
    for (let s = endSlot - 269; s <= endSlot; s++) {
      if (slots.has(s)) shifts90d++;
    }

    const hours7d = shifts7d * 8;
    const hours90d = shifts90d * 8;
    const avgWeeklyHours90d = Number(((hours90d * 7) / 90).toFixed(1));
    const tier7d: ConstraintTier =
      hours7d <= 52 ? 'SAFE_52H' : hours7d <= 56 ? 'FLEX_56H' : 'CAUTION_64H';

    let ytdLeaveCount = 0;
    let ytdReliefCount = 0;
    let recent90dLeaveCount = 0;
    let recent90dReliefCount = 0;

    for (const r of activeRecords) {
      if (r.slot_no !== shift.slotNo) continue;
      if (r.date.startsWith(refYearPrefix)) {
        if (r.record_type === 'LEAVE') ytdLeaveCount++;
        if (r.record_type === 'RELIEF') ytdReliefCount++;
      }
      const rIdx = dateStrToDayIndex(r.date);
      if (rIdx <= refDayIdx && rIdx > refDayIdx - 90) {
        if (r.record_type === 'LEAVE') recent90dLeaveCount++;
        if (r.record_type === 'RELIEF') recent90dReliefCount++;
      }
    }

    const unitOnDate: 3 | 4 =
      shift.unit === '3U' ? 3 : shift.unit === '4U' ? 4 : shift.slotNo <= 4 ? 3 : 4;

    metrics.push({
      slotNo: shift.slotNo,
      memberName: shift.memberName,
      unitOnDate,
      hours7d,
      hours90d,
      avgWeeklyHours90d,
      maxShiftsIn48h: shifts48h,
      tier7d,
      is90dWarning: avgWeeklyHours90d >= 48,
      ytdLeaveCount,
      ytdReliefCount,
      recent90dLeaveCount,
      recent90dReliefCount,
      netBalanceYtd: ytdReliefCount - ytdLeaveCount,
    });
  }

  return metrics.sort((a, b) => b.avgWeeklyHours90d - a.avgWeeklyHours90d || a.slotNo - b.slotNo);
}

/**
 * Unified entry point (backward-compatible with existing tests, Telegram bot, and UI)
 * powered by the 2026 WTMS710 8-hour continuous timeline & 100-point empirical engine.
 */
export function calculateReliefCandidates(
  allDays: DaySchedule[],
  targetDateStr: string,
  requesterSlotNo: number,
  reliefHistory: Record<number, number> = {},
  creditBalances: Record<number, number> = {},
  overrides: Record<string, ShiftCode> = {},
  workRecords: WorkRecord[] = [],
  explicitTargetShift?: CoreShift
): ReliefCandidate[] {
  const dayIndex = allDays.findIndex((d) => d.dateStr === targetDateStr);
  if (dayIndex === -1) return [];

  const targetDay = allDays[dayIndex];
  const requesterShift = targetDay.shifts.find((s) => s.slotNo === requesterSlotNo);
  if (!requesterShift) return [];

  const targetCoreShift: CoreShift =
    explicitTargetShift ||
    mapShiftCodeToCore(requesterShift.shiftCode) ||
    'D';

  const targetUnit: 3 | 4 =
    requesterShift.unit === '3U'
      ? 3
      : requesterShift.unit === '4U'
      ? 4
      : requesterSlotNo <= 4
      ? 3
      : 4;

  const targetDayIdx = dateStrToDayIndex(targetDateStr);
  const contexts = buildWorkerContextsForDate(allDays, targetDateStr, workRecords, overrides);

  // Merge external reliefHistory counts if passed directly without workRecords
  for (const ctx of contexts) {
    if (workRecords.length === 0 && reliefHistory[ctx.slotNo]) {
      ctx.recent90dReliefCount = reliefHistory[ctx.slotNo];
    }
  }

  const rawResults = recommendReliefCandidates(
    {
      date: targetDateStr,
      targetShift: targetCoreShift,
      targetUnit,
      absentWorkerId: `slot-${requesterSlotNo}`,
    },
    targetDayIdx,
    contexts
  );

  // Pre-compute monthly shift counts for informational display
  const monthPrefix = targetDateStr.slice(0, 7);
  const monthlyShiftCounts: Record<number, number> = {};
  for (let s = 1; s <= 9; s++) monthlyShiftCounts[s] = 0;
  for (const day of allDays) {
    if (!day.dateStr.startsWith(monthPrefix)) continue;
    for (const shift of day.shifts) {
      const code = overrides[`${day.dateStr}_${shift.slotNo}`] || shift.shiftCode;
      if (mapShiftCodeToCore(code)) {
        monthlyShiftCounts[shift.slotNo] = (monthlyShiftCounts[shift.slotNo] || 0) + 1;
      }
    }
  }

  return rawResults.map((res) => {
    const ctx = contexts.find((c) => c.slotNo === res.slotNo)!;
    const isPhase11 = ctx.cyclePhase === 11;

    // Estimate consecutive days if assigned
    let consecutive = 1;
    const targetSlot = toSlotIndex(targetDayIdx, targetCoreShift);
    const simSlots = new Set(ctx.workedSlotIndices);
    simSlots.add(targetSlot);
    const hasWorkOnDay = (dIdx: number) =>
      simSlots.has(dIdx * 3) || simSlots.has(dIdx * 3 + 1) || simSlots.has(dIdx * 3 + 2);
    for (let d = targetDayIdx - 1; d >= targetDayIdx - 10; d--) {
      if (hasWorkOnDay(d)) consecutive++;
      else break;
    }
    for (let d = targetDayIdx + 1; d <= targetDayIdx + 10; d++) {
      if (hasWorkOnDay(d)) consecutive++;
      else break;
    }

    const sb = res.scoreBreakdown || {
      unitScore: 0,
      patternScore: 0,
      weeklyScore: 0,
      fatigue48hScore: 0,
      fairnessScore: 0,
    };

    const warningNotice = !res.eligible
      ? undefined
      : res.tier === 'CAUTION_64H'
      ? `7일 누적 ${res.metrics.maxHoursIn7d}h 주의 구간 (법정 64h 상한 이내)`
      : res.metrics.avgWeeklyHoursIn90d >= 48
      ? `90일 주평균 ${res.metrics.avgWeeklyHoursIn90d}h (48h 이상 주의)`
      : consecutive > 3
      ? `${consecutive}일 연속근무 (대근 규정상 허용됨)`
      : undefined;

    return {
      slotNo: res.slotNo,
      memberName: res.name,
      score: res.score,
      isPhase11,
      sameUnit: res.metrics.sameUnit,
      monthlyShifts: monthlyShiftCounts[res.slotNo] || 0,
      reliefCount: ctx.recent90dReliefCount,
      leaveCount90d: ctx.recent90dLeaveCount,
      netRelief90d: res.metrics.netRelief90d,
      creditBalance: creditBalances[res.slotNo] || 0,
      consecutiveDays: consecutive,
      isEligible: res.eligible,
      disqualificationReason: res.rejectReason,
      warningNotice,
      tier: res.tier,
      ownShiftOnDate: ctx.ownShiftOnDate,
      unitOnDate: ctx.unitOnDate,
      cyclePhase: ctx.cyclePhase,
      patternLabel: res.metrics.patternLabel,
      metrics: {
        maxShiftsIn48h: res.metrics.maxShiftsIn48h,
        maxHoursIn7d: res.metrics.maxHoursIn7d,
        maxHoursIn90d: res.metrics.maxHoursIn90d,
        avgWeeklyHoursIn90d: res.metrics.avgWeeklyHoursIn90d,
      },
      scoreBreakdown: {
        ...sb,
        phase11Bonus: sb.patternScore,
        unitBonus: sb.unitScore,
        shiftPenalty: 20 - sb.weeklyScore,
        reliefPenalty: 10 - sb.fairnessScore,
        creditPenalty: 10 - sb.fatigue48hScore,
        consecutivePenalty: 0,
      },
    };
  });
}
