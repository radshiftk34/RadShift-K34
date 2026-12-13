import { DaySchedule } from './types';
import {
  CoreShift,
  WorkRecord,
  dateStrToDayIndex,
  evaluateWindowMetricsAtSlot,
  mapShiftCodeToCore,
  MAX_90D_HOURS,
  toSlotIndex,
} from './reliefEngine';

export type QuarterKey = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export interface DcProfileConfig {
  baseWageMonthly: number; // 기준임금 (원)
  hourlyOrdinaryWage: number; // 통상시급 (기준임금 / 209, 수동 보정 가능)
  baseAvgSalaryA: number; // 기준 급여평균 A (원)
  baseAvgBonusB: {
    Q1: number;
    Q2: number;
    Q3_A: number;
    Q3_B: number;
    Q4_A: number;
    Q4_B: number;
  };
  payoutRateE: Record<QuarterKey, number>;
  dcQuarterlyBase: {
    Q2: number;
    Q3_A: number;
    Q3_B: number;
    Q4: number;
  };
  wageGrowthRate?: number; // 장기(15년) 시뮬레이션 임금상승률 (기본 0.055)
}

export interface PlannedRelief {
  date: string; // 'YYYY-MM-DD'
  shift: CoreShift; // 'D' | 'A' | 'N'
  compMode: 'OT_PAY' | 'SWAP_CREDIT';
}

export interface DcPlannedAction {
  id: string;
  date: string; // 'YYYY-MM-DD'
  actionType: 'PLANNED_RELIEF' | 'PLANNED_LEAVE';
  reliefShift?: CoreShift;
  compMode: 'OT_PAY' | 'SWAP_CREDIT';
  isCompleted: boolean;
  reasonTag?: string;
  memo?: string;
}

export interface DcSimulationSummary {
  quarter: QuarterKey;
  quarterlyCounts: Record<QuarterKey, number>;
  quarterlyCompletedCounts: Record<QuarterKey, number>;
  quarterlyOtPay: Record<QuarterKey, number>;
  dbLumpSumBase: number;
  dbLumpSumWithRelief: number;
  dbGainFromRelief: number;
  yearEndBalance: number;
  yearEndBalance0Pct: number;
  yearEndBalance8Pct: number;
  totalAnnualOtPay: number;
  leverageRatio: number; // 전환 전 vs 전환 후 1회 대근 배수 (4 * E)
  auditStatus: 'SAFE' | 'WARNING' | 'HIGH_RISK';
  auditMessage: string;
}

export interface QuarterComparisonRow {
  quarter: QuarterKey;
  label: string;
  conversionDate: string;
  payoutRateE: number;
  avgSalaryA: number;
  avgBonusB: number;
  dbLumpSum: number;
  balance0Pct: number;
  balanceTargetRate: number;
  balance8Pct: number;
  diffFromBestAtTargetRate: number;
  auditStatus: 'SAFE' | 'WARNING' | 'HIGH_RISK';
}

export interface LongTermComparisonRow {
  returnRatePct: number;
  label: string;
  dcProjectedBalance: number;
  dbProjectedBalance: number;
  diffAmount: number;
  verdict: string;
}

export interface DcPlanConstraintAudit {
  isValid: boolean;
  maxShiftsIn48h: number;
  maxHoursIn7d: number;
  maxAvgWeeklyHoursIn90d: number;
  ndViolations: string[];
  over48hDates: string[];
  over7dDates: string[];
  over90dDates: string[];
  preConversionNightLeaveWarnings: string[];
}

export const HOURS_MULTIPLIER: Record<CoreShift, number> = {
  D: 12.0, // 8h * 1.5
  A: 13.0, // 6h * 1.5 + 2h * 2.0 (22~24시 야간가산)
  N: 15.0, // 6h * 2.0 + 2h * 1.5
};

/**
 * Generic non-personal sample profile (zero hardcoded private financial data).
 * Users enter their own portal figures privately in localStorage or personal RLS DB.
 */
export const SAMPLE_GENERIC_DC_PROFILE: DcProfileConfig = {
  baseWageMonthly: 4500000,
  hourlyOrdinaryWage: Math.round(4500000 / 209),
  baseAvgSalaryA: 5200000,
  baseAvgBonusB: {
    Q1: 2600000,
    Q2: 2620000,
    Q3_A: 2660000,
    Q3_B: 2440000,
    Q4_A: 2680000,
    Q4_B: 2460000,
  },
  payoutRateE: {
    Q1: 10.25,
    Q2: 10.5,
    Q3: 10.75,
    Q4: 11.0,
  },
  dcQuarterlyBase: {
    Q2: 1750000,
    Q3_A: 2480000,
    Q3_B: 2260000,
    Q4: 1960000,
  },
  wageGrowthRate: 0.055,
};

export function calcReliefPay(shift: CoreShift, hourlyWage: number): number {
  return Math.round(HOURS_MULTIPLIER[shift] * hourlyWage);
}

export function getQuarter(dateStr: string): QuarterKey {
  const m = Number(dateStr.slice(5, 7));
  if (m <= 3) return 'Q1';
  if (m <= 6) return 'Q2';
  if (m <= 9) return 'Q3';
  return 'Q4';
}

export function getQuarterEndDate(q: QuarterKey, year: number = 2027): string {
  if (q === 'Q1') return `${year}-03-31`;
  if (q === 'Q2') return `${year}-06-30`;
  if (q === 'Q3') return `${year}-09-30`;
  return `${year}-12-31`;
}

export function isBeforeOrInQuarter(dateStr: string, targetQ: QuarterKey): boolean {
  const qOrder: Record<QuarterKey, number> = { Q1: 1, Q2: 2, Q3: 3, Q4: 4 };
  return qOrder[getQuarter(dateStr)] <= qOrder[targetQ];
}

function calcYearEndBalanceForRate(
  dbLumpSum: number,
  targetQ: QuarterKey,
  cfg: DcProfileConfig,
  otPay: Record<QuarterKey, number>,
  grade: 'A_KEEP' | 'B_DROP',
  annualReturnRate: number
): number {
  const remOrder: QuarterKey[] =
    targetQ === 'Q1'
      ? ['Q2', 'Q3', 'Q4']
      : targetQ === 'Q2'
      ? ['Q3', 'Q4']
      : targetQ === 'Q3'
      ? ['Q4']
      : [];

  const rq = annualReturnRate > 0 ? Math.pow(1 + annualReturnRate, 0.25) - 1 : 0;
  let bal = dbLumpSum;
  for (const q of remOrder) {
    const baseDc =
      q === 'Q2'
        ? cfg.dcQuarterlyBase.Q2
        : q === 'Q3'
        ? grade === 'A_KEEP'
          ? cfg.dcQuarterlyBase.Q3_A
          : cfg.dcQuarterlyBase.Q3_B
        : cfg.dcQuarterlyBase.Q4;
    const otDc = otPay[q] / 12;
    bal = bal * (1 + rq) + (baseDc + otDc);
  }
  return Math.round(bal);
}

export function simulateDcStrategy(
  cfg: DcProfileConfig,
  reliefs: Array<PlannedRelief & { isCompleted?: boolean }>,
  targetQ: QuarterKey,
  grade: 'A_KEEP' | 'B_DROP',
  annualReturnRate: number
): DcSimulationSummary {
  const counts: Record<QuarterKey, number> = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
  const completedCounts: Record<QuarterKey, number> = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
  const otPay: Record<QuarterKey, number> = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };

  for (const r of reliefs) {
    const q = getQuarter(r.date);
    counts[q] += 1;
    if (r.isCompleted) completedCounts[q] += 1;
    if (r.compMode === 'OT_PAY') {
      otPay[q] += calcReliefPay(r.shift, cfg.hourlyOrdinaryWage);
    }
  }

  const E = cfg.payoutRateE[targetQ];
  const B =
    targetQ === 'Q1'
      ? cfg.baseAvgBonusB.Q1
      : targetQ === 'Q2'
      ? cfg.baseAvgBonusB.Q2
      : targetQ === 'Q3'
      ? grade === 'A_KEEP'
        ? cfg.baseAvgBonusB.Q3_A
        : cfg.baseAvgBonusB.Q3_B
      : grade === 'A_KEEP'
      ? cfg.baseAvgBonusB.Q4_A
      : cfg.baseAvgBonusB.Q4_B;

  // 전환 직전 3개월(해당 분기) 월평균 대근수당
  const deltaA = otPay[targetQ] / 3;
  const dbLumpSumBase = Math.round((cfg.baseAvgSalaryA + B) * E);
  const dbLumpSumWithRelief = Math.round((cfg.baseAvgSalaryA + deltaA + B) * E);

  const yearEndBalance = calcYearEndBalanceForRate(
    dbLumpSumWithRelief,
    targetQ,
    cfg,
    otPay,
    grade,
    annualReturnRate
  );
  const yearEndBalance0Pct = calcYearEndBalanceForRate(
    dbLumpSumWithRelief,
    targetQ,
    cfg,
    otPay,
    grade,
    0
  );
  const yearEndBalance8Pct = calcYearEndBalanceForRate(
    dbLumpSumWithRelief,
    targetQ,
    cfg,
    otPay,
    grade,
    0.08
  );

  // 유의사항 4-가(직전 3개월 시간외 과다 집중 반려) 감사 로직
  let auditStatus: 'SAFE' | 'WARNING' | 'HIGH_RISK' = 'SAFE';
  let auditMessage = '전환 직전 3개월과 이전 분기 대근 패턴이 균일하여 반려 리스크가 낮습니다.';

  if (targetQ === 'Q1') {
    auditStatus = 'WARNING';
    auditMessage =
      '교대 전환 첫 분기(3월말) 전환은 전년도 일근 대비 시간외 급증 심사 및 임금인상 반영 지연 위험이 있어 6월말 전환을 권장합니다.';
  } else if (targetQ === 'Q2') {
    const diffCnt = counts.Q2 - counts.Q1;
    if (counts.Q1 <= 2 && counts.Q2 >= 7) {
      auditStatus = 'HIGH_RISK';
      auditMessage = `반려 위험: 1분기(${counts.Q1}회) 대비 2분기(${counts.Q2}회) 대근이 급증했습니다. 1분기부터 균일하게 분산하세요.`;
    } else if (diffCnt >= 2 || (otPay.Q1 > 0 && otPay.Q2 / otPay.Q1 > 1.25)) {
      auditStatus = 'WARNING';
      auditMessage = `주의: 2분기(${counts.Q2}회)가 1분기(${counts.Q1}회)보다 높습니다. 편차를 1회 이내로 맞추면 안전합니다.`;
    } else {
      auditMessage = `안전: 1분기(${counts.Q1}회) · 2분기(${counts.Q2}회) 균일 패턴으로 유의사항 4-가 심사 통과에 유리합니다.`;
    }
  } else if (targetQ === 'Q3') {
    const diffCnt = counts.Q3 - counts.Q2;
    if (counts.Q2 <= 2 && counts.Q3 >= 7) {
      auditStatus = 'HIGH_RISK';
      auditMessage = `반려 위험: 2분기(${counts.Q2}회) 대비 3분기(${counts.Q3}회) 대근이 급증했습니다.`;
    } else if (diffCnt >= 2) {
      auditStatus = 'WARNING';
      auditMessage = `주의: 3분기(${counts.Q3}회)가 2분기(${counts.Q2}회)보다 2회 이상 많습니다.`;
    }
  } else if (targetQ === 'Q4') {
    const diffCnt = counts.Q4 - counts.Q3;
    if (counts.Q3 <= 2 && counts.Q4 >= 7) {
      auditStatus = 'HIGH_RISK';
      auditMessage = `반려 위험: 3분기(${counts.Q3}회) 대비 4분기(${counts.Q4}회) 대근이 급증했습니다.`;
    } else if (diffCnt >= 2) {
      auditStatus = 'WARNING';
      auditMessage = `주의: 4분기(${counts.Q4}회)가 3분기(${counts.Q3}회)보다 2회 이상 많습니다.`;
    }
  }

  return {
    quarter: targetQ,
    quarterlyCounts: counts,
    quarterlyCompletedCounts: completedCounts,
    quarterlyOtPay: otPay,
    dbLumpSumBase,
    dbLumpSumWithRelief,
    dbGainFromRelief: dbLumpSumWithRelief - dbLumpSumBase,
    yearEndBalance,
    yearEndBalance0Pct,
    yearEndBalance8Pct,
    totalAnnualOtPay: otPay.Q1 + otPay.Q2 + otPay.Q3 + otPay.Q4,
    leverageRatio: Number(((E / 3) / (1 / 12)).toFixed(1)), // 4 * E
    auditStatus,
    auditMessage,
  };
}

/**
 * Compare Q1 / Q2 / Q3 / Q4 conversion timing fairly at 2027-12-31
 */
export function compareAllQuarters(
  cfg: DcProfileConfig,
  reliefs: PlannedRelief[],
  grade: 'A_KEEP' | 'B_DROP',
  annualReturnRate: number
): QuarterComparisonRow[] {
  const quarters: Array<{ q: QuarterKey; label: string; convDate: string }> = [
    { q: 'Q1', label: '3월 말 (1분기)', convDate: '2027-03-31' },
    { q: 'Q2', label: '6월 말 (2분기·추천)', convDate: '2027-06-30' },
    { q: 'Q3', label: '9월 말 (3분기)', convDate: '2027-09-30' },
    { q: 'Q4', label: '12월 말 (4분기)', convDate: '2027-12-31' },
  ];

  const summaries = quarters.map((item) => {
    const sim = simulateDcStrategy(cfg, reliefs, item.q, grade, annualReturnRate);
    const B =
      item.q === 'Q1'
        ? cfg.baseAvgBonusB.Q1
        : item.q === 'Q2'
        ? cfg.baseAvgBonusB.Q2
        : item.q === 'Q3'
        ? grade === 'A_KEEP'
          ? cfg.baseAvgBonusB.Q3_A
          : cfg.baseAvgBonusB.Q3_B
        : grade === 'A_KEEP'
        ? cfg.baseAvgBonusB.Q4_A
        : cfg.baseAvgBonusB.Q4_B;
    return {
      ...item,
      sim,
      B,
    };
  });

  const maxTargetBalance = Math.max(...summaries.map((s) => s.sim.yearEndBalance));

  return summaries.map(({ q, label, convDate, sim, B }) => ({
    quarter: q,
    label,
    conversionDate: convDate,
    payoutRateE: cfg.payoutRateE[q],
    avgSalaryA: Math.round(cfg.baseAvgSalaryA + sim.quarterlyOtPay[q] / 3),
    avgBonusB: B,
    dbLumpSum: sim.dbLumpSumWithRelief,
    balance0Pct: sim.yearEndBalance0Pct,
    balanceTargetRate: sim.yearEndBalance,
    balance8Pct: sim.yearEndBalance8Pct,
    diffFromBestAtTargetRate: sim.yearEndBalance - maxTargetBalance,
    auditStatus: sim.auditStatus,
  }));
}

/**
 * Long-term (15-year) DB vs DC break-even simulation across return rates
 */
export function simulateLongTermDbVsDc(
  cfg: DcProfileConfig,
  initialLumpSum: number,
  currentPayoutRateE: number,
  years: number = 15,
  wageGrowthRate: number = 0.055
): LongTermComparisonRow[] {
  const avgMonthlyWage = cfg.baseAvgSalaryA + cfg.baseAvgBonusB.Q2;
  const futureMonthlyWage = avgMonthlyWage * Math.pow(1 + wageGrowthRate, years);
  const futurePayoutRate = currentPayoutRateE + years;
  const dbProjected = Math.round(futureMonthlyWage * futurePayoutRate);

  const scenarios = [
    { rate: 0.04, label: '연 4.0% (원리금보장·예금)' },
    { rate: wageGrowthRate, label: `연 ${(wageGrowthRate * 100).toFixed(1)}% (임금상승률 동일)` },
    { rate: 0.065, label: '연 6.5% (TDF·글로벌 분산)' },
    { rate: 0.075, label: '연 7.5% (지수 ETF 70%)' },
    { rate: 0.09, label: '연 9.0% (적극적 장기 복리)' },
  ];

  return scenarios.map(({ rate, label }) => {
    let dcBal = initialLumpSum;
    for (let y = 1; y <= years; y++) {
      const annualWageY = avgMonthlyWage * 12 * Math.pow(1 + wageGrowthRate, y - 0.5);
      const dcContribution = annualWageY / 12;
      dcBal = dcBal * (1 + rate) + dcContribution;
    }
    const dcProjectedBalance = Math.round(dcBal);
    const diffAmount = dcProjectedBalance - dbProjected;
    const verdict =
      diffAmount < -5000000
        ? 'DB 유지 유리 (전환 비추천)'
        : Math.abs(diffAmount) <= 5000000
        ? '손익분기 구간 (DB와 유사)'
        : diffAmount < 80000000
        ? 'DC 전환 우위 시작'
        : 'DC 장기 복리 압도적 우위';

    return {
      returnRatePct: Number((rate * 100).toFixed(1)),
      label,
      dcProjectedBalance,
      dbProjectedBalance: dbProjected,
      diffAmount,
      verdict,
    };
  });
}

/**
 * Build the 8-hour worked slot set for a specific slot across 2027 (+ 2026 Q4 carry-over)
 */
function buildPersonalSlotsForAudit(
  schedule2027: DaySchedule[],
  slotNo: number,
  actions: DcPlannedAction[],
  priorWorkRecords: WorkRecord[] = []
): Set<number> {
  const slots = new Set<number>();
  const leaveDates = new Set(
    actions.filter((a) => a.actionType === 'PLANNED_LEAVE').map((a) => a.date)
  );

  // Include 2026 Q4 work records if present (for Jan-Mar 2027 90-day rolling hours)
  for (const r of priorWorkRecords) {
    if (r.slot_no !== slotNo || r.status === 'CANCELLED') continue;
    if (r.date >= '2026-10-01' && r.date <= '2026-12-31' && r.record_type === 'RELIEF' && r.relief_shift) {
      slots.add(toSlotIndex(dateStrToDayIndex(r.date), r.relief_shift));
    }
  }

  for (const day of schedule2027) {
    const s = day.shifts.find((sh) => sh.slotNo === slotNo);
    if (!s) continue;
    if (leaveDates.has(day.dateStr)) continue;
    const core = mapShiftCodeToCore(s.shiftCode);
    if (core) {
      slots.add(toSlotIndex(dateStrToDayIndex(day.dateStr), core));
    }
  }

  for (const a of actions) {
    if (a.actionType === 'PLANNED_RELIEF' && a.reliefShift) {
      slots.add(toSlotIndex(dateStrToDayIndex(a.date), a.reliefShift));
    }
  }

  return slots;
}

/**
 * Audit all 365 days of 2027 against the 4 legal Hard Constraints + pre-conversion N leave check
 */
export function auditDcPlanConstraints(
  schedule2027: DaySchedule[],
  slotNo: number,
  targetQ: QuarterKey,
  actions: DcPlannedAction[],
  priorWorkRecords: WorkRecord[] = []
): DcPlanConstraintAudit {
  const slots = buildPersonalSlotsForAudit(schedule2027, slotNo, actions, priorWorkRecords);

  let maxShiftsIn48h = 0;
  let maxHoursIn7d = 0;
  let maxAvgWeeklyHoursIn90d = 0;
  const ndViolations: string[] = [];
  const over48hDates: string[] = [];
  const over7dDates: string[] = [];
  const over90dDates: string[] = [];
  const preConversionNightLeaveWarnings: string[] = [];

  for (const day of schedule2027) {
    const dIdx = dateStrToDayIndex(day.dateStr);
    const nSlot = toSlotIndex(dIdx, 'N');
    const dSlot = toSlotIndex(dIdx, 'D');
    const aSlot = toSlotIndex(dIdx, 'A');

    if (slots.has(nSlot) && slots.has(dSlot)) {
      ndViolations.push(day.dateStr);
    }

    for (const sl of [nSlot, dSlot, aSlot]) {
      if (!slots.has(sl)) continue;
      const m = evaluateWindowMetricsAtSlot(slots, sl);
      if (m.maxShiftsIn48h > maxShiftsIn48h) maxShiftsIn48h = m.maxShiftsIn48h;
      if (m.maxHoursIn7d > maxHoursIn7d) maxHoursIn7d = m.maxHoursIn7d;
      if (m.avgWeeklyHoursIn90d > maxAvgWeeklyHoursIn90d) {
        maxAvgWeeklyHoursIn90d = m.avgWeeklyHoursIn90d;
      }
      if (m.maxShiftsIn48h > 3 && !over48hDates.includes(day.dateStr)) over48hDates.push(day.dateStr);
      if (m.maxHoursIn7d > 64 && !over7dDates.includes(day.dateStr)) over7dDates.push(day.dateStr);
      if (m.maxHoursIn90d > MAX_90D_HOURS && !over90dDates.includes(day.dateStr)) {
        over90dDates.push(day.dateStr);
      }
    }
  }

  // Check for Night (N) shift leaves inside the pre-conversion 3-month average-wage window
  for (const act of actions) {
    if (act.actionType !== 'PLANNED_LEAVE') continue;
    if (getQuarter(act.date) !== targetQ) continue;
    const day = schedule2027.find((d) => d.dateStr === act.date);
    const sh = day?.shifts.find((s) => s.slotNo === slotNo);
    if (sh && (sh.shiftCode === 'N' || sh.shiftCode === '3N')) {
      preConversionNightLeaveWarnings.push(
        `${act.date} (야간 ${sh.shiftCode} 연차 → 야간근로수당 차감으로 평균임금 A 하락 위험)`
      );
    }
  }

  const isValid =
    ndViolations.length === 0 &&
    over48hDates.length === 0 &&
    over7dDates.length === 0 &&
    over90dDates.length === 0;

  return {
    isValid,
    maxShiftsIn48h,
    maxHoursIn7d,
    maxAvgWeeklyHoursIn90d,
    ndViolations,
    over48hDates,
    over7dDates,
    over90dDates,
    preConversionNightLeaveWarnings,
  };
}

/**
 * Auto-generate Optimal 2027 Relief Golden Days + 12 Optimal Annual Leaves
 * Guaranteeing 0 legal constraint violations and SAFE AuditGuard balance (Q1 vs Q2).
 */
export function generateOptimalDcPlan(
  schedule2027: DaySchedule[],
  slotNo: number,
  targetQ: QuarterKey,
  targetMonthlyRelief: number = 2.5,
  minReliefGapDays: number = 6,
  priorWorkRecords: WorkRecord[] = []
): DcPlannedAction[] {
  const actions: DcPlannedAction[] = [];
  const slots = buildPersonalSlotsForAudit(schedule2027, slotNo, [], priorWorkRecords);

  // Target monthly counts (default 2.5/mo = 30/yr -> [2,3,2, 3,2,3, 2,3,2, 3,2,3] => Q1=7, Q2=8, Q3=7, Q4=8)
  const totalYearlyTarget = Math.round(targetMonthlyRelief * 12);
  const monthlyTargets = Array(12).fill(0);
  // Pattern that keeps Q1 & Q2 balanced within 1 shift
  const baseDistributionOrder = [1, 3, 5, 7, 9, 11, 0, 2, 4, 6, 8, 10]; // 0-indexed months
  const baseFloor = Math.floor(totalYearlyTarget / 12);
  const remainder = totalYearlyTarget % 12;
  for (let m = 0; m < 12; m++) monthlyTargets[m] = baseFloor;
  for (let i = 0; i < remainder; i++) {
    monthlyTargets[baseDistributionOrder[i % 12]] += 1;
  }

  const pickedReliefDayIndices: number[] = [];

  for (let month = 1; month <= 12; month++) {
    const quota = monthlyTargets[month - 1];
    if (quota <= 0) continue;

    const monthPrefix = `2027-${String(month).padStart(2, '0')}`;
    const monthDays = schedule2027.filter((d) => d.dateStr.startsWith(monthPrefix));

    interface ScoredDay {
      dateStr: string;
      dayIndex: number;
      reliefShift: CoreShift;
      priority: number;
      reasonTag: string;
    }

    const scoredCandidates: ScoredDay[] = [];

    for (const day of monthDays) {
      const idx = schedule2027.findIndex((d) => d.dateStr === day.dateStr);
      const currShift = day.shifts.find((s) => s.slotNo === slotNo);
      if (!currShift) continue;

      const prevShift = idx > 0 ? schedule2027[idx - 1].shifts.find((s) => s.slotNo === slotNo) : null;
      const ownCode = currShift.shiftCode;
      const prevCode = prevShift?.shiftCode || 'X';
      const isWeekend = day.dayOfWeek === 0 || day.dayOfWeek === 6;
      const isFriMonTue = day.dayOfWeek === 5 || day.dayOfWeek === 1 || day.dayOfWeek === 2;
      const isDayOwn = ownCode === 'D' || ownCode === '3D' || ownCode === '4D';
      const dIdx = dateStrToDayIndex(day.dateStr);

      const candidatesForDay: Array<{ shift: CoreShift; priority: number; reasonTag: string }> = [];

      // 1순위: 주말 + 전날 X + 본인 D/3D/4D -> A 대근 (13h 최고단가)
      if (isWeekend && prevCode === 'X' && isDayOwn) {
        candidatesForDay.push({
          shift: 'A',
          priority: 100,
          reasonTag: '1순위 골든데이 · 주말 본인D+A대근 (13h 최고단가)',
        });
      }
      // 2순위: 주말 + 전날 X + 본인 A -> D 대근 (12h + 전날 휴무)
      if (isWeekend && prevCode === 'X' && ownCode === 'A') {
        candidatesForDay.push({
          shift: 'D',
          priority: 90,
          reasonTag: '2순위 골든데이 · 주말 D대근+본인A (전날X)',
        });
      }
      // 3순위: 주말 + 전날 N + 본인 X -> 단독 D 대근 (24h 휴식, 최저 피로)
      if (isWeekend && (prevCode === 'N' || prevCode === '3N') && ownCode === 'X') {
        candidatesForDay.push({
          shift: 'D',
          priority: 82,
          reasonTag: '3순위 골든데이 · 주말 단독D (48h 2직 최저피로)',
        });
      }
      // 4순위: 평일(금/월/화) + 전날 X + 본인 D/3D/4D -> A 대근 (13h 최고단가)
      if (isFriMonTue && prevCode === 'X' && isDayOwn) {
        candidatesForDay.push({
          shift: 'A',
          priority: 76,
          reasonTag: '4순위 골든데이 · 평일 본인D+A대근 (13h 최고단가)',
        });
      }
      // 5순위 보완: 기타 평일 본인 D/3D/4D -> A 대근 (13h)
      if (!isWeekend && !isFriMonTue && isDayOwn) {
        candidatesForDay.push({
          shift: 'A',
          priority: 65,
          reasonTag: '본인주간+A대근 16h연근 (13h 단가)',
        });
      }
      // 6순위 보완: 본인 A -> D 대근 (12h)
      if (ownCode === 'A' && !(isWeekend && prevCode === 'X')) {
        candidatesForDay.push({
          shift: 'D',
          priority: 58,
          reasonTag: 'D대근+본인A 16h연근 (12h 단가)',
        });
      }
      // 7순위 보완: 휴무일(X) 단독 D 대근
      if (ownCode === 'X' && !(isWeekend && (prevCode === 'N' || prevCode === '3N'))) {
        candidatesForDay.push({
          shift: 'D',
          priority: 52,
          reasonTag: '휴무일(X) 단독 D 대근',
        });
      }

      for (const c of candidatesForDay) {
        scoredCandidates.push({
          dateStr: day.dateStr,
          dayIndex: dIdx,
          reliefShift: c.shift,
          priority: c.priority,
          reasonTag: c.reasonTag,
        });
      }
    }

    scoredCandidates.sort((a, b) => b.priority - a.priority || a.dayIndex - b.dayIndex);

    let pickedCount = 0;
    // Try with preferred minReliefGapDays first, then relax gap slightly if needed
    for (const gapThreshold of [minReliefGapDays, Math.max(3, minReliefGapDays - 2)]) {
      if (pickedCount >= quota) break;

      for (const cand of scoredCandidates) {
        if (pickedCount >= quota) break;
        if (actions.some((a) => a.date === cand.dateStr)) continue;

        const tooClose = pickedReliefDayIndices.some(
          (prevIdx) => Math.abs(prevIdx - cand.dayIndex) < gapThreshold
        );
        if (tooClose) continue;

        const targetSlot = toSlotIndex(cand.dayIndex, cand.reliefShift);
        if (slots.has(targetSlot)) continue;

        // Check Hard 1: N -> D same day
        const simSlots = new Set(slots);
        simSlots.add(targetSlot);
        if (
          simSlots.has(toSlotIndex(cand.dayIndex, 'N')) &&
          simSlots.has(toSlotIndex(cand.dayIndex, 'D'))
        ) {
          continue;
        }

        // Check Hard 2, 3, 4
        const m = evaluateWindowMetricsAtSlot(simSlots, targetSlot);
        if (m.maxShiftsIn48h > 3) continue;
        if (m.maxHoursIn7d > 64) continue;
        if (m.maxHoursIn90d > MAX_90D_HOURS) continue;

        // Commit this relief day
        slots.add(targetSlot);
        pickedReliefDayIndices.push(cand.dayIndex);
        pickedCount++;

        const isPreConversion = isBeforeOrInQuarter(cand.dateStr, targetQ);
        actions.push({
          id: `rel-${cand.dateStr}-${cand.reliefShift}`,
          date: cand.dateStr,
          actionType: 'PLANNED_RELIEF',
          reliefShift: cand.reliefShift,
          compMode: 'OT_PAY',
          isCompleted: false,
          reasonTag: cand.reasonTag,
          memo: isPreConversion
            ? 'OT 수당 100% 정산 권장 (전환 전 레버리지 극대화)'
            : '전환 후 탄력 운영 (OT 수당 또는 맞대근 선택)',
        });
      }
    }
  }

  // Optimal Annual Leave Planner (12 days):
  // - Never pick N shifts in pre-conversion targetQ
  // - Prefer D shifts before conversion (zero night allowance loss)
  // - Prioritize post-conversion 3D/4D float weeks & holiday bridges
  const plannedReliefDates = new Set(actions.map((a) => a.date));
  const leaveCandidates: Array<{ dateStr: string; dayIndex: number; score: number; reasonTag: string }> = [];

  for (const day of schedule2027) {
    if (plannedReliefDates.has(day.dateStr)) continue;
    const sh = day.shifts.find((s) => s.slotNo === slotNo);
    if (!sh || sh.shiftCode === 'X') continue;

    const q = getQuarter(day.dateStr);
    const dIdx = dateStrToDayIndex(day.dateStr);
    const isPreOrInTarget = isBeforeOrInQuarter(day.dateStr, targetQ);
    const isInTargetQ = q === targetQ;
    const isFloatDay = sh.shiftCode === '3D' || sh.shiftCode === '4D';
    const isNight = sh.shiftCode === 'N' || sh.shiftCode === '3N';

    // Strictly skip N leaves in the 3-month pre-conversion window
    if (isInTargetQ && isNight) continue;

    let score = 0;
    let reasonTag = '일반 연차 추천';

    if (!isPreOrInTarget && isFloatDay) {
      score = 100;
      reasonTag = '전환 직후 통상Day(3D/4D) 최적 연차';
    } else if (!isPreOrInTarget && (day.dayOfWeek === 5 || day.dayOfWeek === 1)) {
      score = 88;
      reasonTag = '전환 후 월·금 연휴 연계 연차';
    } else if (isInTargetQ && sh.shiftCode === 'D') {
      score = 72;
      reasonTag = '전환 전 주간(D) 연차 · 야간수당 손실 0원';
    } else if (!isInTargetQ && sh.shiftCode === 'D') {
      score = 76;
      reasonTag = '주간(D) 연차 · 야간수당 손실 0원';
    } else {
      continue;
    }

    leaveCandidates.push({ dateStr: day.dateStr, dayIndex: dIdx, score, reasonTag });
  }

  leaveCandidates.sort((a, b) => b.score - a.score || a.dayIndex - b.dayIndex);

  const pickedLeaveDayIndices: number[] = [];
  for (const lc of leaveCandidates) {
    if (pickedLeaveDayIndices.length >= 12) break;
    // Spread leaves at least 14 days apart (except post-conversion float week where consecutive days are great)
    const minLeaveSpacing = lc.score >= 100 ? 7 : 18;
    if (pickedLeaveDayIndices.some((p) => Math.abs(p - lc.dayIndex) < minLeaveSpacing)) continue;

    pickedLeaveDayIndices.push(lc.dayIndex);
    actions.push({
      id: `leave-${lc.dateStr}`,
      date: lc.dateStr,
      actionType: 'PLANNED_LEAVE',
      compMode: 'OT_PAY',
      isCompleted: false,
      reasonTag: lc.reasonTag,
      memo: '야간수당 차감 회피 전략 연차',
    });
  }

  return actions.sort((a, b) => a.date.localeCompare(b.date));
}
