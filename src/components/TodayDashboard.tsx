import React, { useState, useMemo, useEffect, useRef } from 'react';
import { DaySchedule, ShiftCell, ShiftCode } from '../engine/types';
import { CalendarSyncModal } from './CalendarSyncModal';
import { getExcelBadgeStyle } from '../data/master2027Data';
import { WorkRecord } from '../engine/reliefEngine';
import { UserRole } from '../services/supabaseClient';
import { maskSensitiveLeaveSubType } from '../utils/privacy';
import {
  Calendar,
  Clock,
  Download,
  Search,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  UserCheck,
} from 'lucide-react';
import {
  loadBanganWorkers,
  loadBanganAssignments,
} from '../services/banganScheduleService';
import {
  SlotMemberData,
  DEFAULT_SLOT_MEMBERS,
  getActiveMemberForSlot,
} from '../data/slotMembersData';
import {
  loadPersistedViewState,
  savePersistedViewState,
  isValidDateStr,
} from '../utils/viewStatePersistence';

interface TodayDashboardProps {
  schedule: DaySchedule[];
  anonymize: boolean;
  year: number;
  onOpenBanganTab?: () => void;
  onYearChange?: (year: number) => void;
  overrides?: Record<string, ShiftCode>;
  slotMembers?: SlotMemberData[];
  workRecords?: WorkRecord[];
  currentRole?: UserRole;
  currentUserSlotNo?: number | null;
  currentUserName?: string | null;
}

const DOW_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export const TodayDashboard: React.FC<TodayDashboardProps> = ({
  schedule,
  anonymize,
  year,
  onOpenBanganTab,
  onYearChange,
  overrides,
  slotMembers = DEFAULT_SLOT_MEMBERS,
  workRecords = [],
  currentRole = 'L1_VIEWER',
  currentUserSlotNo,
  currentUserName,
}) => {
  // Current real-world date string (YYYY-MM-DD)
  const todayDateStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const minDateStr = useMemo(() => schedule[0]?.dateStr || '2026-01-01', [schedule]);
  const maxDateStr = useMemo(
    () => schedule[schedule.length - 1]?.dateStr || '2028-12-31',
    [schedule]
  );

  // Default to today if it exists in current schedule, otherwise start of current year
  const defaultDateStr = useMemo(() => {
    if (schedule.some((d) => d.dateStr === todayDateStr)) {
      return todayDateStr;
    }
    const yearMatch = schedule.find((d) => d.dateStr.startsWith(`${year}-`));
    return yearMatch?.dateStr || schedule[0]?.dateStr || `${year}-01-01`;
  }, [schedule, todayDateStr, year]);

  const persisted = useMemo(() => loadPersistedViewState(), []);

  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => {
    if (
      isValidDateStr(persisted.dashboardDate) &&
      schedule.some((d) => d.dateStr === persisted.dashboardDate)
    ) {
      return persisted.dashboardDate;
    }
    return defaultDateStr;
  });
  // Resolve logged-in user's base slot (by slotNo first, then by displayName in slotMembers)
  const loggedInSlotNo = useMemo(() => {
    if (currentUserSlotNo && currentUserSlotNo >= 1 && currentUserSlotNo <= 9) {
      return currentUserSlotNo;
    }
    const cleanName = currentUserName?.trim();
    if (cleanName) {
      const matched = slotMembers.find((m) => m.name.trim() === cleanName);
      if (matched && matched.slotNo >= 1 && matched.slotNo <= 9) {
        return matched.slotNo;
      }
    }
    return null;
  }, [currentUserSlotNo, currentUserName, slotMembers]);

  const [selectedSlot, setSelectedSlot] = useState<number>(() => {
    if (loggedInSlotNo) return loggedInSlotNo;
    if (persisted.dashboardSlot && persisted.dashboardSlot >= 1 && persisted.dashboardSlot <= 9) {
      return persisted.dashboardSlot;
    }
    return 1;
  });
  const hasManualSlotPickRef = useRef(false);
  const [isCalendarSyncOpen, setIsCalendarSyncOpen] = useState(false);
  // Mobile segmented switcher (Today vs Tomorrow) to prevent long vertical scroll on Galaxy S25
  const [mobileDayTab, setMobileDayTab] = useState<'today' | 'tomorrow'>(() =>
    persisted.dashboardMobileDayTab === 'tomorrow' ? 'tomorrow' : 'today'
  );

  useEffect(() => {
    savePersistedViewState({
      dashboardDate: selectedDateStr,
      dashboardSlot: selectedSlot,
      dashboardMobileDayTab: mobileDayTab,
    });
  }, [selectedDateStr, selectedSlot, mobileDayTab]);

  // Always default to logged-in user's slot once auth session resolves (unless user manually picked another coworker)
  useEffect(() => {
    if (!hasManualSlotPickRef.current && loggedInSlotNo) {
      setSelectedSlot(loggedInSlotNo);
    }
  }, [loggedInSlotNo]);

  // Sync when year changes from external controls
  const prevYearRef = useRef(year);
  useEffect(() => {
    if (prevYearRef.current !== year) {
      prevYearRef.current = year;
      const curYear = parseInt(selectedDateStr.slice(0, 4), 10);
      if (curYear !== year) {
        if (year === new Date().getFullYear() && schedule.some((d) => d.dateStr === todayDateStr)) {
          setSelectedDateStr(todayDateStr);
        } else {
          const firstDayOfYear = schedule.find((d) => d.dateStr.startsWith(`${year}-`));
          if (firstDayOfYear) {
            setSelectedDateStr(firstDayOfYear.dateStr);
          }
        }
      }
    }
  }, [year, schedule, selectedDateStr, todayDateStr]);

  // Index active workRecords by `${date}_${slotNo}` and by `${date}`
  const workRecordBySlot = useMemo(() => {
    const map: Record<string, { leave?: WorkRecord; relief?: WorkRecord }> = {};
    for (const r of workRecords) {
      if (r.status === 'CANCELLED') continue;
      const key = `${r.date}_${r.slot_no}`;
      if (!map[key]) map[key] = {};
      if (r.record_type === 'LEAVE') map[key].leave = r;
      if (r.record_type === 'RELIEF') map[key].relief = r;
    }
    return map;
  }, [workRecords]);

  const reliefsByDate = useMemo(() => {
    const map: Record<string, WorkRecord[]> = {};
    for (const r of workRecords) {
      if (r.status === 'CANCELLED' || r.record_type !== 'RELIEF') continue;
      if (!map[r.date]) map[r.date] = [];
      map[r.date].push(r);
    }
    return map;
  }, [workRecords]);

  // Bang-an-bu support data
  const banganWorkers = useMemo(() => loadBanganWorkers(), []);
  const banganAssignments = useMemo(() => loadBanganAssignments(), []);

  const getBanganSupportInfo = (dateStr?: string) => {
    if (!dateStr) return null;
    const order = banganAssignments[dateStr];
    if (!order) return null;
    const worker = banganWorkers.find((w) => w.order === order);
    return {
      order,
      name: worker?.name || `순번 ${order}`,
      department: worker?.department || '방사선안전부',
    };
  };

  const dayIndex = schedule.findIndex((d) => d.dateStr === selectedDateStr);
  const today = dayIndex >= 0 ? schedule[dayIndex] : schedule[0];
  const tomorrow = dayIndex >= 0 && dayIndex + 1 < schedule.length ? schedule[dayIndex + 1] : null;

  const todayBangan = getBanganSupportInfo(today?.dateStr);
  const tomorrowBangan = getBanganSupportInfo(tomorrow?.dateStr);

  const handleDateShift = (delta: number) => {
    const nextIdx = dayIndex + delta;
    if (nextIdx >= 0 && nextIdx < schedule.length) {
      const nextDateStr = schedule[nextIdx].dateStr;
      setSelectedDateStr(nextDateStr);
      const nextYear = parseInt(nextDateStr.slice(0, 4), 10);
      if (!isNaN(nextYear) && nextYear !== year && onYearChange) {
        onYearChange(nextYear);
      }
    }
  };

  const handleGoToToday = () => {
    if (schedule.some((d) => d.dateStr === todayDateStr)) {
      setSelectedDateStr(todayDateStr);
      setMobileDayTab('today');
      const todayYear = parseInt(todayDateStr.slice(0, 4), 10);
      if (!isNaN(todayYear) && todayYear !== year && onYearChange) {
        onYearChange(todayYear);
      }
    }
  };

  const getCellShiftCode = (cell: ShiftCell, targetDate?: string): ShiftCode => {
    const dStr = targetDate || today?.dateStr;
    const key = `${dStr}_${cell.slotNo}`;
    if (overrides && overrides[key]) {
      return overrides[key];
    }
    return cell.shiftCode;
  };

  const getSlotName = (slotNo: number, fallbackName: string, targetDate?: string) => {
    if (anonymize) return `HP-${String(slotNo).padStart(2, '0')}`;
    const dStr = targetDate || today?.dateStr || '';
    if (dStr && slotNo >= 1 && slotNo <= 9) {
      const activeMem = getActiveMemberForSlot(slotMembers, slotNo, dStr);
      if (activeMem) return activeMem.name;
    }
    return fallbackName;
  };

  const getName = (cell: ShiftCell, targetDate?: string) => {
    if (cell.slotNo === 10 || cell.memberName === '방안부지원' || cell.unit === 'SUPPORT') {
      const bInfo = getBanganSupportInfo(targetDate || today?.dateStr);
      if (bInfo) {
        return `[순번 ${bInfo.order}] ${bInfo.name}`;
      }
      return '방안부지원 (미배정)';
    }
    return getSlotName(cell.slotNo, cell.memberName, targetDate);
  };

  const formatShortLeave = (subType: string) => {
    if (subType.includes('연차')) return '연차';
    if (subType.includes('공가')) return '공가';
    if (subType.includes('질병')) return '질병';
    if (subType.includes('교육')) return '교육';
    if (subType.includes('출장')) return '출장';
    if (subType.includes('돌봄')) return '돌봄';
    if (subType.includes('장기')) return '장기';
    return '휴가';
  };

  // Format short date e.g. "12/13 (일)"
  const formatCompactDate = (day?: DaySchedule | null) => {
    if (!day) return '-';
    const m = Number(day.dateStr.slice(5, 7));
    const d = Number(day.dateStr.slice(8, 10));
    return `${m}/${d} (${DOW_LABELS[day.dayOfWeek]})`;
  };

  // 14 days schedule for selected slot
  const next14Days = schedule.slice(Math.max(0, dayIndex), Math.min(schedule.length, dayIndex + 14));
  const currentMember = today?.shifts.find((s) => s.slotNo === selectedSlot);

  // Reusable Briefing Card for Today & Tomorrow (Mobile + Desktop)
  const renderDayCard = (
    day: DaySchedule | null,
    isTomorrow: boolean,
    banganInfo: { order: number; name: string; department: string } | null
  ) => {
    const headerGrad = isTomorrow
      ? 'from-slate-800 to-slate-700'
      : 'from-brand-700 to-brand-600';
    const dayLabel = isTomorrow ? '내일 근무표' : '오늘 근무표';
    const dayReliefs = day ? reliefsByDate[day.dateStr] || [] : [];

    return (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {/* Card Header */}
        <div
          className={`bg-gradient-to-r ${headerGrad} px-4 sm:px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-2`}
        >
          <div className="flex items-center space-x-2 min-w-0">
            <Clock
              className={`w-4 h-4 shrink-0 ${isTomorrow ? 'text-slate-300' : 'text-brand-200'}`}
            />
            <span className="font-extrabold text-sm sm:text-[15px] tabular-nums-strict truncate">
              {dayLabel} · {day ? `${day.dateStr} (${DOW_LABELS[day.dayOfWeek]})` : '-'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {day?.holidayName && (
              <span className="text-[11px] bg-rose-500/90 text-white px-2 py-0.5 rounded-md font-extrabold">
                {day.holidayName}
              </span>
            )}
            <span
              className={`text-[11px] sm:text-xs px-2 py-0.5 rounded-md font-bold ${
                isTomorrow ? 'bg-slate-900/60 text-slate-200' : 'bg-brand-800/60 text-brand-100'
              }`}
            >
              {isTomorrow ? '사전 브리핑' : '6명 근무 · 3명 휴무'}
            </span>
          </div>
        </div>

        <div className="p-3.5 sm:p-5 space-y-4">
          {day ? (
            <>
              {(['3U', '4U'] as const).map((unitKey) => {
                const unitNum = unitKey === '3U' ? 3 : 4;
                const unitTitle = unitKey === '3U' ? '고리 3호기' : '고리 4호기';
                const dotColor = unitKey === '3U' ? 'bg-blue-600' : 'bg-emerald-600';
                const unitPillClass =
                  unitKey === '3U'
                    ? 'bg-blue-100 text-blue-900 border-blue-300'
                    : 'bg-emerald-100 text-emerald-900 border-emerald-300';

                return (
                  <div key={unitKey}>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[13px] font-extrabold text-slate-900 flex items-center space-x-1.5">
                        <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} />
                        <span>{unitTitle}</span>
                      </span>
                      <span
                        className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${unitPillClass}`}
                      >
                        D / A / N 각 1인
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(['D', 'A', 'N'] as const).map((targetCode) => {
                        const match =
                          day.shifts.find((s) => {
                            const code = getCellShiftCode(s, day.dateStr);
                            return (
                              (s.unit === unitKey && code === targetCode) ||
                              (targetCode === 'D' &&
                                (unitKey === '3U'
                                  ? code === '3D' || code === '3D*'
                                  : code === '4D' || code === '4D*'))
                            );
                          }) ||
                          (targetCode === 'D' &&
                          (unitKey === '3U'
                            ? day.supportShift?.shiftCode === '3D' ||
                              day.supportShift?.shiftCode === '3D*'
                            : day.supportShift?.shiftCode === '4D' ||
                              day.supportShift?.shiftCode === '4D*')
                            ? day.supportShift
                            : null);

                        const activeShiftCode = match
                          ? match.slotNo === 10
                            ? match.shiftCode
                            : getCellShiftCode(match, day.dateStr)
                          : '';

                        // Check real-time leave & matching relief from workRecords
                        const recForMatch =
                          match && match.slotNo >= 1 && match.slotNo <= 9
                            ? workRecordBySlot[`${day.dateStr}_${match.slotNo}`]
                            : undefined;
                        const leaveRec = recForMatch?.leave;
                        const safeLeaveShort = leaveRec
                          ? (() => {
                              const safe = maskSensitiveLeaveSubType(leaveRec.sub_type, {
                                isAdmin: currentRole === 'L3_ADMIN',
                                isOwnRecord: Boolean(
                                  currentUserSlotNo && match?.slotNo === currentUserSlotNo
                                ),
                                forceMask: anonymize,
                              });
                              return safe === '휴가(비공개)' ? '휴가' : formatShortLeave(safe);
                            })()
                          : null;

                        // Find relief worker covering this absent slot if any
                        const coveringRelief = leaveRec
                          ? dayReliefs.find(
                              (r) =>
                                r.relief_shift === targetCode &&
                                (r.matched_counterpart === match?.memberName ||
                                  r.matched_counterpart ===
                                    `HP-${String(match?.slotNo).padStart(2, '0')}` ||
                                  (leaveRec.matched_counterpart &&
                                    (r.worker_name === leaveRec.matched_counterpart ||
                                      `HP-${String(r.slot_no).padStart(2, '0')}` ===
                                        leaveRec.matched_counterpart)))
                            )
                          : undefined;

                        const timeLabel =
                          targetCode === 'D'
                            ? '주간 08~16'
                            : targetCode === 'A'
                            ? '오후 16~24'
                            : '야간 00~08';

                        const isMe = Boolean(
                          currentUserSlotNo &&
                            (match?.slotNo === currentUserSlotNo ||
                              coveringRelief?.slot_no === currentUserSlotNo)
                        );

                        return (
                          <div
                            key={targetCode}
                            className={`px-3.5 py-2.5 sm:p-3 rounded-xl border flex flex-row sm:flex-col items-center sm:items-stretch justify-between gap-2 transition-colors ${
                              leaveRec
                                ? 'bg-rose-50/70 border-rose-300'
                                : isMe
                                ? 'bg-brand-50/70 border-brand-300 ring-1 ring-brand-200'
                                : 'bg-slate-50/80 border-slate-200'
                            }`}
                          >
                            <div className="flex flex-col shrink-0">
                              <span className="text-xs sm:text-[11px] font-extrabold text-slate-600 tabular-nums-strict">
                                {timeLabel}
                              </span>
                              {match?.badge && (
                                <span className="text-[10.5px] font-bold text-orange-700 mt-0.5 truncate max-w-[110px] sm:max-w-none">
                                  {match.badge}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-col items-end sm:items-stretch gap-1 min-w-0">
                              <div className="flex items-center justify-end sm:justify-between gap-2 min-w-0">
                                <span
                                  className={`font-extrabold text-[15px] sm:text-sm truncate ${
                                    leaveRec
                                      ? 'text-slate-400 line-through'
                                      : 'text-slate-950'
                                  }`}
                                >
                                  {match ? getName(match, day.dateStr) : '-'}
                                </span>
                                {leaveRec ? (
                                  <span className="px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-rose-600 text-white shrink-0">
                                    {safeLeaveShort}
                                  </span>
                                ) : (
                                  activeShiftCode && (
                                    <span
                                      className={`text-xs font-extrabold px-2 py-0.5 rounded-md border shrink-0 ${getExcelBadgeStyle(
                                        activeShiftCode
                                      )}`}
                                    >
                                      {activeShiftCode}
                                    </span>
                                  )
                                )}
                              </div>

                              {coveringRelief && (
                                <div className="flex items-center justify-end sm:justify-between gap-1.5 text-xs font-extrabold text-indigo-800 bg-indigo-100/90 border border-indigo-300 px-2 py-0.5 rounded-lg">
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <UserCheck className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                                    <span className="truncate">
                                      {getSlotName(
                                        coveringRelief.slot_no,
                                        coveringRelief.worker_name,
                                        day.dateStr
                                      )}
                                    </span>
                                  </span>
                                  <span className="text-[10.5px] bg-indigo-600 text-white px-1.5 py-0.5 rounded font-black shrink-0">
                                    {coveringRelief.same_unit_match === false ? `${unitNum}` : ''}
                                    {targetCode}대
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Off Workers as Crisp Pills */}
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-xs font-extrabold text-slate-700">휴무 (OFF)</span>
                  {day.supportShift && day.supportShift.shiftCode !== 'X' && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 text-[11px] font-extrabold border border-emerald-300">
                      지원조: {day.supportShift.shiftCode} ({day.supportShift.badge})
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {day.shifts
                    .filter((s) => getCellShiftCode(s, day.dateStr) === 'X')
                    .map((s) => {
                      const rec = workRecordBySlot[`${day.dateStr}_${s.slotNo}`];
                      const rel = rec?.relief;
                      return (
                        <span
                          key={s.slotNo}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                            rel
                              ? 'bg-indigo-50 text-indigo-900 border-indigo-300'
                              : 'bg-slate-100 text-slate-700 border-slate-300'
                          }`}
                        >
                          <span>{getName(s, day.dateStr)}</span>
                          {rel && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold">
                              +{rel.relief_shift}대
                            </span>
                          )}
                        </span>
                      );
                    })}
                </div>
              </div>

              {/* Bang-an-bu Day Support Banner (8+1 모드 지원 시에만 표출) */}
              {day.supportShift && (
                <div className="p-3 rounded-xl bg-purple-50 border border-purple-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-9 h-9 rounded-lg bg-gradient-to-tr from-purple-700 to-brand-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                      방안
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-purple-950">
                          {isTomorrow ? '익일 방안부 Day 교대지원' : '방안부 Day 교대지원'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-black bg-purple-200 text-purple-900">
                          {day.supportShift.shiftCode || '일근 지원'}
                        </span>
                      </div>
                      <div className="text-purple-900 mt-0.5 font-semibold">
                        {banganInfo ? (
                          <span>
                            지원자:{' '}
                            <strong className="font-extrabold text-purple-950">
                              [순번 {banganInfo.order}] {banganInfo.name}
                            </strong>
                            <span className="text-purple-700 ml-1">({banganInfo.department})</span>
                          </span>
                        ) : (
                          <span className="text-amber-800 font-bold flex flex-wrap items-center gap-1">
                            <span>⚠️ 지원자 미배정</span>
                            {onOpenBanganTab && (
                              <button
                                type="button"
                                onClick={onOpenBanganTab}
                                className="text-purple-800 underline font-extrabold hover:text-purple-950 inline-flex items-center"
                              >
                                <span>순번 지정하기</span>
                                <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-[11px] text-purple-800 font-extrabold bg-white px-2.5 py-1 rounded-lg border border-purple-200 inline-block">
                      {day.supportShift.badge || '8+1 지원'}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-500 text-center py-8 font-semibold">
              익일 데이터가 없습니다.
            </p>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3.5 sm:space-y-5">
      {/* 1. Date Selector & Status Banner (Galaxy S25 360px-safe) */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-brand-50 border border-brand-200 flex items-center justify-center text-brand-600 shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-950">
                당일 · 익일 교대조 현황
              </h2>
              <p className="text-xs text-slate-600 font-semibold tabular-nums-strict truncate">
                기준일: <strong className="text-slate-900">{today?.dateStr}</strong> (
                {today?.holidayName || (today?.isWeekend ? '주말' : '평일')})
              </p>
            </div>
          </div>

          <div className="inline-flex lg:hidden items-center space-x-1 px-2.5 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            <span>정상</span>
          </div>
        </div>

        {/* Date Controls Row (fits cleanly on 360px) */}
        <div className="flex items-center gap-1.5 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => handleDateShift(-1)}
            disabled={dayIndex <= 0}
            className="min-w-[42px] min-h-[42px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed text-slate-700 transition-colors flex items-center justify-center shrink-0"
            title="이전 날짜로 이동 (하루 전)"
            aria-label="이전 날짜"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <input
            type="date"
            value={selectedDateStr}
            min={minDateStr}
            max={maxDateStr}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedDateStr(val);
              const valYear = parseInt(val.slice(0, 4), 10);
              if (!isNaN(valYear) && valYear !== year && onYearChange) {
                onYearChange(valYear);
              }
            }}
            className="flex-1 min-w-0 lg:flex-initial min-h-[42px] sm:min-h-[38px] text-sm sm:text-xs font-bold px-2.5 py-1.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white tabular-nums-strict"
          />

          <button
            type="button"
            onClick={() => handleDateShift(1)}
            disabled={dayIndex >= schedule.length - 1}
            className="min-w-[42px] min-h-[42px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed text-slate-700 transition-colors flex items-center justify-center shrink-0"
            title="다음 날짜로 이동 (하루 뒤)"
            aria-label="다음 날짜"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleGoToToday}
            className="min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold bg-brand-600 hover:bg-brand-700 text-white shadow-sm transition-colors shrink-0"
            title="오늘 날짜로 이동"
          >
            오늘
          </button>

          <div className="hidden lg:inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300 ml-1 shrink-0">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>커버리지 정상</span>
          </div>
        </div>
      </div>

      {/* 2. Mobile Segmented Today / Tomorrow Switcher (md:hidden) */}
      <div
        className="md:hidden grid grid-cols-2 gap-1.5 bg-slate-200/80 p-1 rounded-2xl border border-slate-300/70"
        role="tablist"
        aria-label="오늘과 내일 근무표 전환"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileDayTab === 'today'}
          onClick={() => setMobileDayTab('today')}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-extrabold transition-all tabular-nums-strict ${
            mobileDayTab === 'today'
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-700 hover:text-slate-950'
          }`}
        >
          오늘 · {formatCompactDate(today)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileDayTab === 'tomorrow'}
          onClick={() => setMobileDayTab('tomorrow')}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-extrabold transition-all tabular-nums-strict ${
            mobileDayTab === 'tomorrow'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-700 hover:text-slate-950'
          }`}
        >
          내일 · {formatCompactDate(tomorrow)}
        </button>
      </div>

      {/* Mobile: Single focused card / Desktop md+: Side-by-side 2 cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        <div className={mobileDayTab === 'today' ? 'block' : 'hidden md:block'}>
          {renderDayCard(today || null, false, todayBangan)}
        </div>
        <div className={mobileDayTab === 'tomorrow' ? 'block' : 'hidden md:block'}>
          {renderDayCard(tomorrow || null, true, tomorrowBangan)}
        </div>
      </div>

      {/* 3. Personal 14-Day Schedule Look-up (Galaxy S25 360px optimized) */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-3.5 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center space-x-2">
            <Search className="w-5 h-5 text-brand-600 shrink-0" />
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-950">
                내 14일 근무 일정 · 캘린더 동기화
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                날짜 카드를 탭하면 해당일 전체 교대조를 바로 확인합니다
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <select
              value={selectedSlot}
              onChange={(e) => {
                hasManualSlotPickRef.current = true;
                setSelectedSlot(Number(e.target.value));
              }}
              aria-label="14일 근무 조회 대상자 선택"
              className="flex-1 min-w-0 sm:flex-initial min-h-[44px] sm:min-h-[38px] text-sm sm:text-xs font-bold px-3 py-1.5 border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => {
                const s = today?.shifts.find((shift) => shift.slotNo === slot);
                const name = s ? getName(s) : `Slot ${slot}`;
                return (
                  <option key={slot} value={slot}>
                    S{slot} · {name}
                    {currentUserSlotNo === slot ? ' (나)' : ''}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              onClick={() => setIsCalendarSyncOpen(true)}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center space-x-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition-colors shrink-0 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>구글·네이버 캘린더</span>
            </button>
          </div>
        </div>

        {/* 14-Day Grid — 2 crisp 7-day rows on Galaxy S25 (360px+), 14-col single row on xl */}
        <CalendarSyncModal
          isOpen={isCalendarSyncOpen}
          onClose={() => setIsCalendarSyncOpen(false)}
          schedule={schedule}
          slotNo={selectedSlot}
          memberName={currentMember ? getName(currentMember) : `Slot ${selectedSlot}`}
          year={Number(selectedDateStr.slice(0, 4)) || year}
          month={Number(selectedDateStr.slice(5, 7)) || 1}
          overrides={overrides}
          workRecords={workRecords}
        />
        <div className="grid grid-cols-7 xl:grid-cols-[repeat(14,minmax(0,1fr))] gap-1 sm:gap-2">
          {next14Days.map((d, idx) => {
            const shift = d.shifts.find((s) => s.slotNo === selectedSlot);
            const isSelectedDay = d.dateStr === today?.dateStr;
            const rawCode = shift?.shiftCode || 'X';
            const code = shift ? getCellShiftCode(shift, d.dateStr) : rawCode;
            const dayNum = Number(d.dateStr.slice(8, 10));
            const monthNum = Number(d.dateStr.slice(5, 7));
            const showMonth = idx === 0 || dayNum === 1;
            const rec = workRecordBySlot[`${d.dateStr}_${selectedSlot}`];
            const leaveRec = rec?.leave;
            const reliefRec = rec?.relief;

            return (
              <button
                type="button"
                key={d.dateStr}
                onClick={() => {
                  setSelectedDateStr(d.dateStr);
                  setMobileDayTab('today');
                }}
                className={`px-0.5 py-2 sm:p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-between min-h-[78px] sm:min-h-[90px] min-w-0 ${
                  isSelectedDay
                    ? 'border-brand-600 ring-2 ring-brand-500/40 bg-brand-50/70 shadow-sm'
                    : leaveRec
                    ? 'border-rose-300 bg-rose-50/60'
                    : reliefRec
                    ? 'border-indigo-300 bg-indigo-50/50'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="leading-tight tabular-nums-strict">
                  <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 block">
                    {showMonth ? `${monthNum}/${dayNum}` : dayNum}
                  </span>
                  <span
                    className={`text-[10.5px] sm:text-[11px] font-bold block ${
                      d.isHoliday || d.dayOfWeek === 0
                        ? 'text-rose-600'
                        : d.dayOfWeek === 6
                        ? 'text-blue-600'
                        : 'text-slate-600'
                    }`}
                  >
                    {DOW_LABELS[d.dayOfWeek]}
                  </span>
                </div>

                <div className="my-1 w-full flex flex-col items-center gap-0.5">
                  {leaveRec ? (
                    <span className="w-full max-w-[38px] py-0.5 rounded-md text-[10px] font-extrabold bg-rose-600 text-white leading-tight truncate">
                      {formatShortLeave(leaveRec.sub_type)}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center justify-center w-full max-w-[36px] py-1 rounded-lg text-xs font-extrabold border leading-none ${getExcelBadgeStyle(
                        code
                      )}`}
                    >
                      {code}
                    </span>
                  )}
                  {reliefRec && (
                    <span className="w-full max-w-[38px] py-0.5 rounded text-[9.5px] font-extrabold bg-indigo-600 text-white leading-none truncate">
                      +{reliefRec.relief_shift}대
                    </span>
                  )}
                </div>

                <span className="text-[10px] text-slate-500 truncate font-semibold hidden sm:block max-w-full">
                  {shift?.badge || (code === 'X' ? '휴무' : shift?.unit || '')}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
