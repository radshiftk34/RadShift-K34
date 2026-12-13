import React, { useState, useMemo, useEffect, useRef } from 'react';
import { DaySchedule } from '../engine/types';
import { CoreShift, WorkRecord } from '../engine/reliefEngine';
import {
  QuarterKey,
  DcPlannedAction,
  calcReliefPay,
  getQuarter,
  isBeforeOrInQuarter,
  simulateDcStrategy,
  compareAllQuarters,
  simulateLongTermDbVsDc,
  auditDcPlanConstraints,
  generateOptimalDcPlan,
  SAMPLE_GENERIC_DC_PROFILE,
} from '../engine/dcStrategyEngine';
import {
  StoredDcStrategyState,
  loadLocalDcStrategyState,
  saveLocalDcStrategyState,
  loadPersonalDcStrategyFromSupabase,
  syncDcStrategyToPersonalSupabase,
  exportDcStrategyJsonBackup,
  exportDcStrategyToExcel,
  exportDcPlanToICS,
} from '../services/dcStrategyService';
import { AuthSessionState } from '../services/authService';
import { getExcelBadgeStyle } from '../data/master2027Data';
import {
  TrendingUp,
  Eye,
  EyeOff,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Sliders,
  Calendar,
  Download,
  Upload,
  CheckCircle2,
  CheckSquare,
  Square,
  FileSpreadsheet,
  Lock,
  Settings,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  X,
  BarChart3,
  ClipboardCheck,
  Coins,
} from 'lucide-react';

interface DcStrategyOptimizerProps {
  schedule2027: DaySchedule[];
  workRecords?: WorkRecord[];
  anonymize: boolean;
  authSession?: AuthSessionState;
  onOpenAuthModal?: () => void;
}

const CHECKLIST_ITEMS = [
  {
    id: 'c1',
    title: '시간외근무 균일 분산 확인 (유의사항 4-가 반려 방지)',
    desc: '전환 직전 3개월(2분기)만 시간외근무가 급증하지 않도록 1분기부터 균일하게 월 2~3회 수준 유지',
  },
  {
    id: 'c2',
    title: '2026년 임금인상 소급 및 2027년 1~6월 급여 반영 확인',
    desc: '임금인상 타결분이 기준임금과 최근 3개월 급여평균(A)에 100% 반영되었는지 급여명세서 점검',
  },
  {
    id: 'c3',
    title: '월말~익월 초 포털 퇴직급여 시뮬레이션 재조회',
    desc: '매월 16~25일은 당월 급여 미마감으로 오차 발생 → 반드시 월말~익월 초에 급여복지포털에서 최초불입금 확인',
  },
  {
    id: 'c4',
    title: '전환 직전 3개월 야간(N) 연차 회피 및 주간(D) 연차 활용',
    desc: '평균임금 산정 기간 중 야간근로수당 차감을 방지하고, 장기 연차는 전환 직후 통상Day(3D/4D) 주간에 배치',
  },
  {
    id: 'c5',
    title: '직능승급 일정 및 DC 연금사업자(증권사 ETF/TDF) 사전 비교',
    desc: '실적배당형(연 6.5%+ 목표) 운용 계획 시 수수료·ETF 실시간 매매가 유리한 증권사 DC 계좌 사전 개설',
  },
  {
    id: 'c6',
    title: '전환 창구 신청 기한 엄수 (3월말: 2말~3초 / 6월말: 5말~6초)',
    desc: '사내 공지 확인 후 신청서 제출 → 최초불입금 확인(22~23일경) → 분기 말일 납입 완료 확인',
  },
];

export const DcStrategyOptimizer: React.FC<DcStrategyOptimizerProps> = ({
  schedule2027,
  workRecords = [],
  anonymize,
  authSession,
  onOpenAuthModal,
}) => {
  const [state, setState] = useState<StoredDcStrategyState>(() => loadLocalDcStrategyState());
  // Privacy-by-Default: blur sensitive salary/retirement figures on initial mount
  const [blurMoney, setBlurMoney] = useState<boolean>(true);
  const [showProfileEditor, setShowProfileEditor] = useState<boolean>(false);
  const [activeSubTab, setActiveSubTab] = useState<'planner' | 'compare' | 'checklist'>('planner');
  const [selectedMonth, setSelectedMonth] = useState<number>(4); // Default to April (Q2 start)
  const [editingDateStr, setEditingDateStr] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  // Auto-load personal DC strategy from owner-only RLS Supabase when authenticated
  useEffect(() => {
    if (!authSession?.isAuthenticated) return;
    let active = true;
    loadPersonalDcStrategyFromSupabase().then((remote) => {
      if (active && remote) {
        setState(remote);
        setSyncMessage('본인 전용 RLS 클라우드에서 개인 DC 전략을 불러왔습니다.');
      }
    });
    return () => {
      active = false;
    };
  }, [authSession?.isAuthenticated, authSession?.userId]);

  // Persist locally whenever state changes
  useEffect(() => {
    saveLocalDcStrategyState(state);
  }, [state]);

  // Member names for Slot 1~9 from 2027 schedule
  const slotMemberNames = useMemo(() => {
    const firstDay = schedule2027[0];
    const map: Record<number, string> = {};
    for (let s = 1; s <= 9; s++) {
      const sh = firstDay?.shifts.find((item) => item.slotNo === s);
      map[s] = anonymize ? `HP-0${s}` : sh?.memberName || `Slot ${s}`;
    }
    return map;
  }, [schedule2027, anonymize]);

  const activeMemberLabel = slotMemberNames[state.slotNo] || `Slot ${state.slotNo}`;

  // Planned reliefs for simulation engine
  const plannedReliefs = useMemo(
    () =>
      state.actions
        .filter((a) => a.actionType === 'PLANNED_RELIEF' && a.reliefShift)
        .map((a) => ({
          date: a.date,
          shift: a.reliefShift!,
          compMode: a.compMode,
          isCompleted: a.isCompleted,
        })),
    [state.actions]
  );

  // Real-time 0ms simulation
  const sim = useMemo(
    () =>
      simulateDcStrategy(
        state.profile,
        plannedReliefs,
        state.targetQuarter,
        state.evalGrade,
        state.expectedReturnRate
      ),
    [state.profile, plannedReliefs, state.targetQuarter, state.evalGrade, state.expectedReturnRate]
  );

  const quarterComparisons = useMemo(
    () => compareAllQuarters(state.profile, plannedReliefs, state.evalGrade, state.expectedReturnRate),
    [state.profile, plannedReliefs, state.evalGrade, state.expectedReturnRate]
  );

  const longTermRows = useMemo(
    () =>
      simulateLongTermDbVsDc(
        state.profile,
        sim.dbLumpSumWithRelief,
        state.profile.payoutRateE[state.targetQuarter],
        15,
        state.profile.wageGrowthRate ?? 0.055
      ),
    [state.profile, sim.dbLumpSumWithRelief, state.targetQuarter]
  );

  const constraintAudit = useMemo(
    () =>
      auditDcPlanConstraints(
        schedule2027,
        state.slotNo,
        state.targetQuarter,
        state.actions,
        workRecords
      ),
    [schedule2027, state.slotNo, state.targetQuarter, state.actions, workRecords]
  );

  // Format KRW cleanly (억/만 원)
  const formatWonMan = (won: number) => {
    const sign = won < 0 ? '-' : '';
    const abs = Math.abs(won);
    const man = Math.round(abs / 10000);
    if (man >= 10000) {
      const eok = Math.floor(man / 10000);
      const remMan = man % 10000;
      return `${sign}${eok}억 ${remMan.toLocaleString()}만 원`;
    }
    return `${sign}${man.toLocaleString()}만 원`;
  };

  const formatCompactMan = (won: number) => {
    const sign = won < 0 ? '-' : '+';
    return `${sign}${(Math.abs(won) / 10000).toFixed(1)}만`;
  };

  const moneyClass = blurMoney ? 'blur-sm select-none transition-all' : 'transition-all';

  // One-click Optimal Auto-Planner
  const handleAutoGeneratePlan = () => {
    const generated = generateOptimalDcPlan(
      schedule2027,
      state.slotNo,
      state.targetQuarter,
      state.targetMonthlyRelief,
      state.minReliefGapDays,
      workRecords
    );
    setState((prev) => ({ ...prev, actions: generated }));
    setSyncMessage(
      `2027년 최적 대근 ${generated.filter((a) => a.actionType === 'PLANNED_RELIEF').length}건 · 전략 연차 ${
        generated.filter((a) => a.actionType === 'PLANNED_LEAVE').length
      }건이 4대 법정제약 0건 위반 조건으로 자동 배치되었습니다!`
    );
    setTimeout(() => setSyncMessage(null), 5000);
  };

  const handleSaveCloud = async () => {
    saveLocalDcStrategyState(state);
    const res = await syncDcStrategyToPersonalSupabase(state);
    setSyncMessage(res.message);
    setTimeout(() => setSyncMessage(null), 4000);
  };

  const handleImportProfileJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      setState((prev) => ({
        ...prev,
        ...parsed,
        profile: {
          ...SAMPLE_GENERIC_DC_PROFILE,
          ...(parsed.profile || {}),
        },
        actions: Array.isArray(parsed.actions) ? parsed.actions : prev.actions,
      }));
      setSyncMessage('개인 DC 전략 JSON 백업을 성공적으로 불러왔습니다.');
      setTimeout(() => setSyncMessage(null), 4000);
    } catch (err: any) {
      alert(`JSON 불러오기 실패: ${err.message}`);
    }
  };

  // Actions indexed by date
  const actionByDate = useMemo(() => {
    const map: Record<string, DcPlannedAction> = {};
    for (const a of state.actions) {
      map[a.date] = a;
    }
    return map;
  }, [state.actions]);

  // Calendar days for selectedMonth in 2027
  const monthDays2027 = useMemo(() => {
    const prefix = `2027-${String(selectedMonth).padStart(2, '0')}`;
    return schedule2027.filter((d) => d.dateStr.startsWith(prefix));
  }, [schedule2027, selectedMonth]);

  const calendarCells = useMemo(() => {
    if (monthDays2027.length === 0) return [];
    const startDow = monthDays2027[0].dayOfWeek;
    const cells: Array<DaySchedule | null> = [];
    for (let i = 0; i < startDow; i++) cells.push(null);
    monthDays2027.forEach((d) => cells.push(d));
    return cells;
  }, [monthDays2027]);

  // Day editor helpers
  const editingDayInfo = useMemo(
    () => (editingDateStr ? schedule2027.find((d) => d.dateStr === editingDateStr) || null : null),
    [editingDateStr, schedule2027]
  );

  const upsertDayAction = (dateStr: string, nextAction: DcPlannedAction | null) => {
    setState((prev) => {
      const filtered = prev.actions.filter((a) => a.date !== dateStr);
      if (!nextAction) return { ...prev, actions: filtered };
      return {
        ...prev,
        actions: [...filtered, nextAction].sort((a, b) => a.date.localeCompare(b.date)),
      };
    });
  };

  const toggleActionCompleted = (dateStr: string) => {
    setState((prev) => ({
      ...prev,
      actions: prev.actions.map((a) =>
        a.date === dateStr ? { ...a, isCompleted: !a.isCompleted } : a
      ),
    }));
  };

  const totalPlannedReliefs = plannedReliefs.length;
  const totalPlannedLeaves = state.actions.filter((a) => a.actionType === 'PLANNED_LEAVE').length;
  const totalViolations =
    constraintAudit.ndViolations.length +
    constraintAudit.over48hDates.length +
    constraintAudit.over7dDates.length +
    constraintAudit.over90dDates.length;

  return (
    <div className="max-w-6xl mx-auto space-y-4 sm:space-y-6">
      {/* 1. Hero Header with Privacy Blur & Profile Controls */}
      <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white rounded-2xl p-4 sm:p-6 shadow-lg border border-slate-700 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-start sm:items-center space-x-3">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-400 text-slate-950 shrink-0">
                  DB → DC 전환 전략
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-emerald-200 border border-emerald-500/30 flex items-center gap-1 shrink-0">
                  <Lock className="w-3 h-3" />
                  개인 전용 · 로컬/RLS 보호
                </span>
              </div>
              <h1 className="text-lg sm:text-2xl font-black tracking-tight mt-1">
                2027 DB→DC 퇴직연금 전환 · 최적 대근 시뮬레이터
              </h1>
              <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                전환 전·후 {sim.leverageRatio}배 레버리지 극대화 · 유의사항 4-가(시간외 집중 반려) 방어 · 4대 법정근로시간 100% 준수
              </p>
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Slot Selector */}
            <select
              value={state.slotNo}
              onChange={(e) =>
                setState((prev) => ({ ...prev, slotNo: Number(e.target.value) }))
              }
              className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
              aria-label="2027년 대상 슬롯 선택"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
                <option key={s} value={s}>
                  2027년 S{s}: {slotMemberNames[s]}
                </option>
              ))}
            </select>

            {/* Privacy Blur Toggle */}
            <button
              type="button"
              onClick={() => setBlurMoney((v) => !v)}
              className={`min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center space-x-1.5 transition-colors ${
                blurMoney
                  ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                  : 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
              }`}
              title="사무실·현장에서 타인에게 금액이 보이지 않도록 블러 처리 (기본 ON)"
            >
              {blurMoney ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              <span>{blurMoney ? '금액 숨김 ON (보기)' : '금액 블러'}</span>
            </button>

            {!authSession?.isAuthenticated && onOpenAuthModal && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold border border-indigo-400/60 bg-indigo-600/90 hover:bg-indigo-500 text-white flex items-center space-x-1.5 transition-colors"
                title="본인 전용 RLS 클라우드(L3 관리자 포함 타인 열람 불가)에 동기화하려면 로그인하세요"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>RLS 로그인</span>
              </button>
            )}

            {/* Profile Parameter Settings Toggle */}
            <button
              type="button"
              onClick={() => setShowProfileEditor((v) => !v)}
              className={`min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center space-x-1.5 transition-colors ${
                showProfileEditor
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>내 급여 설정</span>
              {showProfileEditor ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Collapsible Private Profile Parameters Editor */}
        {showProfileEditor && (
          <div className="p-4 rounded-2xl bg-slate-800/90 border border-slate-600/80 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-700">
              <div>
                <h3 className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                  <Lock className="w-4 h-4" />
                  개인 급여·퇴직금 시뮬레이션 파라미터 (브라우저 로컬 / 본인 RLS 전용)
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  기본값은 공개용 예시 수치입니다. 사내 급여복지포털의 본인 수치를 입력하면 이 기기(또는 본인 로그인 RLS)에만 저장됩니다.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportProfileJson(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => importFileRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>JSON 불러오기</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportDcStrategyJsonBackup(state)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>JSON 백업</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveCloud}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  저장/동기화
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-slate-300 font-bold block mb-1">월 기준임금 (원)</label>
                <input
                  type="number"
                  value={state.profile.baseWageMonthly}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 0;
                    setState((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        baseWageMonthly: v,
                        hourlyOrdinaryWage: Math.round(v / 209),
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">통상시급 (기준임금÷209 보정)</label>
                <input
                  type="number"
                  value={state.profile.hourlyOrdinaryWage}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, hourlyOrdinaryWage: Number(e.target.value) || 0 },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-emerald-300 font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">기준 급여평균 A (원)</label>
                <input
                  type="number"
                  value={state.profile.baseAvgSalaryA}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      profile: { ...prev.profile, baseAvgSalaryA: Number(e.target.value) || 0 },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-slate-300 font-bold block mb-1">2분기(6월말) 지급률 E</label>
                <input
                  type="number"
                  step="0.001"
                  value={state.profile.payoutRateE.Q2}
                  onChange={(e) => {
                    const q2 = Number(e.target.value) || 0;
                    setState((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        payoutRateE: {
                          Q1: Number((q2 - 0.25).toFixed(3)),
                          Q2: q2,
                          Q3: Number((q2 + 0.252).toFixed(3)),
                          Q4: Number((q2 + 0.504).toFixed(3)),
                        },
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-amber-300 font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-slate-300 font-bold block mb-1">2분기 상여평균 B (원)</label>
                <input
                  type="number"
                  value={state.profile.baseAvgBonusB.Q2}
                  onChange={(e) => {
                    const q2b = Number(e.target.value) || 0;
                    setState((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        baseAvgBonusB: {
                          ...prev.profile.baseAvgBonusB,
                          Q1: Math.round(q2b * 0.995),
                          Q2: q2b,
                          Q3_A: Math.round(q2b * 1.015),
                          Q3_B: Math.round(q2b * 0.934),
                          Q4_A: Math.round(q2b * 1.022),
                          Q4_B: Math.round(q2b * 0.94),
                        },
                      },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-slate-300 font-bold block mb-1">전환 후 3분기 기본 DC 부담금(B하락)</label>
                <input
                  type="number"
                  value={state.profile.dcQuarterlyBase.Q3_B}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        dcQuarterlyBase: {
                          ...prev.profile.dcQuarterlyBase,
                          Q3_B: Number(e.target.value) || 0,
                        },
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white font-mono font-bold"
                />
              </div>

              <div>
                <label className="text-slate-300 font-bold block mb-1">전환 후 4분기 기본 DC 부담금</label>
                <input
                  type="number"
                  value={state.profile.dcQuarterlyBase.Q4}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      profile: {
                        ...prev.profile,
                        dcQuarterlyBase: {
                          ...prev.profile.dcQuarterlyBase,
                          Q4: Number(e.target.value) || 0,
                        },
                      },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white font-mono font-bold"
                />
              </div>

              <div className="flex items-end">
                <div className="w-full p-2 rounded-lg bg-slate-900/80 border border-slate-700 text-[11px] text-slate-300">
                  <div>
                    D 대근(12h): <strong className={`text-sky-300 ${moneyClass}`}>{calcReliefPay('D', state.profile.hourlyOrdinaryWage).toLocaleString()}원</strong>
                  </div>
                  <div>
                    A 대근(13h): <strong className={`text-amber-300 ${moneyClass}`}>{calcReliefPay('A', state.profile.hourlyOrdinaryWage).toLocaleString()}원</strong> (+8.3%)
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sync / Status Banner */}
      {syncMessage && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center space-x-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {/* 2. Top 4 Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* KPI 1: Expected DB Lump Sum */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-500">예상 DB 전환금 ({state.targetQuarter})</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
              레버리지 {sim.leverageRatio}배
            </span>
          </div>
          <div className={`text-xl sm:text-2xl font-black text-slate-900 ${moneyClass}`}>
            {formatWonMan(sim.dbLumpSumWithRelief)}
          </div>
          <div className={`text-xs font-extrabold text-emerald-700 ${moneyClass}`}>
            기준안 대비 +{formatWonMan(sim.dbGainFromRelief)} ({state.targetQuarter} 대근 {sim.quarterlyCounts[state.targetQuarter]}회)
          </div>
        </div>

        {/* KPI 2: 2027 Year-End Balance */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-500">2027년 말 예상 잔액</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-brand-100 text-brand-800">
              연 {(state.expectedReturnRate * 100).toFixed(1)}% · {state.evalGrade === 'B_DROP' ? '경평 B' : '경평 A'}
            </span>
          </div>
          <div className={`text-xl sm:text-2xl font-black text-brand-700 ${moneyClass}`}>
            {formatWonMan(sim.yearEndBalance)}
          </div>
          <div className={`text-xs text-slate-500 font-semibold ${moneyClass}`}>
            연간 계획 OT 수당 합계: {formatWonMan(sim.totalAnnualOtPay)}
          </div>
        </div>

        {/* KPI 3: AuditGuard (유의사항 4-가) */}
        <div
          className={`p-4 rounded-2xl border shadow-sm space-y-1.5 ${
            sim.auditStatus === 'SAFE'
              ? 'bg-emerald-50/70 border-emerald-200'
              : sim.auditStatus === 'WARNING'
              ? 'bg-amber-50/70 border-amber-300'
              : 'bg-rose-50/80 border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">유의사항 4-가 반려 안전도</span>
            {sim.auditStatus === 'SAFE' ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-600 text-white">
                안전 SAFE
              </span>
            ) : sim.auditStatus === 'WARNING' ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white">
                주의 WARN
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white">
                반려 위험
              </span>
            )}
          </div>
          <div className="text-base font-black text-slate-900 font-mono">
            Q1 {sim.quarterlyCounts.Q1}회 · Q2 {sim.quarterlyCounts.Q2}회 · Q3 {sim.quarterlyCounts.Q3}회 · Q4 {sim.quarterlyCounts.Q4}회
          </div>
          <p className="text-[11px] font-semibold text-slate-700 leading-snug">
            {sim.auditMessage}
          </p>
        </div>

        {/* KPI 4: Legal Work Hours Safety Margin */}
        <div
          className={`p-4 rounded-2xl border shadow-sm space-y-1.5 ${
            constraintAudit.isValid
              ? 'bg-white border-slate-200'
              : 'bg-rose-50 border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-500">4대 법정 근로시간 안전 마진</span>
            {constraintAudit.isValid ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 flex items-center gap-0.5">
                <ShieldCheck className="w-3 h-3" /> 위반 0건
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white flex items-center gap-0.5">
                <ShieldAlert className="w-3 h-3" /> 위반 {totalViolations}건
              </span>
            )}
          </div>
          <div className="text-lg sm:text-xl font-black text-indigo-700 font-mono">
            90일 최대 주 {constraintAudit.maxAvgWeeklyHoursIn90d}h / 52h
          </div>
          <div className="text-[11px] font-semibold text-slate-600">
            48h 최대 {constraintAudit.maxShiftsIn48h}/3직 · 7일 최대 {constraintAudit.maxHoursIn7d}h/64h
          </div>
        </div>
      </div>

      {/* Pre-Conversion Night Leave Warning Alert */}
      {constraintAudit.preConversionNightLeaveWarnings.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs space-y-1">
          <div className="font-extrabold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>[평균임금 방어 경고] 전환 직전 분기({state.targetQuarter}) 내 야간(N) 연차가 포함되어 있습니다!</span>
          </div>
          <ul className="list-disc list-inside text-[11px] font-semibold">
            {constraintAudit.preConversionNightLeaveWarnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 3. Interactive Simulation Controls Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Quarter Selector & Eval Grade */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold overflow-x-auto no-scrollbar max-w-full">
              {(
                [
                  { q: 'Q1', label: '3월말' },
                  { q: 'Q2', label: '6월말(추천)' },
                  { q: 'Q3', label: '9월말' },
                  { q: 'Q4', label: '12월말' },
                ] as Array<{ q: QuarterKey; label: string }>
              ).map((item) => (
                <button
                  key={item.q}
                  type="button"
                  onClick={() => setState((prev) => ({ ...prev, targetQuarter: item.q }))}
                  className={`px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition-all ${
                    state.targetQuarter === item.q
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, evalGrade: 'B_DROP' }))}
                className={`px-2.5 py-1.5 rounded-lg transition-all ${
                  state.evalGrade === 'B_DROP'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                경평 B하락(보수)
              </button>
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, evalGrade: 'A_KEEP' }))}
                className={`px-2.5 py-1.5 rounded-lg transition-all ${
                  state.evalGrade === 'A_KEEP'
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                경평 A유지
              </button>
            </div>
          </div>

          {/* 1-Click Auto-Planner CTA */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoGeneratePlan}
              className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-extrabold flex items-center justify-center space-x-1.5 shadow-md transition-all"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>2027년 최적 대근·연차 자동 배치</span>
            </button>

            {state.actions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('시뮬레이션 계획 대근·연차를 모두 비우시겠습니까?')) {
                    setState((prev) => ({ ...prev, actions: [] }));
                  }
                }}
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-bold flex items-center space-x-1"
                title="계획 초기화"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>초기화</span>
              </button>
            )}
          </div>
        </div>

        {/* Sliders Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between font-bold">
              <span className="text-slate-600 flex items-center gap-1">
                <Sliders className="w-3.5 h-3.5 text-emerald-600" /> 월 목표 대근 횟수
              </span>
              <span className="font-mono text-emerald-700 font-black">
                {state.targetMonthlyRelief.toFixed(1)}회/월 (연 {Math.round(state.targetMonthlyRelief * 12)}회)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={3}
              step={0.5}
              value={state.targetMonthlyRelief}
              onChange={(e) =>
                setState((prev) => ({ ...prev, targetMonthlyRelief: Number(e.target.value) }))
              }
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-bold">
              <span className="text-slate-600 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5 text-brand-600" /> DC 연평균 기대수익률
              </span>
              <span className="font-mono text-brand-700 font-black">
                연 {(state.expectedReturnRate * 100).toFixed(1)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={Math.round(state.expectedReturnRate * 1000) / 10}
              onChange={(e) =>
                setState((prev) => ({ ...prev, expectedReturnRate: Number(e.target.value) / 100 }))
              }
              className="w-full accent-brand-600 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between font-bold">
              <span className="text-slate-600">대근 간 최소 휴식 간격</span>
              <span className="font-mono text-slate-800 font-black">
                최소 {state.minReliefGapDays}일
              </span>
            </div>
            <input
              type="range"
              min={3}
              max={10}
              step={1}
              value={state.minReliefGapDays}
              onChange={(e) =>
                setState((prev) => ({ ...prev, minReliefGapDays: Number(e.target.value) }))
              }
              className="w-full accent-indigo-600 cursor-pointer"
            />
          </div>
        </div>

        {/* Sub-Tabs + Export Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
          <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveSubTab('planner')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
                activeSubTab === 'planner'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>12개월 전략 캘린더 ({totalPlannedReliefs}대/{totalPlannedLeaves}연)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('compare')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
                activeSubTab === 'compare'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>분기별 비교 · 15년 손익분기</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('checklist')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center space-x-1.5 whitespace-nowrap shrink-0 ${
                activeSubTab === 'checklist'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>전환 실무 체크리스트</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => exportDcStrategyToExcel(state, activeMemberLabel)}
              className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center justify-center space-x-1"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>전략 엑셀(.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => exportDcPlanToICS(state.actions, activeMemberLabel)}
              disabled={state.actions.length === 0}
              className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-200 text-xs font-bold flex items-center justify-center space-x-1 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>캘린더(.ics)</span>
            </button>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SUB-TAB 1: 12-MONTH STRATEGY CALENDAR & RELIEF/LEAVE PLANNER
      ===================================================================== */}
      {activeSubTab === 'planner' && (
        <div className="space-y-4">
          {/* Month Selector Pills + Strategy Tag */}
          <div className="bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => {
                const mPrefix = `2027-${String(m).padStart(2, '0')}`;
                const relCnt = state.actions.filter(
                  (a) => a.date.startsWith(mPrefix) && a.actionType === 'PLANNED_RELIEF'
                ).length;
                const q = getQuarter(`${mPrefix}-01`);
                const isTargetQMonth = q === state.targetQuarter;

                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMonth(m)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 flex items-center space-x-1 border transition-all ${
                      selectedMonth === m
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : isTargetQMonth
                        ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{m}월</span>
                    {relCnt > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                          selectedMonth === m ? 'bg-emerald-800 text-emerald-100' : 'bg-white text-emerald-700'
                        }`}
                      >
                        {relCnt}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Active Month Leverage Strategy Tag */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-extrabold text-slate-900">
                  2027년 {selectedMonth}월 ({activeMemberLabel})
                </span>
                {isBeforeOrInQuarter(`2027-${String(selectedMonth).padStart(2, '0')}-01`, state.targetQuarter) ? (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                    ⚡ 전환 전 구간 · OT 수당 100% 정산 권장 (레버리지 {sim.leverageRatio}배)
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-sky-100 text-sky-900 border border-sky-200">
                    🌊 전환 후 구간 · 탄력 운영 (OT 수당 또는 맞대근 크레딧)
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500 font-semibold">
                날짜 셀 탭 → 대근(A/D/N) · 연차 · 완료 체크 편집
              </span>
            </div>

            {/* 7-Column Calendar Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-black py-1 border-b border-slate-200">
              <div className="text-rose-600">일</div>
              <div className="text-slate-700">월</div>
              <div className="text-slate-700">화</div>
              <div className="text-slate-700">수</div>
              <div className="text-slate-700">목</div>
              <div className="text-slate-700">금</div>
              <div className="text-blue-600">토</div>
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-2">
              {calendarCells.map((day, idx) => {
                if (!day) {
                  return <div key={`empty-${idx}`} className="min-h-[68px] sm:min-h-[88px] rounded-xl bg-slate-50/40" />;
                }

                const dayNum = parseInt(day.dateStr.slice(8), 10);
                const sh = day.shifts.find((s) => s.slotNo === state.slotNo);
                const code = sh?.shiftCode || 'X';
                const isFloat = code === '3D' || code === '4D';
                const act = actionByDate[day.dateStr];
                const isRelief = act?.actionType === 'PLANNED_RELIEF';
                const isLeave = act?.actionType === 'PLANNED_LEAVE';
                const reliefPay =
                  isRelief && act.reliefShift
                    ? calcReliefPay(act.reliefShift, state.profile.hourlyOrdinaryWage)
                    : 0;

                return (
                  <button
                    key={day.dateStr}
                    type="button"
                    onClick={() => setEditingDateStr(day.dateStr)}
                    className={`min-h-[68px] sm:min-h-[90px] p-1 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-all ${
                      isRelief
                        ? 'border-amber-400 bg-amber-50/60 ring-2 ring-amber-300/60 shadow-xs'
                        : isLeave
                        ? 'border-emerald-400 bg-emerald-50/70 ring-1 ring-emerald-300'
                        : isFloat
                        ? 'border-sky-200 bg-sky-50/40 hover:border-sky-400'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-[11px] sm:text-xs font-extrabold leading-none ${
                          day.isHoliday || day.dayOfWeek === 0
                            ? 'text-rose-600'
                            : day.dayOfWeek === 6
                            ? 'text-blue-600'
                            : 'text-slate-700'
                        }`}
                      >
                        {dayNum}
                      </span>
                      <span
                        className={`px-1 py-0.5 rounded text-[9.5px] sm:text-[10px] font-black border leading-none ${getExcelBadgeStyle(
                          code
                        )}`}
                      >
                        {code}
                      </span>
                    </div>

                    <div className="w-full space-y-0.5 mt-1">
                      {isRelief && act.reliefShift && (
                        <div
                          className={`px-1 py-0.5 rounded text-[9px] sm:text-[10px] font-black text-center truncate ${
                            act.isCompleted
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500 text-white'
                          }`}
                        >
                          {act.isCompleted ? '✓' : '+'}
                          {act.reliefShift}대{' '}
                          <span className={`hidden sm:inline ${moneyClass}`}>
                            {formatCompactMan(reliefPay)}
                          </span>
                        </div>
                      )}
                      {isLeave && (
                        <div className="px-1 py-0.5 rounded text-[9px] sm:text-[10px] font-black text-center bg-teal-600 text-white truncate">
                          연차
                        </div>
                      )}
                      {!act && isFloat && (
                        <div className="hidden sm:block text-[9px] font-bold text-sky-700 text-center truncate">
                          통상Day
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Monthly Planned Actions Checklist */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-800">
                2027년 {selectedMonth}월 계획 대근·연차 실행 체크 (완료 체크 시 실시간 실적 반영)
              </h3>
              <span className="text-[11px] font-bold text-slate-500">
                Q1 완료 {sim.quarterlyCompletedCounts.Q1}/{sim.quarterlyCounts.Q1} · Q2 완료{' '}
                {sim.quarterlyCompletedCounts.Q2}/{sim.quarterlyCounts.Q2}
              </span>
            </div>

            {state.actions.filter((a) => a.date.startsWith(`2027-${String(selectedMonth).padStart(2, '0')}`))
              .length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed">
                {selectedMonth}월에 배치된 계획이 없습니다. 상단의 <strong>[2027년 최적 대근·연차 자동 배치]</strong>를 누르거나 달력 날짜를 탭해 추가하세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {state.actions
                  .filter((a) => a.date.startsWith(`2027-${String(selectedMonth).padStart(2, '0')}`))
                  .map((act) => {
                    const isRelief = act.actionType === 'PLANNED_RELIEF';
                    const pay =
                      isRelief && act.reliefShift
                        ? calcReliefPay(act.reliefShift, state.profile.hourlyOrdinaryWage)
                        : 0;
                    return (
                      <div
                        key={act.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                          act.isCompleted
                            ? 'bg-emerald-50/70 border-emerald-300'
                            : 'bg-slate-50/70 border-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleActionCompleted(act.date)}
                          className="flex items-start space-x-2.5 text-left flex-1 min-w-0"
                        >
                          {act.isCompleted ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-extrabold text-slate-900">{act.date}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                                  isRelief
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-teal-100 text-teal-900'
                                }`}
                              >
                                {isRelief ? `${act.reliefShift} 대근` : '전략 연차'}
                              </span>
                              {isRelief && (
                                <span className={`font-mono font-bold text-emerald-700 ${moneyClass}`}>
                                  +{pay.toLocaleString()}원
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {act.reasonTag || act.memo}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingDateStr(act.date)}
                          className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-100 shrink-0"
                        >
                          변경
                        </button>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: QUARTERLY COMPARISON & 15-YEAR BREAK-EVEN
      ===================================================================== */}
      {activeSubTab === 'compare' && (
        <div className="space-y-4">
          {/* Quarterly Fair Comparison */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                2027년 분기별(3·6·9·12월 말) 전환 공정 비교 (동일 시점 2027.12.31 기준)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                전환 후 남은 분기의 회사 DC 부담금 + 분기 복리 운용수익을 합산하여 {state.evalGrade === 'B_DROP' ? '경평 B등급 하락(보수)' : '경평 A등급 유지'} 시나리오로 비교합니다.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="min-w-[680px] w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 text-left">전환 시점</th>
                    <th className="px-2 py-2.5 text-center">지급률 E</th>
                    <th className="px-3 py-2.5 text-right">예상 DB 전환금</th>
                    <th className="px-3 py-2.5 text-right">연 0% (원금)</th>
                    <th className="px-3 py-2.5 text-right bg-emerald-50 text-emerald-900">
                      연 {(state.expectedReturnRate * 100).toFixed(1)}% 잔액
                    </th>
                    <th className="px-3 py-2.5 text-right">연 8.0% 잔액</th>
                    <th className="px-3 py-2.5 text-right">1위 대비 차이</th>
                  </tr>
                </thead>
                <tbody className={`divide-y divide-slate-100 bg-white ${moneyClass}`}>
                  {quarterComparisons.map((row) => {
                    const isSelectedQ = row.quarter === state.targetQuarter;
                    return (
                      <tr
                        key={row.quarter}
                        onClick={() => setState((prev) => ({ ...prev, targetQuarter: row.quarter }))}
                        className={`cursor-pointer transition-colors ${
                          isSelectedQ ? 'bg-emerald-50/70 font-extrabold' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-extrabold text-slate-900 whitespace-nowrap">
                          {row.label}
                          <span className="block text-[10px] font-mono text-slate-400">
                            {row.conversionDate}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-center font-mono font-bold text-slate-700">
                          {row.payoutRateE.toFixed(3)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                          {formatWonMan(row.dbLumpSum)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap">
                          {formatWonMan(row.balance0Pct)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-black text-emerald-800 bg-emerald-50/40 whitespace-nowrap">
                          {formatWonMan(row.balanceTargetRate)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-brand-700 font-bold whitespace-nowrap">
                          {formatWonMan(row.balance8Pct)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                          <span
                            className={
                              row.diffFromBestAtTargetRate === 0
                                ? 'text-emerald-700 font-black'
                                : 'text-rose-600'
                            }
                          >
                            {row.diffFromBestAtTargetRate === 0
                              ? '최고 (1위)'
                              : formatWonMan(row.diffFromBestAtTargetRate)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 15-Year Break-Even Analysis */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                장기(15년) DB 유지 vs DC 전환 손익분기 운용수익률 분석
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                향후 15년 연평균 임금상승률 <strong>5.5%</strong> 가정 시, DC 운용수익률이 임금상승률 이상(최소 연 6.5%+)일 때 장기 복리 우위가 발생합니다.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="min-w-[580px] w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-100 text-slate-700 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 text-left">DC 연평균 운용수익률</th>
                    <th className="px-3 py-2.5 text-right">15년 후 DC 예상액</th>
                    <th className="px-3 py-2.5 text-right">DB 유지 예상액</th>
                    <th className="px-3 py-2.5 text-right">DB 대비 차이</th>
                    <th className="px-3 py-2.5 text-left">전략적 판단</th>
                  </tr>
                </thead>
                <tbody className={`divide-y divide-slate-100 bg-white ${moneyClass}`}>
                  {longTermRows.map((r) => (
                    <tr key={r.returnRatePct} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-extrabold text-slate-900 whitespace-nowrap">
                        {r.label}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                        {formatWonMan(r.dcProjectedBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                        {formatWonMan(r.dbProjectedBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-black whitespace-nowrap">
                        <span
                          className={
                            r.diffAmount > 0
                              ? 'text-emerald-700'
                              : r.diffAmount < 0
                              ? 'text-rose-600'
                              : 'text-slate-600'
                          }
                        >
                          {r.diffAmount > 0 ? '+' : ''}
                          {formatWonMan(r.diffAmount)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-bold text-slate-700">{r.verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: PRE-CONVERSION CHECKLIST & TIMELINE
      ===================================================================== */}
      {activeSubTab === 'checklist' && (
        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              2027년 DB→DC 전환 실무 타임라인 및 필수 점검 체크리스트
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              분기별 창구(3·6·9·12월) 전환 신청 전 반드시 확인해야 할 6대 실무 수칙입니다.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
              <div className="font-black text-emerald-900">★ 최우선 추천: 2027년 6월 말 (6/30) 전환</div>
              <div className="text-emerald-800">
                • 신청: <strong>5월 말 ~ 6월 11일경</strong> | 최초불입금 확인: <strong>6/22~23</strong> | 납입: <strong>6/30</strong>
              </div>
              <p className="text-[11px] text-emerald-700 leading-relaxed">
                상반기(33.5%) DB 유지 차익 + 하반기(66.5%) DC 부담금 극대화 + 2026 경영평가 등급 하락 방어 동시 달성
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="font-black text-slate-900">조건부 대안: 2027년 3월 말 (3/31) 전환</div>
              <div className="text-slate-700">
                • 신청: <strong>2월 말 ~ 3월 11일경</strong> | 최초불입금 확인: <strong>3/22~23</strong> | 납입: <strong>3/31</strong>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                2026 임금인상분이 1월 급여부터 100% 반영 + 전환 직후 연 6%+ 적극 운용 시에만 검토
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {CHECKLIST_ITEMS.map((item) => {
              const checked = Boolean(state.checklistDone[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setState((prev) => ({
                      ...prev,
                      checklistDone: { ...prev.checklistDone, [item.id]: !checked },
                    }))
                  }
                  className={`w-full p-3.5 rounded-xl border text-left flex items-start space-x-3 transition-all ${
                    checked
                      ? 'bg-emerald-50/70 border-emerald-300'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div
                      className={`text-xs font-extrabold ${
                        checked ? 'text-emerald-900 line-through' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL / BOTTOM SHEET: EDIT SINGLE DAY ACTION (RELIEF / LEAVE)
      ===================================================================== */}
      {editingDateStr && editingDayInfo && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm"
          onClick={() => setEditingDateStr(null)}
          role="dialog"
          aria-modal="true"
          aria-label="DC 전략 일자별 계획 설정"
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm">
                  {editingDateStr} ({['일', '월', '화', '수', '목', '금', '토'][editingDayInfo.dayOfWeek]}) 계획 설정
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  본인 정규 근무:{' '}
                  <strong className="text-slate-800">
                    {editingDayInfo.shifts.find((s) => s.slotNo === state.slotNo)?.shiftCode || 'X'}
                  </strong>
                  {editingDayInfo.holidayName && ` · ${editingDayInfo.holidayName}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDateStr(null)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-700 block">대근 계획 배치 (OT 수당 자동 산출):</span>
              <div className="grid grid-cols-3 gap-2">
                {(['A', 'D', 'N'] as CoreShift[]).map((sh) => {
                  const pay = calcReliefPay(sh, state.profile.hourlyOrdinaryWage);
                  const currentAct = actionByDate[editingDateStr];
                  const isActive =
                    currentAct?.actionType === 'PLANNED_RELIEF' && currentAct.reliefShift === sh;
                  return (
                    <button
                      key={sh}
                      type="button"
                      onClick={() => {
                        upsertDayAction(editingDateStr, {
                          id: `rel-${editingDateStr}-${sh}`,
                          date: editingDateStr,
                          actionType: 'PLANNED_RELIEF',
                          reliefShift: sh,
                          compMode: currentAct?.compMode || 'OT_PAY',
                          isCompleted: currentAct?.isCompleted || false,
                          reasonTag:
                            sh === 'A'
                              ? '수동 선택 · A대근 (13h 최고단가)'
                              : sh === 'D'
                              ? '수동 선택 · D대근 (12h)'
                              : '수동 선택 · N대근 (15h)',
                        });
                        setEditingDateStr(null);
                      }}
                      className={`min-h-[54px] p-2 rounded-xl border text-center transition-all ${
                        isActive
                          ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                          : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-amber-50'
                      }`}
                    >
                      <div className="text-xs font-black">{sh} 대근</div>
                      <div className={`text-[10px] font-mono ${isActive ? 'text-amber-100' : 'text-slate-500'} ${moneyClass}`}>
                        {formatCompactMan(pay)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  upsertDayAction(editingDateStr, {
                    id: `leave-${editingDateStr}`,
                    date: editingDateStr,
                    actionType: 'PLANNED_LEAVE',
                    compMode: 'OT_PAY',
                    isCompleted: false,
                    reasonTag: '수동 배치 전략 연차',
                  });
                  setEditingDateStr(null);
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold"
              >
                전략 연차로 지정
              </button>
              <button
                type="button"
                onClick={() => {
                  upsertDayAction(editingDateStr, null);
                  setEditingDateStr(null);
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold"
              >
                이 날짜 계획 해제
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
