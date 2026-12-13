import * as XLSX from 'xlsx';
import {
  DcPlannedAction,
  DcProfileConfig,
  QuarterKey,
  SAMPLE_GENERIC_DC_PROFILE,
  calcReliefPay,
  getQuarter,
  simulateDcStrategy,
} from '../engine/dcStrategyEngine';
import { supabase, isSupabaseConfigured } from './supabaseClient';

const STORAGE_KEY = 'radshift_personal_dc_strategy_v1';

export interface StoredDcStrategyState {
  slotNo: number;
  targetQuarter: QuarterKey;
  evalGrade: 'A_KEEP' | 'B_DROP';
  expectedReturnRate: number;
  targetMonthlyRelief: number;
  minReliefGapDays: number;
  profile: DcProfileConfig;
  actions: DcPlannedAction[];
  checklistDone: Record<string, boolean>;
  updatedAt: string;
}

export function getDefaultDcStrategyState(): StoredDcStrategyState {
  return {
    slotNo: 5,
    targetQuarter: 'Q2',
    evalGrade: 'B_DROP',
    expectedReturnRate: 0.06,
    targetMonthlyRelief: 2.5,
    minReliefGapDays: 6,
    profile: { ...SAMPLE_GENERIC_DC_PROFILE },
    actions: [],
    checklistDone: {},
    updatedAt: new Date().toISOString(),
  };
}

export function loadLocalDcStrategyState(): StoredDcStrategyState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultDcStrategyState();
    const parsed = JSON.parse(raw);
    return {
      ...getDefaultDcStrategyState(),
      ...parsed,
      profile: {
        ...SAMPLE_GENERIC_DC_PROFILE,
        ...(parsed.profile || {}),
        baseAvgBonusB: {
          ...SAMPLE_GENERIC_DC_PROFILE.baseAvgBonusB,
          ...(parsed.profile?.baseAvgBonusB || {}),
        },
        payoutRateE: {
          ...SAMPLE_GENERIC_DC_PROFILE.payoutRateE,
          ...(parsed.profile?.payoutRateE || {}),
        },
        dcQuarterlyBase: {
          ...SAMPLE_GENERIC_DC_PROFILE.dcQuarterlyBase,
          ...(parsed.profile?.dcQuarterlyBase || {}),
        },
      },
      actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      checklistDone: parsed.checklistDone || {},
    };
  } catch {
    return getDefaultDcStrategyState();
  }
}

export function saveLocalDcStrategyState(state: StoredDcStrategyState): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...state,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch (err) {
    console.error('Failed to save DC strategy state locally:', err);
  }
}

/**
 * Load personal DC profile & planned actions from Supabase (strict RLS: auth.uid() = user_id)
 */
export async function loadPersonalDcStrategyFromSupabase(): Promise<StoredDcStrategyState | null> {
  if (!isSupabaseConfigured) return null;

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const [{ data: profileRow, error: pErr }, { data: actionRows, error: aErr }] = await Promise.all([
      supabase.from('user_dc_strategy_profiles').select('*').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('user_dc_planned_actions')
        .select('*')
        .eq('user_id', user.id)
        .order('action_date', { ascending: true }),
    ]);

    if (pErr || !profileRow) return null;

    const qRaw = String(profileRow.target_conversion_quarter || '2027-Q2').replace('2027-', '') as QuarterKey;
    const actions: DcPlannedAction[] =
      !aErr && Array.isArray(actionRows)
        ? actionRows.map((row: any) => ({
            id: row.id || `${row.action_date}-${row.action_type}`,
            date: row.action_date,
            actionType: row.action_type,
            reliefShift: row.relief_shift ?? undefined,
            compMode: row.comp_mode || 'OT_PAY',
            isCompleted: Boolean(row.is_completed),
            memo: row.memo || undefined,
          }))
        : [];

    const base = getDefaultDcStrategyState();
    return {
      ...base,
      slotNo: Number(profileRow.slot_no) || base.slotNo,
      targetQuarter: ['Q1', 'Q2', 'Q3', 'Q4'].includes(qRaw) ? qRaw : 'Q2',
      evalGrade: profileRow.eval_grade_scenario === 'A_KEEP' ? 'A_KEEP' : 'B_DROP',
      expectedReturnRate: Number(profileRow.expected_dc_return_rate ?? 0.06),
      targetMonthlyRelief: Number(profileRow.target_monthly_relief ?? 2.5),
      minReliefGapDays: Number(profileRow.min_relief_gap_days ?? 6),
      profile: {
        baseWageMonthly: Number(profileRow.base_wage_monthly || base.profile.baseWageMonthly),
        hourlyOrdinaryWage: Number(profileRow.hourly_ordinary_wage || base.profile.hourlyOrdinaryWage),
        baseAvgSalaryA: Number(profileRow.base_avg_salary_a || base.profile.baseAvgSalaryA),
        baseAvgBonusB: { ...base.profile.baseAvgBonusB, ...(profileRow.base_avg_bonus_b || {}) },
        payoutRateE: { ...base.profile.payoutRateE, ...(profileRow.payout_rate_e || {}) },
        dcQuarterlyBase: { ...base.profile.dcQuarterlyBase, ...(profileRow.dc_quarterly_base || {}) },
      },
      actions,
      updatedAt: profileRow.updated_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/**
 * Sync personal DC profile & planned actions to Supabase ONLY if user has an authenticated session
 * (strict RLS: auth.uid() = user_id — invisible even to L3_ADMIN)
 */
export async function syncDcStrategyToPersonalSupabase(
  state: StoredDcStrategyState
): Promise<{ synced: boolean; message: string }> {
  if (!isSupabaseConfigured) {
    return { synced: false, message: '브라우저 로컬 저장소에 안전하게 보관되었습니다.' };
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return {
        synced: false,
        message: '로컬 저장 완료 (Supabase 본인 계정 로그인 시 본인전용 RLS 클라우드 동기화 지원)',
      };
    }

    const { error } = await supabase.from('user_dc_strategy_profiles').upsert(
      {
        user_id: user.id,
        target_conversion_quarter: `2027-${state.targetQuarter}`,
        slot_no: state.slotNo,
        base_wage_monthly: state.profile.baseWageMonthly,
        hourly_ordinary_wage: state.profile.hourlyOrdinaryWage,
        base_avg_salary_a: state.profile.baseAvgSalaryA,
        base_avg_bonus_b: state.profile.baseAvgBonusB,
        payout_rate_e: state.profile.payoutRateE,
        dc_quarterly_base: state.profile.dcQuarterlyBase,
        eval_grade_scenario: state.evalGrade,
        expected_dc_return_rate: state.expectedReturnRate,
        target_monthly_relief: state.targetMonthlyRelief,
        min_relief_gap_days: state.minReliefGapDays,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    if (error) {
      return { synced: false, message: `로컬 저장 완료 (클라우드 동기화 보류: ${error.message})` };
    }

    // Replace personal planned actions under strict owner-only RLS
    await supabase.from('user_dc_planned_actions').delete().eq('user_id', user.id);
    if (state.actions.length > 0) {
      const actionRows = state.actions.map((a) => ({
        user_id: user.id,
        action_date: a.date,
        action_type: a.actionType,
        relief_shift: a.reliefShift || null,
        comp_mode: a.compMode || 'OT_PAY',
        is_completed: Boolean(a.isCompleted),
        memo: a.memo || a.reasonTag || null,
      }));
      const { error: actErr } = await supabase
        .from('user_dc_planned_actions')
        .upsert(actionRows, { onConflict: 'user_id,action_date,action_type' });
      if (actErr) {
        return {
          synced: false,
          message: `프로필은 클라우드 동기화되었으나 계획표 동기화 보류: ${actErr.message}`,
        };
      }
    }

    return {
      synced: true,
      message: `본인 전용 RLS 클라우드에 설정 + ${state.actions.length}건 계획표가 안전하게 동기화되었습니다. (L3 관리자 포함 타인 열람 불가)`,
    };
  } catch (err: any) {
    return { synced: false, message: `로컬 저장 완료 (${err.message})` };
  }
}

export function exportDcStrategyJsonBackup(state: StoredDcStrategyState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RadShift_K34_DC_Strategy_Backup_${new Date().toISOString().slice(0, 10)}.private.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportDcStrategyToExcel(state: StoredDcStrategyState, memberLabel: string): void {
  const wb = XLSX.utils.book_new();
  const reliefs = state.actions
    .filter((a) => a.actionType === 'PLANNED_RELIEF' && a.reliefShift)
    .map((a) => ({
      date: a.date,
      shift: a.reliefShift!,
      compMode: a.compMode,
      isCompleted: a.isCompleted,
    }));

  const sim = simulateDcStrategy(
    state.profile,
    reliefs,
    state.targetQuarter,
    state.evalGrade,
    state.expectedReturnRate
  );

  // Sheet 1: Summary
  const summaryRows = [
    ['RadShift_K34 2027년 개인 DB→DC 전환 전략 요약'],
    ['대상 슬롯', `Slot ${state.slotNo} (${memberLabel})`],
    ['목표 전환 분기', `2027-${state.targetQuarter}`],
    ['경영평가 시나리오', state.evalGrade === 'B_DROP' ? 'B등급 하락 (보수)' : 'A등급 유지'],
    ['DC 기대수익률', `${(state.expectedReturnRate * 100).toFixed(1)}%`],
    [],
    ['항목', '금액 / 수치'],
    ['기준 DB 전환금 (대근 0회)', sim.dbLumpSumBase],
    ['계획 반영 예상 DB 전환금', sim.dbLumpSumWithRelief],
    ['대근 레버리지 증가액', sim.dbGainFromRelief],
    ['전환 전 vs 후 레버리지 배수', `${sim.leverageRatio}배`],
    ['2027년 말 예상 잔액', sim.yearEndBalance],
    ['연간 계획 대근수당 합계', sim.totalAnnualOtPay],
    ['유의사항 4-가 감사 결과', `${sim.auditStatus} - ${sim.auditMessage}`],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, ws1, 'DC전환_요약');

  // Sheet 2: Planned Actions
  const planRows: any[][] = [
    ['일자', '분기', '구분', '대근 직종', '보상 방식', '예상 대근수당(원)', '수행 여부', '전략 사유', '비고'],
  ];
  for (const act of state.actions) {
    const pay =
      act.actionType === 'PLANNED_RELIEF' && act.reliefShift && act.compMode === 'OT_PAY'
        ? calcReliefPay(act.reliefShift, state.profile.hourlyOrdinaryWage)
        : 0;
    planRows.push([
      act.date,
      getQuarter(act.date),
      act.actionType === 'PLANNED_RELIEF' ? '계획 대근' : '계획 연차',
      act.reliefShift || '-',
      act.actionType === 'PLANNED_RELIEF'
        ? act.compMode === 'OT_PAY'
          ? '시간외수당(OT)'
          : '맞대근 크레딧'
        : '-',
      pay,
      act.isCompleted ? '완료' : '계획',
      act.reasonTag || '',
      act.memo || '',
    ]);
  }
  const ws2 = XLSX.utils.aoa_to_sheet(planRows);
  XLSX.utils.book_append_sheet(wb, ws2, '2027_대근연차_플랜');

  XLSX.writeFile(wb, `RadShift_K34_2027_DC전환전략_S${state.slotNo}.xlsx`);
}

export function exportDcPlanToICS(actions: DcPlannedAction[], memberLabel: string): void {
  const events: string[] = [];
  for (const act of actions) {
    const dateCompact = act.date.replace(/-/g, '');
    let startHour = 8;
    let endHour = 16;
    let title = '';

    if (act.actionType === 'PLANNED_LEAVE') {
      title = `[DC전략 연차] ${act.reasonTag || '전략 연차'}`;
      startHour = 8;
      endHour = 16;
    } else if (act.reliefShift === 'A') {
      title = `[DC전략 대근 A] 16:00~24:00 (13h 단가)`;
      startHour = 16;
      endHour = 24;
    } else if (act.reliefShift === 'N') {
      title = `[DC전략 대근 N] 00:00~08:00 (15h 단가)`;
      startHour = 0;
      endHour = 8;
    } else {
      title = `[DC전략 대근 D] 08:00~16:00 (12h 단가)`;
      startHour = 8;
      endHour = 16;
    }

    events.push(
      [
        'BEGIN:VEVENT',
        `UID:dc-plan-${act.date}-${act.actionType}@radshift.k34`,
        `DTSTAMP:${dateCompact}T000000Z`,
        `DTSTART:${dateCompact}T${String(startHour).padStart(2, '0')}0000`,
        `DTEND:${dateCompact}T${String(endHour).padStart(2, '0')}0000`,
        `SUMMARY:${title}`,
        `DESCRIPTION:${memberLabel} | ${act.memo || act.reasonTag || ''}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
      ].join('\r\n')
    );
  }

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//RadShift_K34//Personal DC Strategy//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:2027_DC전환전략_${memberLabel}`,
    events.join('\r\n'),
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RadShift_K34_2027_DC전략캘린더.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
