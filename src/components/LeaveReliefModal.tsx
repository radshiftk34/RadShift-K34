import React, { useState, useMemo, useEffect } from 'react';
import { DaySchedule, ShiftCode } from '../engine/types';
import { UserRole } from '../services/supabaseClient';
import {
  calculateReliefCandidates,
  calculateWorkersSafetyMetrics,
  CoreShift,
  mapShiftCodeToCore,
  ReliefCandidate,
  WorkRecord,
} from '../engine/reliefEngine';
import { getExcelBadgeStyle } from '../data/master2027Data';
import { AdminSeedImporter } from './AdminSeedImporter';
import { AuthSessionState } from '../services/authService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { resolveWorkerDisplayName, maskSensitiveLeaveSubType } from '../utils/privacy';
import {
  loadPersistedViewState,
  savePersistedViewState,
  isValidDateStr,
} from '../utils/viewStatePersistence';
import {
  Check,
  Sparkles,
  Users,
  AlertCircle,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  Activity,
  History,
  Filter,
  Trash2,
  AlertTriangle,
  Lock,
  LogIn,
} from 'lucide-react';

interface LeaveReliefModalProps {
  schedule: DaySchedule[];
  anonymize: boolean;
  currentRole: UserRole;
  authSession?: AuthSessionState;
  onOpenAuthModal?: () => void;
  onApplyRelief: (
    targetDate: string,
    requesterSlot: number,
    reliefSlot: number,
    reason: string,
    meta?: {
      leaveType: string;
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
    }
  ) => void;
  onApplyLeaveOnly?: (
    targetDate: string,
    requesterSlot: number,
    reason: string,
    meta?: {
      leaveType: string;
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
    }
  ) => void;
  onApplyReliefOnly?: (
    targetDate: string,
    requesterSlot: number | null,
    reliefSlot: number,
    reason: string,
    meta?: {
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
      linkLeaveRecordId?: string;
    }
  ) => void;
  overrides?: Record<string, ShiftCode>;
  onCancelOverride?: (overrideKey: string, recordId?: string) => void;
  onClearMonthRecords?: (yearMonth: string) => void;
  workRecords?: WorkRecord[];
  onWorkRecordsChange?: (records: WorkRecord[]) => void;
}

export const LeaveReliefModal: React.FC<LeaveReliefModalProps> = ({
  schedule,
  anonymize,
  currentRole,
  authSession,
  onOpenAuthModal,
  onApplyRelief,
  onApplyLeaveOnly,
  onApplyReliefOnly,
  overrides = {},
  onCancelOverride,
  onClearMonthRecords,
  workRecords = [],
  onWorkRecordsChange,
}) => {
  const todayDateStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const defaultTargetDate = useMemo(() => {
    if (schedule.some((s) => s.dateStr === todayDateStr)) return todayDateStr;
    return schedule[0]?.dateStr || '2026-01-01';
  }, [schedule, todayDateStr]);

  const persisted = useMemo(() => loadPersistedViewState(), []);

  const [subTab, setSubTab] = useState<'recommend' | 'history' | 'safety'>(() =>
    persisted.leaveSubTab === 'history' || persisted.leaveSubTab === 'safety'
      ? persisted.leaveSubTab
      : 'recommend'
  );
  const [targetDateStr, setTargetDateStr] = useState<string>(() => {
    if (
      isValidDateStr(persisted.leaveTargetDate) &&
      schedule.some((s) => s.dateStr === persisted.leaveTargetDate)
    ) {
      return persisted.leaveTargetDate;
    }
    return defaultTargetDate;
  });

  useEffect(() => {
    savePersistedViewState({
      leaveSubTab: subTab,
      leaveTargetDate: targetDateStr,
    });
  }, [subTab, targetDateStr]);

  // Monthly Calendar Navigation
  const [calendarMonth, setCalendarMonth] = useState<string>(() =>
    targetDateStr ? targetDateStr.slice(0, 7) : '2026-12'
  );

  useEffect(() => {
    if (targetDateStr) {
      const ym = targetDateStr.slice(0, 7);
      if (ym !== calendarMonth) {
        setCalendarMonth(ym);
      }
    }
  }, [targetDateStr]);

  const [calYear, calMonthNum] = useMemo(() => {
    const parts = calendarMonth.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 12];
  }, [calendarMonth]);

  const handlePrevMonth = () => {
    let newYear = calYear;
    let newMonth = calMonthNum - 1;
    if (newMonth < 1) {
      newYear -= 1;
      newMonth = 12;
    }
    setCalendarMonth(`${newYear}-${String(newMonth).padStart(2, '0')}`);
  };

  const handleNextMonth = () => {
    let newYear = calYear;
    let newMonth = calMonthNum + 1;
    if (newMonth > 12) {
      newYear += 1;
      newMonth = 1;
    }
    setCalendarMonth(`${newYear}-${String(newMonth).padStart(2, '0')}`);
  };

  const calendarDays = useMemo(() => {
    const firstDate = new Date(calYear, calMonthNum - 1, 1);
    const startDayOfWeek = firstDate.getDay();
    const lastDate = new Date(calYear, calMonthNum, 0);
    const totalDaysInMonth = lastDate.getDate();

    const days: Array<{
      dateStr: string;
      dayNum: number;
      dayOfWeek: number;
    } | null> = [];

    for (let i = 0; i < startDayOfWeek; i++) days.push(null);

    for (let d = 1; d <= totalDaysInMonth; d++) {
      const dateStr = `${calYear}-${String(calMonthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr,
        dayNum: d,
        dayOfWeek: (startDayOfWeek + d - 1) % 7,
      });
    }
    return days;
  }, [calYear, calMonthNum]);

  const [requesterSlot, setRequesterSlot] = useState<number>(3);
  const [explicitShiftOverride, setExplicitShiftOverride] = useState<CoreShift | null>(null);
  const [leaveType, setLeaveType] = useState<string>('연차휴가');
  const [compType, setCompType] = useState<'OT_PAY' | 'SWAP_CREDIT'>('OT_PAY');
  const [reason, setReason] = useState<string>('개인 사유 연차 신청');
  const [selectedReliefSlot, setSelectedReliefSlot] = useState<number | null>(null);
  const [sameUnitOnly, setSameUnitOnly] = useState<boolean>(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showDisqualified, setShowDisqualified] = useState<boolean>(false);

  // History Ledger Filters
  const [historyYearFilter, setHistoryYearFilter] = useState<'ALL' | '2026' | '2027'>('2026');
  const [historyMonthFilter, setHistoryMonthFilter] = useState<string>('ALL');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'ALL' | 'LEAVE' | 'RELIEF'>('ALL');
  const [historySlotFilter, setHistorySlotFilter] = useState<number | 'ALL'>('ALL');

  const slotNameLookup = useMemo(() => {
    const map: Record<number, string> = {};
    const refDay = schedule.find((d) => d.dateStr === targetDateStr) || schedule[0];
    if (refDay) {
      for (const s of refDay.shifts) {
        if (s.slotNo >= 1 && s.slotNo <= 9) {
          map[s.slotNo] = s.memberName;
        }
      }
    }
    return map;
  }, [schedule, targetDateStr]);

  const currentUserSlotNo = authSession?.profile?.slotNo;

  const getName = (slotNo: number, baseName: string) => {
    return resolveWorkerDisplayName(slotNo, baseName, anonymize, slotNameLookup);
  };

  const getSafeSubType = (slotNo: number, subType: string) => {
    return maskSensitiveLeaveSubType(subType, {
      isAdmin: currentRole === 'L3_ADMIN',
      isOwnRecord: Boolean(currentUserSlotNo && currentUserSlotNo === slotNo),
      forceMask: anonymize,
    });
  };

  // Combine workRecords + overrides per date for calendar indicators
  const recordsByDate = useMemo(() => {
    const map: Record<string, { leaves: string[]; reliefs: string[] }> = {};
    const recordedLeaveKeys = new Set<string>();
    const recordedReliefKeys = new Set<string>();
    const add = (dateStr: string, kind: 'leaves' | 'reliefs', label: string) => {
      if (!map[dateStr]) map[dateStr] = { leaves: [], reliefs: [] };
      if (!map[dateStr][kind].includes(label)) {
        map[dateStr][kind].push(label);
      }
    };

    for (const r of workRecords) {
      if (r.status === 'CANCELLED') continue;
      const name = getName(r.slot_no, r.worker_name);
      if (r.record_type === 'LEAVE') {
        recordedLeaveKeys.add(`${r.date}_${r.slot_no}`);
        const safeSub = getSafeSubType(r.slot_no, r.sub_type);
        add(r.date, 'leaves', `${name}(${safeSub.replace('휴가', '') || '휴가'})`);
      } else {
        recordedReliefKeys.add(`${r.date}_${r.slot_no}`);
        add(r.date, 'reliefs', `${name}(${r.relief_shift || '대'})`);
      }
    }

    Object.entries(overrides).forEach(([key, shiftCode]) => {
      const [dStr, sNo] = key.split('_');
      if (!dStr || !sNo) return;
      const slot = Number(sNo);
      const day = schedule.find((s) => s.dateStr === dStr);
      const member = day?.shifts.find((s) => s.slotNo === slot);
      // Ignore no-op overrides that match the worker's own regular scheduled shift
      if (member && shiftCode === member.shiftCode) return;
      const memName = member ? getName(slot, member.memberName) : `S${slot}`;
      if (shiftCode === '연차') {
        if (!recordedLeaveKeys.has(`${dStr}_${slot}`)) {
          add(dStr, 'leaves', memName);
        }
      } else if (shiftCode !== 'X') {
        if (!recordedReliefKeys.has(`${dStr}_${slot}`)) {
          add(dStr, 'reliefs', `${memName}(${shiftCode})`);
        }
      }
    });

    return map;
  }, [workRecords, overrides, schedule, anonymize]);

  const targetDay = useMemo(
    () => schedule.find((d) => d.dateStr === targetDateStr) || schedule[0],
    [schedule, targetDateStr]
  );

  const dayOfWeekStr = useMemo(() => {
    if (!targetDay) return '';
    return ['일', '월', '화', '수', '목', '금', '토'][targetDay.dayOfWeek] || '';
  }, [targetDay]);

  const requesterShift = useMemo(() => {
    if (!targetDay) return undefined;
    return targetDay.shifts.find((s) => s.slotNo === requesterSlot);
  }, [targetDay, requesterSlot]);

  const effectiveTargetShift: CoreShift = useMemo(() => {
    if (explicitShiftOverride) return explicitShiftOverride;
    return mapShiftCodeToCore(requesterShift?.shiftCode || '') || 'D';
  }, [explicitShiftOverride, requesterShift]);

  // Reset explicitShiftOverride when requester or date changes
  useEffect(() => {
    setExplicitShiftOverride(null);
  }, [targetDateStr, requesterSlot]);

  const handlePrevDay = () => {
    const idx = schedule.findIndex((s) => s.dateStr === targetDateStr);
    if (idx > 0) {
      setTargetDateStr(schedule[idx - 1].dateStr);
      setSelectedReliefSlot(null);
    }
  };

  const handleNextDay = () => {
    const idx = schedule.findIndex((s) => s.dateStr === targetDateStr);
    if (idx >= 0 && idx < schedule.length - 1) {
      setTargetDateStr(schedule[idx + 1].dateStr);
      setSelectedReliefSlot(null);
    }
  };

  const handleJumpToToday = () => {
    if (schedule.some((s) => s.dateStr === todayDateStr)) {
      setTargetDateStr(todayDateStr);
      setSelectedReliefSlot(null);
    }
  };

  // 2026 WTMS710-calibrated 8-hour continuous timeline relief engine
  const candidates: ReliefCandidate[] = useMemo(() => {
    return calculateReliefCandidates(
      schedule,
      targetDateStr,
      requesterSlot,
      {},
      {},
      overrides,
      workRecords,
      effectiveTargetShift
    );
  }, [schedule, targetDateStr, requesterSlot, overrides, workRecords, effectiveTargetShift]);

  const eligibleCandidates = useMemo(() => {
    const list = candidates.filter((c) => c.isEligible);
    return sameUnitOnly ? list.filter((c) => c.sameUnit) : list;
  }, [candidates, sameUnitOnly]);

  const disqualifiedCandidates = useMemo(
    () => candidates.filter((c) => !c.isEligible),
    [candidates]
  );

  // 9-member real-time safety dashboard metrics
  const safetyMetrics = useMemo(
    () => calculateWorkersSafetyMetrics(schedule, targetDateStr, workRecords, overrides),
    [schedule, targetDateStr, workRecords, overrides]
  );

  const highLoadWorkers = useMemo(
    () => safetyMetrics.filter((m) => m.is90dWarning),
    [safetyMetrics]
  );

  useEffect(() => {
    if (selectedReliefSlot) {
      const stillEligible = eligibleCandidates.some((c) => c.slotNo === selectedReliefSlot);
      if (!stillEligible) setSelectedReliefSlot(null);
    }
  }, [eligibleCandidates, selectedReliefSlot]);

  // Unmatched pending leaves (2027+ only; all 2026 historical records are treated as already assigned)
  const unmatchedPendingLeaves = useMemo(() => {
    const activeRecords = workRecords.filter((r) => r.status !== 'CANCELLED');
    const leaves = activeRecords.filter(
      (r) => r.record_type === 'LEAVE' && r.date >= '2027-01-01'
    );
    const reliefs = activeRecords.filter((r) => r.record_type === 'RELIEF');

    return leaves
      .filter((lv) => {
        const hasPairedRelief = reliefs.some(
          (rf) =>
            rf.date === lv.date &&
            ((lv.pair_id && rf.pair_id === lv.pair_id) ||
              (lv.matched_counterpart &&
                (rf.worker_name === lv.matched_counterpart ||
                  `Slot ${rf.slot_no}` === lv.matched_counterpart ||
                  `HP-0${rf.slot_no}` === lv.matched_counterpart)) ||
              (rf.matched_counterpart &&
                (lv.worker_name === rf.matched_counterpart ||
                  `Slot ${lv.slot_no}` === rf.matched_counterpart ||
                  `HP-0${lv.slot_no}` === rf.matched_counterpart)))
        );
        return !hasPairedRelief;
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.slot_no - b.slot_no);
  }, [workRecords]);

  // Check if currently selected (targetDateStr, requesterSlot) already has an unmatched pending leave
  const selectedPendingLeave = useMemo(
    () =>
      unmatchedPendingLeaves.find(
        (lv) => lv.date === targetDateStr && lv.slot_no === requesterSlot
      ),
    [unmatchedPendingLeaves, targetDateStr, requesterSlot]
  );

  const handleLeaveOnlyConfirm = () => {
    if (!onApplyLeaveOnly) return;
    onApplyLeaveOnly(targetDateStr, requesterSlot, `${leaveType}: ${reason}`, {
      leaveType,
      targetShift: effectiveTargetShift,
      compType,
    });
    setSuccessMessage(
      `휴가(${leaveType}) 선등록 완료! (${targetDateStr} · ${getName(
        requesterSlot,
        requesterShift?.memberName || ''
      )} [${effectiveTargetShift}]) — 아래 '대근 미배정 휴가' 목록에서 추후 대근자를 지정할 수 있습니다.`
    );
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  const handleReliefOnlyConfirm = () => {
    if (!selectedReliefSlot || !onApplyReliefOnly) return;
    const selectedCandidate = candidates.find((c) => c.slotNo === selectedReliefSlot);
    onApplyReliefOnly(
      targetDateStr,
      selectedPendingLeave ? selectedPendingLeave.slot_no : null,
      selectedReliefSlot,
      `${leaveType}: ${reason}`,
      {
        targetShift: effectiveTargetShift,
        compType,
        linkLeaveRecordId: selectedPendingLeave?.id,
      }
    );
    setSuccessMessage(
      selectedPendingLeave
        ? `기존 선등록 휴가(${getName(
            selectedPendingLeave.slot_no,
            selectedPendingLeave.worker_name
          )})에 대근자 ${getName(
            selectedReliefSlot,
            selectedCandidate?.memberName || ''
          )} [${effectiveTargetShift}] 매칭 확정!`
        : `대근 단독 지정 완료! (${targetDateStr} · ${getName(
            selectedReliefSlot,
            selectedCandidate?.memberName || ''
          )} [${effectiveTargetShift}])`
    );
    setSelectedReliefSlot(null);
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  const handleConfirm = () => {
    if (!selectedReliefSlot) return;
    if (selectedPendingLeave && onApplyReliefOnly) {
      handleReliefOnlyConfirm();
      return;
    }
    onApplyRelief(
      targetDateStr,
      requesterSlot,
      selectedReliefSlot,
      `${leaveType}: ${reason}`,
      {
        leaveType,
        targetShift: effectiveTargetShift,
        compType,
      }
    );
    const selectedCandidate = candidates.find((c) => c.slotNo === selectedReliefSlot);
    setSuccessMessage(
      `최적 대근자 매칭 확정! (${getName(requesterSlot, requesterShift?.memberName || '')} [${effectiveTargetShift}] ➔ ${getName(
        selectedReliefSlot,
        selectedCandidate?.memberName || ''
      )} · ${selectedCandidate?.score}점)`
    );
    setSelectedReliefSlot(null);
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  // Filtered History Records
  const filteredHistoryRecords = useMemo(() => {
    return workRecords
      .filter((r) => {
        if (historyYearFilter !== 'ALL' && !r.date.startsWith(historyYearFilter)) return false;
        if (historyMonthFilter !== 'ALL' && r.date.slice(5, 7) !== historyMonthFilter) return false;
        if (historyTypeFilter !== 'ALL' && r.record_type !== historyTypeFilter) return false;
        if (historySlotFilter !== 'ALL' && r.slot_no !== historySlotFilter) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || a.slot_no - b.slot_no);
  }, [workRecords, historyYearFilter, historyMonthFilter, historyTypeFilter, historySlotFilter]);

  const handleDeleteRecord = (rec: WorkRecord) => {
    if (!onWorkRecordsChange) return;
    if (!window.confirm(`${rec.date} ${rec.worker_name} (${rec.sub_type}) 기록을 삭제하시겠습니까?`)) return;
    onWorkRecordsChange(workRecords.filter((r) => r.id !== rec.id));
  };

  // Unified Active Month Changes (workRecords pairs + standalone overrides) for current calendar month
  const activeMonthRestoreItems = useMemo(() => {
    const currentMonthPrefix = calendarMonth;
    const items: Array<
      | {
          kind: 'PAIR';
          id: string;
          dateStr: string;
          leave: WorkRecord;
          relief?: WorkRecord;
          restoreKey: string;
          restoreRecordId: string;
        }
      | {
          kind: 'SINGLE_RECORD';
          id: string;
          dateStr: string;
          record: WorkRecord;
          restoreKey: string;
          restoreRecordId: string;
        }
      | {
          kind: 'OVERRIDE';
          id: string;
          dateStr: string;
          slotNo: number;
          memberName: string;
          shiftCode: ShiftCode;
          restoreKey: string;
        }
    > = [];

    const monthRecords = workRecords
      .filter((r) => r.status !== 'CANCELLED' && r.date.startsWith(`${currentMonthPrefix}-`))
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.slot_no - b.slot_no);

    const consumedRecordIds = new Set<string>();
    const coveredOverrideKeys = new Set<string>();

    // 1. Pair LEAVE + RELIEF workRecords on the same date
    for (const r of monthRecords) {
      if (consumedRecordIds.has(r.id)) continue;
      if (r.record_type === 'LEAVE') {
        const relief = monthRecords.find(
          (other) =>
            !consumedRecordIds.has(other.id) &&
            other.id !== r.id &&
            other.date === r.date &&
            other.record_type === 'RELIEF' &&
            ((r.pair_id && other.pair_id === r.pair_id) ||
              (r.matched_counterpart &&
                (other.worker_name === r.matched_counterpart ||
                  `Slot ${other.slot_no}` === r.matched_counterpart)) ||
              (other.matched_counterpart &&
                (r.worker_name === other.matched_counterpart ||
                  `Slot ${r.slot_no}` === other.matched_counterpart)))
        );
        consumedRecordIds.add(r.id);
        coveredOverrideKeys.add(`${r.date}_${r.slot_no}`);
        if (relief) {
          consumedRecordIds.add(relief.id);
          coveredOverrideKeys.add(`${relief.date}_${relief.slot_no}`);
          items.push({
            kind: 'PAIR',
            id: `pair-${r.id}-${relief.id}`,
            dateStr: r.date,
            leave: r,
            relief,
            restoreKey: `${r.date}_${r.slot_no}`,
            restoreRecordId: r.id,
          });
        } else {
          items.push({
            kind: 'SINGLE_RECORD',
            id: `rec-${r.id}`,
            dateStr: r.date,
            record: r,
            restoreKey: `${r.date}_${r.slot_no}`,
            restoreRecordId: r.id,
          });
        }
      }
    }

    // 2. Remaining unpaired RELIEF workRecords
    for (const r of monthRecords) {
      if (consumedRecordIds.has(r.id)) continue;
      consumedRecordIds.add(r.id);
      coveredOverrideKeys.add(`${r.date}_${r.slot_no}`);
      items.push({
        kind: 'SINGLE_RECORD',
        id: `rec-${r.id}`,
        dateStr: r.date,
        record: r,
        restoreKey: `${r.date}_${r.slot_no}`,
        restoreRecordId: r.id,
      });
    }

    // 3. Remaining standalone overrides not covered by workRecords
    Object.entries(overrides).forEach(([key, shiftCode]) => {
      const [dStr, sNo] = key.split('_');
      if (!dStr || !dStr.startsWith(`${currentMonthPrefix}-`)) return;
      if (coveredOverrideKeys.has(key)) return;
      const slot = Number(sNo);
      const day = schedule.find((s) => s.dateStr === dStr);
      const member = day?.shifts.find((s) => s.slotNo === slot);
      items.push({
        kind: 'OVERRIDE',
        id: `ovr-${key}`,
        dateStr: dStr,
        slotNo: slot,
        memberName: member?.memberName || `Slot ${slot}`,
        shiftCode,
        restoreKey: key,
      });
    });

    return items.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  }, [workRecords, overrides, calendarMonth, schedule]);

  const renderTierBadge = (tier?: ReliefCandidate['tier']) => {
    if (tier === 'SAFE_52H') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300">
          52h 안전
        </span>
      );
    }
    if (tier === 'FLEX_56H') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-sky-100 text-sky-900 border border-sky-300">
          56h 탄력
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-950 border border-amber-400">
        64h 주의
      </span>
    );
  };

  const selectedDateRecordSummary = recordsByDate[targetDateStr];

  return (
    <div className="max-w-6xl mx-auto space-y-3.5 sm:space-y-5">
      {/* 1. Header Banner & Sub-Tab Switcher (Galaxy S25 360px-safe) */}
      <div className="bg-white p-3.5 sm:p-5 rounded-2xl shadow-sm border border-slate-200 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-start sm:items-center space-x-3">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-tr from-brand-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-brand-500/20 shrink-0">
              <Users className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-[15px] sm:text-lg font-extrabold text-slate-950">
                  휴가·대근 통합 관리
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-100 text-indigo-900 border border-indigo-200 shrink-0">
                  100점 추천 엔진
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                4대 법정·안전 제약(N→D 금지 · 48h 3직 · 7일 64h · 90일 주52h) 실시간 검증
              </p>
            </div>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-1.5 text-xs font-bold">
            <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
              동일호기 30 + 패턴 30 + 주간여유 20 + 48h 10 + 품앗이 10
            </span>
          </div>
        </div>

        {/* Sub-Tabs — 3 equal visible tabs on Galaxy S25 (no hidden scroll), spacious pills on sm+ */}
        <div
          className="grid grid-cols-3 sm:flex items-center gap-1.5 pt-2.5 border-t border-slate-200"
          role="tablist"
          aria-label="휴가 및 대근 관리 세부 메뉴"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'recommend'}
            onClick={() => setSubTab('recommend')}
            className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-extrabold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 transition-all ${
              subTab === 'recommend'
                ? 'bg-brand-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="sm:hidden leading-tight">대근 추천</span>
            <span className="hidden sm:inline whitespace-nowrap">최적 대근 추천·신청</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'history'}
            onClick={() => setSubTab('history')}
            className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-extrabold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 transition-all ${
              subTab === 'history'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <div className="flex items-center gap-1">
              <History className="w-4 h-4 shrink-0" />
              <span className="sm:hidden leading-tight">이력</span>
              <span
                className={`sm:hidden px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums-strict ${
                  subTab === 'history' ? 'bg-indigo-800 text-white' : 'bg-white text-indigo-800'
                }`}
              >
                {workRecords.length}
              </span>
            </div>
            <span className="hidden sm:inline whitespace-nowrap">2026~2027 이력 원장 & JSON 임포트</span>
            <span
              className={`hidden sm:inline px-2 py-0.5 rounded-full text-[11px] font-black tabular-nums-strict ${
                subTab === 'history' ? 'bg-indigo-800 text-indigo-100' : 'bg-white text-indigo-800 border border-indigo-200'
              }`}
            >
              {workRecords.length}건
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'safety'}
            onClick={() => setSubTab('safety')}
            className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-extrabold flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 transition-all ${
              subTab === 'safety'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <div className="flex items-center gap-1">
              <Activity className="w-4 h-4 shrink-0" />
              <span className="sm:hidden leading-tight">안전 현황</span>
              {highLoadWorkers.length > 0 && (
                <span className="sm:hidden px-1 py-0.5 rounded-full text-[10px] bg-amber-400 text-slate-950 font-black">
                  {highLoadWorkers.length}
                </span>
              )}
            </div>
            <span className="hidden sm:inline whitespace-nowrap">9인 근로시간 안전 대시보드</span>
            {highLoadWorkers.length > 0 && (
              <span className="hidden sm:inline px-2 py-0.5 rounded-full text-[11px] bg-amber-400 text-slate-950 font-black">
                주의 {highLoadWorkers.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Success Notification */}
      {successMessage && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center space-x-2 shadow-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 1: OPTIMAL RELIEF RECOMMENDATION & APPLICATION
      ===================================================================== */}
      {subTab === 'recommend' && (
        <>
          {/* Step 1: Target Date & Requester */}
          <div className="bg-white p-3.5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
              <div className="flex items-center space-x-2">
                <span className="w-6 h-6 rounded-full bg-brand-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <h2 className="font-extrabold text-slate-950 text-sm sm:text-base">
                  휴가 대상일 및 결원자 선택
                </h2>
              </div>

              {/* Quick Date Navigator (Galaxy S25 360px-safe) */}
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handlePrevDay}
                  className="min-w-[42px] min-h-[42px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0"
                  aria-label="이전 날짜"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={targetDateStr}
                  onChange={(e) => {
                    setTargetDateStr(e.target.value);
                    setSelectedReliefSlot(null);
                  }}
                  className="flex-1 min-w-0 sm:flex-initial px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-slate-900 bg-white text-sm sm:text-xs min-h-[42px] sm:min-h-[36px] tabular-nums-strict"
                />
                <button
                  type="button"
                  onClick={handleNextDay}
                  className="min-w-[42px] min-h-[42px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center shrink-0"
                  aria-label="다음 날짜"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleJumpToToday}
                  className="min-h-[42px] sm:min-h-[36px] px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-extrabold text-xs shrink-0"
                >
                  오늘
                </button>
              </div>
            </div>

            {/* Monthly Calendar (Galaxy S25 360px optimized) */}
            <div className="bg-slate-50/80 p-2.5 sm:p-4 rounded-2xl border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="min-w-[40px] min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-extrabold text-slate-700 hover:bg-slate-100 bg-white flex items-center justify-center space-x-1"
                  aria-label="이전 달"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">이전달</span>
                </button>
                <div className="text-base sm:text-lg font-extrabold text-slate-950 tracking-tight tabular-nums-strict">
                  {calYear}년 {calMonthNum}월 휴가·대근
                </div>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="min-w-[40px] min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-extrabold text-slate-700 hover:bg-slate-100 bg-white flex items-center justify-center space-x-1"
                  aria-label="다음 달"
                >
                  <span className="hidden sm:inline">다음달</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-extrabold py-1 border-b border-slate-200">
                <div className="text-rose-600">일</div>
                <div className="text-slate-700">월</div>
                <div className="text-slate-700">화</div>
                <div className="text-slate-700">수</div>
                <div className="text-slate-700">목</div>
                <div className="text-slate-700">금</div>
                <div className="text-blue-600">토</div>
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {calendarDays.map((cell, idx) => {
                  if (!cell) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="rounded-xl min-h-[58px] sm:min-h-[78px] bg-slate-100/50"
                      />
                    );
                  }
                  const isSelected = cell.dateStr === targetDateStr;
                  const isToday = cell.dateStr === todayDateStr;
                  const info = recordsByDate[cell.dateStr];
                  const leaves = info?.leaves || [];
                  const reliefs = info?.reliefs || [];
                  const hasEvents = leaves.length > 0 || reliefs.length > 0;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => {
                        setTargetDateStr(cell.dateStr);
                        setSelectedReliefSlot(null);
                      }}
                      className={`px-0.5 py-1.5 sm:p-2 rounded-xl border text-left transition-all min-h-[58px] sm:min-h-[78px] flex flex-col justify-between min-w-0 ${
                        isSelected
                          ? 'border-brand-600 bg-brand-50/90 shadow-md ring-2 ring-brand-500/80 z-10'
                          : hasEvents
                          ? 'border-amber-300 bg-white hover:border-brand-400'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full px-0.5">
                        <span
                          className={`text-xs leading-none tabular-nums-strict ${
                            isToday
                              ? 'px-1.5 py-0.5 rounded bg-brand-600 text-white font-black'
                              : cell.dayOfWeek === 0
                              ? 'text-rose-600 font-extrabold'
                              : cell.dayOfWeek === 6
                              ? 'text-blue-600 font-extrabold'
                              : 'text-slate-800 font-bold'
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                      </div>

                      <div className="space-y-0.5 mt-1 w-full">
                        {leaves.length > 0 && (
                          <>
                            <div className="sm:hidden text-[10px] font-extrabold text-white bg-rose-600 px-0.5 py-0.5 rounded text-center leading-none truncate">
                              휴{leaves.length}
                            </div>
                            <div
                              className="hidden sm:block text-[11px] font-extrabold text-rose-800 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-300 truncate"
                              title={`휴가: ${leaves.join(', ')}`}
                            >
                              휴: {leaves.join(', ')}
                            </div>
                          </>
                        )}
                        {reliefs.length > 0 && (
                          <>
                            <div className="sm:hidden text-[10px] font-extrabold text-white bg-indigo-600 px-0.5 py-0.5 rounded text-center leading-none truncate">
                              대{reliefs.length}
                            </div>
                            <div
                              className="hidden sm:block text-[11px] font-extrabold text-indigo-800 bg-indigo-100 px-1.5 py-0.5 rounded border border-indigo-300 truncate"
                              title={`대근: ${reliefs.join(', ')}`}
                            >
                              대: {reliefs.join(', ')}
                            </div>
                          </>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Date Event Detail Strip (Super helpful on Galaxy S25 where tiles show 휴1/대1) */}
              {selectedDateRecordSummary &&
                (selectedDateRecordSummary.leaves.length > 0 ||
                  selectedDateRecordSummary.reliefs.length > 0) && (
                  <div className="p-2.5 sm:p-3 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-extrabold text-slate-900 tabular-nums-strict">
                      {targetDateStr} ({dayOfWeekStr}) 기록:
                    </span>
                    {selectedDateRecordSummary.leaves.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 border border-rose-300 font-extrabold">
                        휴가 · {selectedDateRecordSummary.leaves.join(', ')}
                      </span>
                    )}
                    {selectedDateRecordSummary.reliefs.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300 font-extrabold">
                        대근 · {selectedDateRecordSummary.reliefs.join(', ')}
                      </span>
                    )}
                  </div>
                )}
            </div>

            {/* 9-Slot Requester Selector */}
            <div className="pt-2 border-t border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs sm:text-[13px] font-extrabold text-slate-900">
                  결원(휴가 신청) 인원 선택 —{' '}
                  <strong className="text-brand-700 tabular-nums-strict">
                    {targetDateStr} ({dayOfWeekStr})
                  </strong>
                </span>
                <div className="grid grid-cols-3 sm:flex items-center gap-1.5 text-xs">
                  {(['D', 'A', 'N'] as CoreShift[]).map((sh) => (
                    <button
                      key={sh}
                      type="button"
                      onClick={() => setExplicitShiftOverride(sh)}
                      className={`min-h-[38px] sm:min-h-[32px] px-2.5 py-1.5 rounded-xl sm:rounded-lg font-extrabold border transition-all ${
                        effectiveTargetShift === sh
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {sh === 'D' ? 'D 주간' : sh === 'A' ? 'A 오후' : 'N 야간'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-1.5 sm:gap-2">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => {
                  const shift = targetDay?.shifts.find((item) => item.slotNo === s);
                  const name = shift ? getName(s, shift.memberName) : `Slot ${s}`;
                  const code = shift?.shiftCode || 'X';
                  const isSelected = requesterSlot === s;
                  const is3U = shift?.unit === '3U' || (shift?.unit !== '4U' && s <= 4);
                  const badgeStyle = getExcelBadgeStyle(code);
                  const isWorking = code !== 'X' && code !== '연차';

                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setRequesterSlot(s);
                        setSelectedReliefSlot(null);
                      }}
                      className={`p-2 sm:p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[90px] ${
                        isSelected
                          ? 'border-brand-600 bg-brand-50/90 shadow-md ring-2 ring-brand-500'
                          : isWorking
                          ? 'border-slate-300 bg-white hover:border-brand-400'
                          : 'border-slate-200 bg-slate-50/80 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <span className="text-[11px] font-bold text-slate-500 tabular-nums-strict">
                          S{s}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-extrabold border ${
                            is3U
                              ? 'bg-blue-100 text-blue-900 border-blue-300'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          }`}
                        >
                          <span className="sm:hidden">{is3U ? '3U' : '4U'}</span>
                          <span className="hidden sm:inline">{is3U ? '3호기' : '4호기'}</span>
                        </span>
                      </div>
                      <div className="my-1.5 text-center">
                        <div className="font-extrabold text-[13px] text-slate-950 truncate">
                          {name}
                        </div>
                        <div className="mt-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-xs font-extrabold border ${badgeStyle}`}
                          >
                            {code}
                          </span>
                        </div>
                      </div>
                      <div className="text-center text-[11px] font-bold">
                        {isSelected ? (
                          <span className="text-brand-700 font-extrabold">✓ 선택됨</span>
                        ) : isWorking ? (
                          <span className="text-slate-600">근무</span>
                        ) : (
                          <span className="text-slate-400">휴무</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Leave Type, Comp Mode & Reason */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-3 border-t border-slate-200 text-xs">
              <div>
                <label className="font-extrabold text-slate-800 block mb-2">휴가 유형</label>
                <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5">
                  {['연차휴가', '공가', '질병휴가', '돌봄휴가', '교육', '출장', '장기재직휴가'].map((type) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setLeaveType(type)}
                      className={`min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl sm:rounded-lg text-xs font-extrabold transition-all border ${
                        leaveType === type
                          ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {type.replace('휴가', '')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="font-extrabold text-slate-800 block mb-2">대근 보상 방식</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCompType('OT_PAY')}
                    className={`min-h-[40px] sm:min-h-[34px] py-2 px-2.5 rounded-xl sm:rounded-lg text-xs font-extrabold border transition-all ${
                      compType === 'OT_PAY'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-300'
                    }`}
                  >
                    시간외수당 (OT)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompType('SWAP_CREDIT')}
                    className={`min-h-[40px] sm:min-h-[34px] py-2 px-2.5 rounded-xl sm:rounded-lg text-xs font-extrabold border transition-all ${
                      compType === 'SWAP_CREDIT'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-300'
                    }`}
                  >
                    맞대근 크레딧
                  </button>
                </div>
              </div>

              <div>
                <label className="font-extrabold text-slate-800 block mb-2">신청 사유</label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="예: 개인 연차, 직무 교육, 출장 등"
                  className="w-full min-h-[42px] sm:min-h-[34px] border border-slate-300 rounded-xl sm:rounded-lg px-3 py-2 text-sm sm:text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
                />
              </div>
            </div>

            {/* Step 1 Standalone Leave Registration Bar */}
            {onApplyLeaveOnly && (
              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs text-slate-600 font-semibold">
                  {selectedPendingLeave ? (
                    <span className="inline-flex items-center gap-1.5 text-rose-800 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg font-extrabold">
                      <CheckCircle2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>
                        {targetDateStr} · {getName(requesterSlot, requesterShift?.memberName || '')} (
                        {getSafeSubType(requesterSlot, selectedPendingLeave.sub_type)}) 휴가 선등록됨 — 아래 2단계에서 대근자를 지정해 주세요.
                      </span>
                    </span>
                  ) : (
                    <span>
                      대근자가 아직 정해지지 않았다면 <strong>휴가만 먼저 등록</strong>한 뒤, 추후 대근자를 지정할 수 있습니다.
                    </span>
                  )}
                </div>
                {!selectedPendingLeave && (
                  <button
                    type="button"
                    onClick={handleLeaveOnlyConfirm}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm flex items-center justify-center space-x-1.5 shrink-0 transition-all"
                  >
                    <Check className="w-4 h-4" />
                    <span>휴가만 먼저 등록 (대근 추후 지정)</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Pending Unmatched Leaves Queue (Multi-User Leave First -> Assign Relief Later) */}
          {unmatchedPendingLeaves.length > 0 && (
            <div className="bg-amber-50/70 p-3.5 sm:p-5 rounded-2xl border border-amber-300 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-extrabold text-amber-950">
                    대근 미배정 휴가 대기 목록 ({unmatchedPendingLeaves.length}건)
                  </h3>
                </div>
                <span className="text-[11px] font-bold text-amber-800">
                  카드를 선택하면 아래 2단계에서 해당 결원의 대근자를 바로 지정할 수 있습니다
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {unmatchedPendingLeaves.map((lv) => {
                  const isActiveTarget =
                    lv.date === targetDateStr && lv.slot_no === requesterSlot;
                  const safeSub = getSafeSubType(lv.slot_no, lv.sub_type);
                  const coreShift = mapShiftCodeToCore(lv.own_scheduled_shift) || 'D';
                  return (
                    <div
                      key={lv.id}
                      className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-2 text-xs ${
                        isActiveTarget
                          ? 'bg-white border-brand-600 ring-2 ring-brand-500/40 shadow-sm'
                          : 'bg-white border-amber-200 hover:border-amber-400'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-mono text-[11px] font-bold text-slate-500 tabular-nums-strict">
                          {lv.date} {lv.weekday ? `(${lv.weekday})` : ''}
                        </div>
                        <div className="font-extrabold text-slate-950 truncate">
                          S{lv.slot_no} {getName(lv.slot_no, lv.worker_name)}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300 text-[10.5px] font-extrabold">
                            {safeSub}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 text-[10.5px] font-bold">
                            결원 {coreShift}직
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setTargetDateStr(lv.date);
                            setRequesterSlot(lv.slot_no);
                            setExplicitShiftOverride(coreShift);
                            setLeaveType(lv.sub_type);
                            setSelectedReliefSlot(null);
                          }}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all ${
                            isActiveTarget
                              ? 'bg-brand-600 text-white'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                          }`}
                        >
                          {isActiveTarget ? '✓ 선택됨' : '대근 지정'}
                        </button>
                        {onCancelOverride && (
                          <button
                            type="button"
                            onClick={() => onCancelOverride(`${lv.date}_${lv.slot_no}`, lv.id)}
                            className="min-h-[28px] px-2 py-0.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:bg-rose-50 text-[10.5px] font-bold"
                          >
                            휴가 취소
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 2: 100-Point Optimal Relief Recommendations */}
          <div className="bg-white p-3.5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
              <div className="flex items-start sm:items-center space-x-2">
                <span className="w-6 h-6 rounded-full bg-amber-500 text-white font-black text-xs flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                  2
                </span>
                <Sparkles className="w-5 h-5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <h2 className="font-extrabold text-slate-950 text-sm sm:text-base">
                    최적 대근 후보자 추천 ({effectiveTargetShift}직 결원)
                  </h2>
                  <p className="text-xs text-slate-600">
                    16h 연근 실전 패턴 및 휴무 단독 투입 포함 · 법정제약 100% 검증
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setSameUnitOnly((v) => !v)}
                  className={`min-h-[38px] sm:min-h-[32px] px-3 py-1.5 rounded-xl sm:rounded-lg border flex items-center space-x-1 transition-all ${
                    sameUnitOnly
                      ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-300'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>동일 호기만</span>
                </button>
                <span className="bg-emerald-100 text-emerald-900 px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-emerald-300">
                  적격 {eligibleCandidates.length}명
                </span>
                <span className="bg-rose-100 text-rose-900 px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-rose-300">
                  차단 {disqualifiedCandidates.length}명
                </span>
              </div>
            </div>

            {eligibleCandidates.length === 0 ? (
              <div className="p-8 text-center text-xs sm:text-sm text-slate-600 bg-slate-50 rounded-xl border border-dashed border-slate-300 space-y-2">
                <AlertCircle className="w-6 h-6 text-amber-500 mx-auto" />
                <p className="font-extrabold text-slate-900">
                  조건을 만족하는 적격 대근 후보자가 없습니다.
                </p>
                <p>
                  {sameUnitOnly
                    ? '동일 호기 필터를 해제하여 타 호기 지원 후보자를 확인해 보세요.'
                    : '모든 인원이 동일 시간대 근무 중이거나 4대 법정·안전 제약(N→D / 48h 3직 / 7일 64h / 90일 주52h)을 초과합니다.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {eligibleCandidates.map((c, idx) => {
                  const isSelected = selectedReliefSlot === c.slotNo;
                  const isFirst = idx === 0;
                  const pct90 = Math.min(100, Math.round((c.metrics.avgWeeklyHoursIn90d / 52) * 100));
                  const pct7d = Math.min(100, Math.round((c.metrics.maxHoursIn7d / 64) * 100));
                  const pct48 = Math.min(100, Math.round((c.metrics.maxShiftsIn48h / 3) * 100));

                  return (
                    <div
                      key={c.slotNo}
                      onClick={() => setSelectedReliefSlot(c.slotNo)}
                      className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between space-y-3 ${
                        isSelected
                          ? 'border-brand-600 bg-brand-50/75 shadow-lg ring-2 ring-brand-400'
                          : isFirst
                          ? 'border-amber-400 bg-amber-50/30 hover:border-amber-500 hover:shadow-md'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Row 1: Rank + Name + Unit + Tier + Score */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`text-[11px] font-black px-2 py-0.5 rounded-full ${
                                  isFirst
                                    ? 'bg-amber-400 text-slate-950'
                                    : idx === 1
                                    ? 'bg-blue-100 text-blue-900'
                                    : idx === 2
                                    ? 'bg-purple-100 text-purple-900'
                                    : 'bg-slate-200 text-slate-800'
                                }`}
                              >
                                {isFirst ? '👑 추천 1위' : `${idx + 1}위`}
                              </span>
                              <span
                                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${
                                  c.sameUnit
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                    : 'bg-slate-100 text-slate-700 border-slate-300'
                                }`}
                              >
                                {c.sameUnit ? `동일 ${c.unitOnDate}호기` : `타호기(${c.unitOnDate}U)`}
                              </span>
                              {renderTierBadge(c.tier)}
                            </div>
                            <h3 className="text-base font-extrabold text-slate-950 flex flex-wrap items-center gap-1.5">
                              <span>
                                {getName(c.slotNo, c.memberName)} (S{c.slotNo})
                              </span>
                              <span
                                className={`text-xs font-extrabold px-2 py-0.5 rounded-md border ${getExcelBadgeStyle(
                                  c.ownShiftOnDate
                                )}`}
                              >
                                본인 {c.ownShiftOnDate}
                              </span>
                            </h3>
                          </div>

                          <div className="text-right shrink-0 tabular-nums-strict">
                            <span className="text-2xl font-black text-brand-700 leading-none">
                              {c.score}
                            </span>
                            <span className="text-[11px] font-bold text-slate-500 block">/ 100점</span>
                          </div>
                        </div>

                        {/* Row 2: Pattern Summary Chip */}
                        <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-extrabold text-indigo-950">
                          {c.patternLabel}
                        </div>

                        {/* Row 3: 3-Constraint Real-Time Gauge Bars */}
                        <div className="space-y-2.5 pt-0.5 text-xs tabular-nums-strict">
                          {/* 48h Gauge */}
                          <div>
                            <div className="flex justify-between font-bold mb-1">
                              <span className="text-slate-600">48시간 직수 (상한 3직)</span>
                              <span
                                className={
                                  c.metrics.maxShiftsIn48h <= 2
                                    ? 'text-emerald-800 font-extrabold'
                                    : 'text-slate-900 font-extrabold'
                                }
                              >
                                {c.metrics.maxShiftsIn48h} / 3직
                              </span>
                            </div>
                            <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  c.metrics.maxShiftsIn48h <= 2 ? 'bg-emerald-500' : 'bg-slate-600'
                                }`}
                                style={{ width: `${pct48}%` }}
                              />
                            </div>
                          </div>

                          {/* 7d Gauge */}
                          <div>
                            <div className="flex justify-between font-bold mb-1">
                              <span className="text-slate-600">7일 누적 (52·56·64h)</span>
                              <span
                                className={
                                  c.tier === 'SAFE_52H'
                                    ? 'text-emerald-800 font-extrabold'
                                    : c.tier === 'FLEX_56H'
                                    ? 'text-sky-800 font-extrabold'
                                    : 'text-amber-800 font-extrabold'
                                }
                              >
                                {c.metrics.maxHoursIn7d}h / 64h
                              </span>
                            </div>
                            <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  c.tier === 'SAFE_52H'
                                    ? 'bg-emerald-500'
                                    : c.tier === 'FLEX_56H'
                                    ? 'bg-sky-500'
                                    : 'bg-amber-500'
                                }`}
                                style={{ width: `${pct7d}%` }}
                              />
                            </div>
                          </div>

                          {/* 90d Weekly Avg Gauge */}
                          <div>
                            <div className="flex justify-between font-bold mb-1">
                              <span className="text-slate-600">90일 주평균 (상한 52h)</span>
                              <span
                                className={
                                  c.metrics.avgWeeklyHoursIn90d >= 49
                                    ? 'text-amber-800 font-black'
                                    : 'text-slate-900 font-extrabold'
                                }
                              >
                                주 {c.metrics.avgWeeklyHoursIn90d}h / 52h
                              </span>
                            </div>
                            <div className="h-2 w-full bg-slate-200/80 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  c.metrics.avgWeeklyHoursIn90d >= 49
                                    ? 'bg-amber-500'
                                    : 'bg-indigo-600'
                                }`}
                                style={{ width: `${pct90}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Score breakdown mini chips */}
                        <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px] font-bold text-slate-700 tabular-nums-strict">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
                            호기 +{c.scoreBreakdown.unitScore}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
                            패턴 +{c.scoreBreakdown.patternScore}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
                            주간 +{c.scoreBreakdown.weeklyScore}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
                            48h +{c.scoreBreakdown.fatigue48hScore}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200">
                            품앗이 +{c.scoreBreakdown.fairnessScore}
                          </span>
                        </div>
                      </div>

                      {/* Row 4: 90d Fairness & Touch-Friendly Select Button */}
                      <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="text-xs font-bold text-slate-700 tabular-nums-strict">
                          90일: 대근 {c.reliefCount} · 휴가 {c.leaveCount90d}{' '}
                          <span
                            className={
                              c.netRelief90d < 0
                                ? 'text-emerald-800 font-extrabold'
                                : c.netRelief90d > 0
                                ? 'text-amber-800 font-extrabold'
                                : 'text-slate-600'
                            }
                          >
                            ({c.netRelief90d >= 0 ? `+${c.netRelief90d}` : c.netRelief90d})
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-xl text-xs sm:text-[13px] font-extrabold flex items-center justify-center space-x-1.5 shrink-0 transition-all ${
                            isSelected
                              ? 'bg-brand-600 text-white shadow-sm'
                              : 'bg-white border-2 border-slate-300 text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          {isSelected && <Check className="w-4 h-4" />}
                          <span>{isSelected ? '선택됨' : '대근 지정'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Action Confirmation Bar */}
            <div className="p-3.5 sm:p-4 bg-slate-100/90 rounded-2xl border border-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs sm:text-[13px]">
                {selectedReliefSlot && requesterShift ? (
                  <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-950">
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 border border-rose-300">
                      휴가: {getName(requesterSlot, requesterShift.memberName)} ([{effectiveTargetShift}] {leaveType})
                    </span>
                    <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                      대근: {getName(selectedReliefSlot, candidates.find((c) => c.slotNo === selectedReliefSlot)?.memberName || '')} (
                      {compType === 'OT_PAY' ? 'OT 수당' : '맞대근'})
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-700 font-bold">
                    대근을 수행할 요원을 상단 추천 카드에서 선택해 주세요.
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                {!selectedPendingLeave && onApplyReliefOnly && (
                  <button
                    type="button"
                    onClick={handleReliefOnlyConfirm}
                    disabled={!selectedReliefSlot}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-[42px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold disabled:opacity-40 disabled:pointer-events-none shadow-sm flex items-center justify-center space-x-1.5 transition-all"
                  >
                    <Check className="w-4 h-4" />
                    <span>대근만 단독 지정</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!selectedReliefSlot}
                  className="w-full sm:w-auto min-h-[48px] sm:min-h-[42px] px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm sm:text-xs font-extrabold disabled:opacity-40 disabled:pointer-events-none shadow-md flex items-center justify-center space-x-1.5 transition-all"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {selectedPendingLeave
                      ? '기존 휴가에 대근 매칭 확정'
                      : '휴가+대근 동시 확정'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Disqualified Candidates Collapsible Accordion */}
          {disqualifiedCandidates.length > 0 && (
            <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200">
              <button
                type="button"
                onClick={() => setShowDisqualified((v) => !v)}
                className="w-full flex items-center justify-between text-left gap-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                  <h3 className="text-xs font-extrabold text-slate-800">
                    배정 차단(부적격) 인원 사유 보기 ({disqualifiedCandidates.length}명)
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    (동일 시간대 중복 · 당일 N→D 금지 · 48h 3직 · 7일 64h · 90일 주52h)
                  </span>
                </div>
                <span className="text-xs text-brand-600 font-bold shrink-0">
                  {showDisqualified ? '접기 ▲' : '펼치기 ▼'}
                </span>
              </button>

              {showDisqualified && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100">
                  {disqualifiedCandidates.map((d) => (
                    <div
                      key={d.slotNo}
                      className="p-3 bg-rose-50/70 border border-rose-200 rounded-xl text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900">
                          {getName(d.slotNo, d.memberName)} (S{d.slotNo})
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-rose-200 text-rose-700">
                          본인:{d.ownShiftOnDate}
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-rose-700 block">
                        🚫 {d.disqualificationReason}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Active Month Leave/Relief & Manual Overrides Restore Panel */}
          {activeMonthRestoreItems.length > 0 && (
            <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-brand-600" />
                  <h3 className="text-xs font-extrabold text-slate-800">
                    당월 반영된 휴가·대근 및 수동 변경 ({calendarMonth})
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 font-semibold tabular-nums-strict">
                    총 {activeMonthRestoreItems.length}건
                  </span>
                  {currentRole === 'L3_ADMIN' && onClearMonthRecords && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `${calendarMonth} 월의 휴가·대근 및 수동 변경 기록(${activeMonthRestoreItems.length}건)을 모두 초기화하시겠습니까?`
                          )
                        ) {
                          onClearMonthRecords(calendarMonth);
                        }
                      }}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-extrabold flex items-center space-x-1 transition-all"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>당월 초기화</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeMonthRestoreItems.map((item) => {
                  if (item.kind === 'PAIR') {
                    const leaveLabel = getSafeSubType(item.leave.slot_no, item.leave.sub_type);
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="font-mono text-[11px] font-bold text-slate-500 tabular-nums-strict">
                            {item.dateStr}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-rose-100 text-rose-900 border border-rose-300">
                              휴가: S{item.leave.slot_no} {getName(item.leave.slot_no, item.leave.worker_name)} ({leaveLabel.replace('휴가', '') || '휴가'})
                            </span>
                          </div>
                          {item.relief && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="px-2 py-0.5 rounded text-[11px] font-extrabold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                대근: S{item.relief.slot_no} {getName(item.relief.slot_no, item.relief.worker_name)} [{item.relief.relief_shift || '대'}]
                              </span>
                            </div>
                          )}
                        </div>

                        {onCancelOverride && (
                          <button
                            type="button"
                            onClick={() => onCancelOverride(item.restoreKey, item.restoreRecordId)}
                            title="같은 쌍의 휴가·대근을 함께 복구하고 캘린더에서 삭제합니다"
                            className="min-h-[38px] px-2.5 py-1.5 text-slate-700 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-300 bg-white border border-slate-300 rounded-lg text-[11px] font-extrabold flex items-center space-x-1 shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>쌍 복구</span>
                          </button>
                        )}
                      </div>
                    );
                  }

                  if (item.kind === 'SINGLE_RECORD') {
                    const isLeave = item.record.record_type === 'LEAVE';
                    const label = isLeave
                      ? `휴가 (${getSafeSubType(item.record.slot_no, item.record.sub_type)})`
                      : `대근 투입 [${item.record.relief_shift || '대'}]`;
                    return (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums-strict">
                            {item.dateStr}
                          </div>
                          <div className="font-bold text-slate-900 mt-0.5 truncate">
                            Slot {item.record.slot_no} ({getName(item.record.slot_no, item.record.worker_name)})
                          </div>
                          <span
                            className={`inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-extrabold border ${
                              isLeave
                                ? 'bg-rose-100 text-rose-900 border-rose-300'
                                : 'bg-indigo-100 text-indigo-900 border-indigo-300'
                            }`}
                          >
                            {label}
                          </span>
                        </div>

                        {onCancelOverride && (
                          <button
                            type="button"
                            onClick={() => onCancelOverride(item.restoreKey, item.restoreRecordId)}
                            title="해당 기록을 복구하고 캘린더에서 삭제합니다"
                            className="min-h-[38px] px-2.5 py-1.5 text-slate-700 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-300 bg-white border border-slate-300 rounded-lg text-[11px] font-extrabold flex items-center space-x-1 shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>복구</span>
                          </button>
                        )}
                      </div>
                    );
                  }

                  const isLeave = item.shiftCode === '연차';
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums-strict">
                          {item.dateStr}
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5 truncate">
                          Slot {item.slotNo} ({getName(item.slotNo, item.memberName)})
                        </div>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-extrabold border ${
                            isLeave
                              ? 'bg-rose-100 text-rose-900 border-rose-300'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          }`}
                        >
                          {isLeave ? '휴가 (수동)' : `수동 변경 [${item.shiftCode}]`}
                        </span>
                      </div>

                      {onCancelOverride && (
                        <button
                          type="button"
                          onClick={() => onCancelOverride(item.restoreKey)}
                          title="수동 변경을 원복합니다"
                          className="min-h-[38px] px-2.5 py-1.5 text-slate-700 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-300 bg-white border border-slate-300 rounded-lg text-[11px] font-extrabold flex items-center space-x-1 shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>복구</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* =====================================================================
          SUB-TAB 2: 2026~2027 LEAVE/RELIEF HISTORY LEDGER & JSON IMPORTER
      ===================================================================== */}
      {subTab === 'history' && (
        <div className="space-y-4">
          {onWorkRecordsChange && (
            <AdminSeedImporter
              workRecords={workRecords}
              onWorkRecordsChange={onWorkRecordsChange}
              isAdmin={currentRole === 'L3_ADMIN'}
              authSession={authSession}
              onOpenAuthModal={onOpenAuthModal}
            />
          )}

          {/* Filter & Ledger */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  확정 휴가·대근 이력 원장 (work_records_history)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  필터 결과: 총 <strong className="text-indigo-700">{filteredHistoryRecords.length}건</strong> (휴가{' '}
                  {filteredHistoryRecords.filter((r) => r.record_type === 'LEAVE').length} · 대근{' '}
                  {filteredHistoryRecords.filter((r) => r.record_type === 'RELIEF').length})
                </p>
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
                <select
                  value={historyYearFilter}
                  onChange={(e) => setHistoryYearFilter(e.target.value as any)}
                  className="min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                >
                  <option value="ALL">전체 연도</option>
                  <option value="2026">2026년</option>
                  <option value="2027">2027년</option>
                </select>
                <select
                  value={historyMonthFilter}
                  onChange={(e) => setHistoryMonthFilter(e.target.value)}
                  className="min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                >
                  <option value="ALL">전체 월</option>
                  {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => (
                    <option key={m} value={m}>
                      {Number(m)}월
                    </option>
                  ))}
                </select>
                <select
                  value={historyTypeFilter}
                  onChange={(e) => setHistoryTypeFilter(e.target.value as any)}
                  className="min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                >
                  <option value="ALL">휴가+대근</option>
                  <option value="LEAVE">휴가만</option>
                  <option value="RELIEF">대근만</option>
                </select>
                <select
                  value={historySlotFilter}
                  onChange={(e) =>
                    setHistorySlotFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  className="min-h-[42px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                >
                  <option value="ALL">전체 인원</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
                    <option key={s} value={s}>
                      Slot {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredHistoryRecords.length === 0 ? (
              <div className="p-8 sm:p-10 text-center text-xs text-slate-500 space-y-3">
                {isSupabaseConfigured && !authSession?.isApproved ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center mx-auto">
                      <Lock className="w-6 h-6" />
                    </div>
                    <p className="font-extrabold text-sm text-slate-800">
                      개인정보 보호 잠금 (Zero-Trust RLS 활성화됨)
                    </p>
                    <p className="max-w-md mx-auto leading-relaxed">
                      2026~2027년 휴가·대근 원장은 개인 근태 정보 보호를 위해 비로그인(anon) 열람이 DB 레벨에서 차단되어 있습니다.
                      {authSession?.isAuthenticated
                        ? ' 현재 계정은 관리자(L3) 승인 대기 중입니다.'
                        : ' 승인된 계정으로 로그인하면 원격 이력이 자동 동기화됩니다.'}
                    </p>
                    {!authSession?.isAuthenticated && onOpenAuthModal && (
                      <button
                        type="button"
                        onClick={onOpenAuthModal}
                        className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold shadow-sm"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>승인 계정으로 로그인</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <History className="w-8 h-8 mx-auto text-slate-300" />
                    <p className="font-bold text-slate-600">표시할 휴가·대근 이력이 없습니다.</p>
                    <p>
                      상단의 <strong>[2026년 휴가·대근 실데이터(JSON) 일괄 임포트]</strong>에{' '}
                      <code>RadShift_K34_2026_Leave_Relief_Data.json</code>을 업로드하면 비식별화 처리 후 283건이 즉시 반영됩니다.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                {/* Mobile Card List (Galaxy S25 high-contrast cards) */}
                <div className="md:hidden divide-y divide-slate-200 max-h-[560px] overflow-y-auto">
                  {filteredHistoryRecords.slice(0, 120).map((r) => {
                    const isLeave = r.record_type === 'LEAVE';
                    const safeSubType = isLeave ? getSafeSubType(r.slot_no, r.sub_type) : r.sub_type;
                    return (
                      <div key={r.id} className="p-3.5 space-y-2 text-xs bg-white">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-[13px] text-slate-950 tabular-nums-strict">
                              {r.date} {r.weekday ? `(${r.weekday})` : ''}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                                isLeave
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-indigo-600 text-white'
                              }`}
                            >
                              {isLeave ? safeSubType : `대근 ${r.relief_shift || ''}`}
                            </span>
                            <span
                              className={`text-[11px] font-extrabold px-1.5 py-0.5 rounded border ${
                                r.unit_no === 3
                                  ? 'bg-blue-100 text-blue-900 border-blue-300'
                                  : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                              }`}
                            >
                              {r.unit_no}호기
                            </span>
                          </div>
                          {currentRole === 'L3_ADMIN' && onWorkRecordsChange && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(r)}
                              className="min-w-[38px] min-h-[38px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                              aria-label="기록 삭제"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-slate-800">
                          <span className="font-extrabold text-[13px] text-slate-950">
                            S{r.slot_no} · {getName(r.slot_no, r.worker_name)}
                          </span>
                          <span className="text-xs text-slate-600 font-semibold tabular-nums-strict">
                            본인 <strong className="text-slate-900">{r.own_scheduled_shift}</strong>
                            {r.time_range && ` · ${r.time_range}`}
                            {r.matched_counterpart && ` · 상대 ${anonymize ? '익명' : r.matched_counterpart}`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2.5 text-left">일자</th>
                        <th className="px-3 py-2.5 text-left">근무자 (슬롯)</th>
                        <th className="px-2 py-2.5 text-center">호기</th>
                        <th className="px-3 py-2.5 text-center">구분 / 유형</th>
                        <th className="px-3 py-2.5 text-center">대근 직 / 시간대</th>
                        <th className="px-2 py-2.5 text-center">본인 정규</th>
                        <th className="px-3 py-2.5 text-left">매칭 상대</th>
                        {currentRole === 'L3_ADMIN' && (
                          <th className="px-2 py-2.5 text-center">삭제</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredHistoryRecords.slice(0, 300).map((r) => {
                        const isLeave = r.record_type === 'LEAVE';
                        const safeSubType = isLeave ? getSafeSubType(r.slot_no, r.sub_type) : r.sub_type;
                        return (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono font-bold text-slate-800 whitespace-nowrap">
                              {r.date} {r.weekday ? `(${r.weekday})` : ''}
                            </td>
                            <td className="px-3 py-2 font-extrabold text-slate-900 whitespace-nowrap">
                              S{r.slot_no} {getName(r.slot_no, r.worker_name)}
                            </td>
                            <td className="px-2 py-2 text-center font-bold">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] ${
                                  r.unit_no === 3
                                    ? 'bg-blue-50 text-blue-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {r.unit_no}호기
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  isLeave
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-indigo-100 text-indigo-800'
                                }`}
                              >
                                {safeSubType}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center font-mono text-slate-700 whitespace-nowrap">
                              {r.relief_shift ? (
                                <span className="font-extrabold text-indigo-700">
                                  {r.relief_shift} ({r.time_range || '-'})
                                </span>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="px-2 py-2 text-center font-bold text-slate-600">
                              {r.own_scheduled_shift}
                            </td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                              {r.matched_counterpart ? (
                                <span>
                                  {anonymize ? '동료 HP' : r.matched_counterpart}
                                  {r.same_unit_match !== null && r.same_unit_match !== undefined && (
                                    <span
                                      className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                        r.same_unit_match
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-amber-50 text-amber-700'
                                      }`}
                                    >
                                      {r.same_unit_match ? '동일호기' : '타호기'}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                '-'
                              )}
                            </td>
                            {currentRole === 'L3_ADMIN' && (
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRecord(r)}
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                  title="삭제"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: 9-MEMBER WORK HOURS SAFETY DASHBOARD
      ===================================================================== */}
      {subTab === 'safety' && (
        <div className="space-y-4">
          {/* Reference Date Bar (Galaxy S25 360px-safe) */}
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-950 tabular-nums-strict">
                개인별 근로시간 안전 대시보드 ({targetDateStr})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                7일 누적 · 최근 90일 주평균(상한 52h) · 연간 품앗이 밸런스
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs w-full sm:w-auto">
              <input
                type="date"
                value={targetDateStr}
                onChange={(e) => setTargetDateStr(e.target.value)}
                className="flex-1 min-w-0 sm:flex-initial min-h-[42px] sm:min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-300 font-bold bg-white text-sm sm:text-xs tabular-nums-strict"
              />
              <button
                type="button"
                onClick={handleJumpToToday}
                className="min-h-[42px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-extrabold shrink-0"
              >
                오늘 기준
              </button>
            </div>
          </div>

          {/* Auto-Surfaced 90d >= 48h Warning Banner */}
          {highLoadWorkers.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1.5 shadow-sm">
              <div className="font-extrabold flex items-center space-x-1.5 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  [사전 분산 권고] 최근 90일 주평균 48시간 이상 인원 ({highLoadWorkers.length}명)
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {highLoadWorkers.map((w) => (
                  <span
                    key={w.slotNo}
                    className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-extrabold text-amber-900"
                  >
                    S{w.slotNo} {getName(w.slotNo, w.memberName)}: 주 {w.avgWeeklyHours90d}h / 52h
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 9-Member Horizontal Progress Bars */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {safetyMetrics.map((m) => {
              const pct7d = Math.min(100, Math.round((m.hours7d / 64) * 100));
              const pct90 = Math.min(100, Math.round((m.avgWeeklyHours90d / 52) * 100));

              return (
                <div
                  key={m.slotNo}
                  className={`p-4 rounded-2xl border shadow-xs space-y-3 ${
                    m.is90dWarning
                      ? 'bg-amber-50/40 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black text-white ${
                          m.unitOnDate === 3 ? 'bg-blue-600' : 'bg-emerald-600'
                        }`}
                      >
                        S{m.slotNo} · {m.unitOnDate}U
                      </span>
                      <span className="font-extrabold text-sm text-slate-900">
                        {getName(m.slotNo, m.memberName)}
                      </span>
                    </div>
                    {renderTierBadge(m.tier7d)}
                  </div>

                  {/* 7-day bar */}
                  <div className="text-xs">
                    <div className="flex justify-between font-bold mb-1">
                      <span className="text-slate-500">최근 7일 누적</span>
                      <span className="font-mono text-slate-800">{m.hours7d}h / 64h</span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          m.tier7d === 'SAFE_52H'
                            ? 'bg-emerald-500'
                            : m.tier7d === 'FLEX_56H'
                            ? 'bg-sky-500'
                            : 'bg-amber-500'
                        }`}
                        style={{ width: `${pct7d}%` }}
                      />
                    </div>
                  </div>

                  {/* 90-day avg bar */}
                  <div className="text-xs">
                    <div className="flex justify-between font-bold mb-1">
                      <span className="text-slate-500">90일 주평균</span>
                      <span
                        className={`font-mono ${
                          m.is90dWarning ? 'text-amber-700 font-black' : 'text-slate-800'
                        }`}
                      >
                        주 {m.avgWeeklyHours90d}h / 52h
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          m.is90dWarning ? 'bg-amber-500' : 'bg-indigo-500'
                        }`}
                        style={{ width: `${pct90}%` }}
                      />
                    </div>
                  </div>

                  {/* Leave vs Relief Balance */}
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold">
                    <span className="text-slate-500">
                      연간 품앗이 ({targetDateStr.slice(0, 4)}년)
                    </span>
                    <div className="flex items-center space-x-1.5">
                      <span className="text-indigo-700">대근 {m.ytdReliefCount}</span>
                      <span className="text-slate-300">|</span>
                      <span className="text-rose-700">휴가 {m.ytdLeaveCount}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-black ${
                          m.netBalanceYtd > 0
                            ? 'bg-indigo-50 text-indigo-800'
                            : m.netBalanceYtd < 0
                            ? 'bg-rose-50 text-rose-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {m.netBalanceYtd >= 0 ? `+${m.netBalanceYtd}` : m.netBalanceYtd}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
