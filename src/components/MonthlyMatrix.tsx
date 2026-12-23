import React, { useState, useMemo, useEffect, useRef } from 'react';
import { DaySchedule, ShiftCode } from '../engine/types';
import { UserRole } from '../services/supabaseClient';
import { validateProposedCellChange, ValidationResult } from '../engine/constraintValidator';
import {
  getAnonymizedName,
  getExcelBadgeStyle,
} from '../data/master2027Data';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Edit3,
  RefreshCw,
  X,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Calendar,
  CalendarDays,
  Table2,
  Sparkles,
  Info,
  Layers,
} from 'lucide-react';

import {
  SlotMemberData,
  DEFAULT_SLOT_MEMBERS,
} from '../data/slotMembersData';

import { buildDynamicMasterMonths, buildOperationalRemark } from '../engine/dynamicScheduleService';
import { WorkRecord } from '../engine/reliefEngine';
import { maskSensitiveLeaveSubType } from '../utils/privacy';
import { CalendarSyncModal } from './CalendarSyncModal';
import { buildGoogleCalendarSingleEventUrl } from '../utils/icsExport';
import {
  loadPersistedViewState,
  savePersistedViewState,
  isValidDateStr,
} from '../utils/viewStatePersistence';

interface MonthlyMatrixProps {
  schedule: DaySchedule[];
  year: number;
  currentRole: UserRole;
  currentUserSlotNo?: number;
  currentUserName?: string | null;
  anonymize: boolean;
  overrides: Record<string, ShiftCode>;
  onApplyOverride: (key: string, newCode: ShiftCode, note?: string) => void;
  onResetOverrides: () => void;
  onYearChange?: (year: number) => void;
  onOpenAnnualView?: () => void;
  slotMembers?: SlotMemberData[];
  workRecords?: WorkRecord[];
}

export const MonthlyMatrix: React.FC<MonthlyMatrixProps> = ({
  schedule,
  year,
  currentRole,
  currentUserSlotNo,
  currentUserName,
  anonymize,
  overrides,
  onApplyOverride,
  onResetOverrides,
  onYearChange,
  onOpenAnnualView,
  slotMembers = DEFAULT_SLOT_MEMBERS,
  workRecords = [],
}) => {
  // Current real-world date for "Today" highlighting
  const today = useMemo(() => new Date(), []);
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();
  const todayDateStr = `${todayYear}-${String(todayMonth).padStart(2, '0')}-${String(todayDay).padStart(2, '0')}`;

  const persisted = useMemo(() => loadPersistedViewState(), []);

  // Default to last viewed month, or today's month if viewing that year, otherwise month 1
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    if (persisted.matrixMonth && persisted.matrixMonth >= 1 && persisted.matrixMonth <= 12) {
      return persisted.matrixMonth;
    }
    if (year === todayYear) return todayMonth;
    return 1;
  });

  // View mode: restore last viewed mode, or mobile->'calendar' / desktop->'table'
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>(() => {
    if (persisted.matrixViewMode === 'table' || persisted.matrixViewMode === 'calendar') {
      return persisted.matrixViewMode;
    }
    return typeof window !== 'undefined' && window.innerWidth < 768 ? 'calendar' : 'table';
  });
  // Table readability density: restore last preference or default to 'comfortable'
  const [tableDensity, setTableDensity] = useState<'comfortable' | 'compact'>(() =>
    persisted.matrixDensity === 'compact' ? 'compact' : 'comfortable'
  );
  const [showLegendMobile, setShowLegendMobile] = useState<boolean>(false);
  const [isCalendarSyncOpen, setIsCalendarSyncOpen] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    () => persisted.matrixSelectedMemberId || ''
  );
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() =>
    isValidDateStr(persisted.matrixSelectedDate) ? persisted.matrixSelectedDate : todayDateStr
  );

  // Touch-friendly cell inspection sheet (works on mobile & desktop for all roles)
  const [inspectedCell, setInspectedCell] = useState<{
    dateStr: string;
    dayOfWeek: number;
    holidayName?: string;
    slotNo?: number;
    unitLabel: string;
    memberName: string;
    code: string;
    originalCode?: string;
    isOverridden: boolean;
    leave?: WorkRecord;
    relief?: WorkRecord;
  } | null>(null);

  // Ref to today's column header to auto-scroll into center view on load
  const todayHeaderRef = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (
      viewMode === 'table' &&
      year === todayYear &&
      selectedMonth === todayMonth &&
      todayHeaderRef.current
    ) {
      const timer = setTimeout(() => {
        todayHeaderRef.current?.scrollIntoView({
          behavior: 'smooth',
          inline: 'center',
          block: 'nearest',
        });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [selectedMonth, year, todayYear, todayMonth, viewMode, tableDensity]);

  const [unitFilter, setUnitFilter] = useState<'ALL' | '3U' | '4U' | 'SUPPORT'>(() => {
    if (
      persisted.matrixUnitFilter === 'ALL' ||
      persisted.matrixUnitFilter === '3U' ||
      persisted.matrixUnitFilter === '4U' ||
      persisted.matrixUnitFilter === 'SUPPORT'
    ) {
      return persisted.matrixUnitFilter;
    }
    return 'ALL';
  });

  // Persist MonthlyMatrix view state for seamless refresh restoration
  useEffect(() => {
    savePersistedViewState({
      matrixMonth: selectedMonth,
      matrixViewMode: viewMode,
      matrixDensity: tableDensity,
      matrixUnitFilter: unitFilter,
      matrixSelectedMemberId: selectedMemberId,
      matrixSelectedDate: selectedCalendarDate,
    });
  }, [selectedMonth, viewMode, tableDensity, unitFilter, selectedMemberId, selectedCalendarDate]);

  // Editing state for Admin Palette Modal
  const [editingCell, setEditingCell] = useState<{
    dateStr: string;
    slotNo: number;
    currentCode: ShiftCode;
    tentativeCode: ShiftCode;
    memberName: string;
    note: string;
  } | null>(null);

  const monthStr = String(selectedMonth).padStart(2, '0');
  const monthPrefix = `${year}-${monthStr}`;
  const monthDays = useMemo(
    () => schedule.filter((d) => d.dateStr.startsWith(monthPrefix)),
    [schedule, monthPrefix]
  );

  // Sync selectedCalendarDate when month/year changes
  useEffect(() => {
    if (monthDays.length === 0) return;
    if (!selectedCalendarDate.startsWith(monthPrefix)) {
      if (monthDays.some((d) => d.dateStr === todayDateStr)) {
        setSelectedCalendarDate(todayDateStr);
      } else {
        setSelectedCalendarDate(monthDays[0].dateStr);
      }
    }
  }, [monthDays, monthPrefix, selectedCalendarDate, todayDateStr]);

  // Index workRecords (LEAVE / RELIEF) by `${date}_${slotNo}` for Double-Badge cell rendering
  const workRecordMap = useMemo(() => {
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

  const describeShiftCode = (code: string) => {
    switch (code.trim()) {
      case 'D':
        return '주간 근무 (08:00~16:00)';
      case 'A':
        return '오후 근무 (16:00~24:00)';
      case 'N':
      case '3N':
        return '야간 근무 (00:00~08:00)';
      case '3D':
      case '3D*':
        return '3호기 통상 Day (08:00~16:00)';
      case '4D':
      case '4D*':
        return '4호기 통상 Day (08:00~16:00)';
      case '일근':
        return '방안부 일근 지원';
      case 'X':
        return '휴무 (비번)';
      case '연차':
        return '연차 휴가';
      case '대근':
        return '대근/특근';
      default:
        return code || '미배정';
    }
  };

  // Resolve actual target unit number for cross-unit relief badges (handles both own-unit & target-unit JSON conventions)
  const getReliefDisplayMeta = (reliefRec: WorkRecord, rowUnit: '3호기' | '4호기' | '지원') => {
    const ownUnitNum = rowUnit === '3호기' ? 3 : rowUnit === '4호기' ? 4 : null;
    const isCrossUnit =
      (ownUnitNum !== null && reliefRec.unit_no !== ownUnitNum) ||
      reliefRec.same_unit_match === false;
    const targetUnitNo =
      isCrossUnit && ownUnitNum !== null && reliefRec.unit_no === ownUnitNum
        ? ownUnitNum === 3
          ? 4
          : 3
        : reliefRec.unit_no;
    return {
      isCrossUnit,
      targetUnitNo,
      chipText: `${isCrossUnit ? `${targetUnitNo}` : ''}${reliefRec.relief_shift || ''}대`,
    };
  };

  // Jump to Today handler
  const handleJumpToToday = () => {
    if (onYearChange && year !== todayYear) {
      onYearChange(todayYear);
    }
    setSelectedMonth(todayMonth);
    setSelectedCalendarDate(todayDateStr);
  };

  const isCurrentMonthToday = year === todayYear && selectedMonth === todayMonth;

  // Real-time Constraint Validator for Admin Edit
  const validation: ValidationResult = useMemo(() => {
    if (!editingCell) return { isValid: true, hardViolations: [], softWarnings: [] };
    return validateProposedCellChange(
      schedule,
      editingCell.dateStr,
      editingCell.slotNo,
      editingCell.tentativeCode,
      overrides
    );
  }, [schedule, editingCell, overrides]);

  const handleCommitEdit = () => {
    if (!editingCell) return;
    if (!validation.isValid) {
      alert('Hard 제약조건(역순환, 일일 커버리지 부족)을 위반하여 저장할 수 없습니다.');
      return;
    }
    const key = `${editingCell.dateStr}_${editingCell.slotNo}`;
    onApplyOverride(key, editingCell.tentativeCode, editingCell.note);
    setEditingCell(null);
  };

  const overrideCount = Object.keys(overrides).length;

  /**
   * Dynamic Member Rows for the Month
   * Groups members by Unit (3호기, 4호기, 방안부지원)
   */
  interface DisplayRow {
    id: string;
    unit: '3호기' | '4호기' | '지원';
    unitLabel: string;
    name: string;
    slotNo?: number;
    originalSlotNo?: number;
    shifts: { dateStr: string; code: string; originalCode?: string; isOverridden: boolean; slotNo?: number }[];
    dCount: number;
    aCount: number;
    nCount: number;
    totalWork: number;
  }

  const dynamicRows: DisplayRow[] = useMemo(() => {
    const dynamicMonths = buildDynamicMasterMonths(schedule, year, slotMembers, overrides);
    const currMonthData = dynamicMonths.find((m) => m.month === selectedMonth);
    if (!currMonthData) return [];

    return currMonthData.members.map((mem, idx) => ({
      id: `${mem.name}_S${mem.slotNo}_${mem.unit}_${idx}`,
      unit: mem.unit === '3' ? '3호기' : '4호기',
      unitLabel: mem.unitLabel,
      name: mem.name,
      slotNo: mem.slotNo,
      originalSlotNo: mem.originalSlotNo ?? mem.slotNo,
      shifts: mem.shifts as any,
      dCount: mem.dCount,
      aCount: mem.aCount,
      nCount: mem.nCount,
      totalWork: mem.totalWork,
    }));
  }, [schedule, year, selectedMonth, slotMembers, overrides]);

  const currentMonthRemark = useMemo(
    () => buildOperationalRemark(schedule, year, selectedMonth, slotMembers),
    [schedule, year, selectedMonth, slotMembers]
  );

  // Filtered rows
  const filteredRows = useMemo(() => {
    if (unitFilter === 'ALL') return dynamicRows;
    if (unitFilter === '3U') return dynamicRows.filter((r) => r.unit === '3호기');
    if (unitFilter === '4U') return dynamicRows.filter((r) => r.unit === '4호기');
    if (unitFilter === 'SUPPORT') {
      return dynamicRows.filter(
        (r) =>
          r.unit === '지원' ||
          r.name.includes('지원') ||
          r.shifts.some((s) => s.code.includes('3D') || s.code.includes('4D'))
      );
    }
    return dynamicRows;
  }, [dynamicRows, unitFilter]);

  // Merge split rows belonging to the same person (e.g. 2027-03 이재겸 or 2027-04 임원택 unit move) into ONE Personal Calendar entry
  const calendarMembers: DisplayRow[] = useMemo(() => {
    const map = new Map<string, DisplayRow>();
    for (const row of filteredRows) {
      const personKey = `${row.name.trim()}__${row.originalSlotNo ?? row.slotNo ?? row.id}`;
      const existing = map.get(personKey);
      if (!existing) {
        map.set(personKey, {
          ...row,
          id: personKey,
          shifts: row.shifts.map((s) => ({ ...s })),
        });
      } else {
        const shiftByDate = new Map(existing.shifts.map((s) => [s.dateStr, s]));
        for (const s of row.shifts) {
          const prev = shiftByDate.get(s.dateStr);
          if (!prev || prev.code === '-' || prev.code === '') {
            shiftByDate.set(s.dateStr, { ...s });
          }
        }
        const mergedShifts = Array.from(shiftByDate.values()).sort((a, b) =>
          a.dateStr.localeCompare(b.dateStr)
        );
        let dCount = 0;
        let aCount = 0;
        let nCount = 0;
        for (const s of mergedShifts) {
          if (['D', '3D', '4D', '3D*', '4D*', '일근'].includes(s.code)) dCount++;
          else if (s.code === 'A') aCount++;
          else if (['N', '3N'].includes(s.code)) nCount++;
        }
        map.set(personKey, {
          ...existing,
          unitLabel:
            existing.unitLabel !== row.unitLabel
              ? `${existing.unitLabel}→${row.unitLabel}`
              : existing.unitLabel,
          shifts: mergedShifts,
          dCount,
          aCount,
          nCount,
          totalWork: dCount + aCount + nCount,
        });
      }
    }
    return Array.from(map.values());
  }, [filteredRows]);

  const findLoggedInCalendarMember = (list: DisplayRow[]): DisplayRow | undefined => {
    const cleanName = currentUserName?.trim();
    if (cleanName) {
      const byName = list.find((r) => r.name.trim() === cleanName);
      if (byName) return byName;
    }
    if (currentUserSlotNo) {
      const byBaseSlot = list.find((r) => r.originalSlotNo === currentUserSlotNo);
      if (byBaseSlot) return byBaseSlot;
      const byDisplaySlot = list.find((r) => r.slotNo === currentUserSlotNo);
      if (byDisplaySlot) return byDisplaySlot;
    }
    return undefined;
  };

  // Auto-select logged-in user whenever auth identity resolves (unless user manually picked someone)
  const hasManualMemberSelectionRef = useRef(false);
  useEffect(() => {
    if (hasManualMemberSelectionRef.current) return;
    const ownRow = findLoggedInCalendarMember(calendarMembers);
    if (ownRow && ownRow.id !== selectedMemberId) {
      setSelectedMemberId(ownRow.id);
    }
  }, [calendarMembers, currentUserSlotNo, currentUserName]);

  // Keep selectedMemberId valid for Personal Calendar view (auto-select logged-in user first)
  const activeCalendarMember = useMemo(() => {
    if (calendarMembers.length === 0) return null;
    const existing = calendarMembers.find((r) => r.id === selectedMemberId);
    if (existing) return existing;
    const ownRow = findLoggedInCalendarMember(calendarMembers);
    if (ownRow) return ownRow;
    return calendarMembers[0];
  }, [calendarMembers, selectedMemberId, currentUserSlotNo, currentUserName]);

  useEffect(() => {
    if (activeCalendarMember && activeCalendarMember.id !== selectedMemberId) {
      setSelectedMemberId(activeCalendarMember.id);
    }
  }, [activeCalendarMember, selectedMemberId]);

  const handleShiftSelectedCalendarDay = (delta: number) => {
    if (monthDays.length === 0) return;
    const idx = monthDays.findIndex((d) => d.dateStr === selectedCalendarDate);
    if (idx < 0) return;
    const next = monthDays[idx + delta];
    if (next) setSelectedCalendarDate(next.dateStr);
  };

  // Build calendar grid cells (leading empty slots + days of month)
  const calendarCells = useMemo(() => {
    if (monthDays.length === 0) return [];
    const startDow = monthDays[0].dayOfWeek;
    const cells: Array<DaySchedule | null> = [];
    for (let i = 0; i < startDow; i++) {
      cells.push(null);
    }
    monthDays.forEach((d) => cells.push(d));
    return cells;
  }, [monthDays]);

  const isMonthConfigured = useMemo(() => {
    if (monthDays.length === 0 || dynamicRows.length === 0) return false;
    const hasAnyShift = dynamicRows.some((r) =>
      r.shifts.some((s) => s.code && s.code.trim() !== '' && s.code !== '-')
    );
    return hasAnyShift;
  }, [monthDays, dynamicRows]);

  const handlePrevMonth = () => {
    if (selectedMonth > 1) {
      setSelectedMonth((m) => m - 1);
    } else if (year > 2026 && onYearChange) {
      onYearChange(year - 1);
      setSelectedMonth(12);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth < 12) {
      setSelectedMonth((m) => m + 1);
    } else if (year < 2027 && onYearChange) {
      onYearChange(year + 1);
      setSelectedMonth(1);
    }
  };

  const canGoPrev = selectedMonth > 1 || (year > 2026 && Boolean(onYearChange));
  const canGoNext = selectedMonth < 12 || (year < 2027 && Boolean(onYearChange));

  // Selected day's full roster (for Personal Calendar bottom detail card)
  const selectedDayInfo = useMemo(
    () => monthDays.find((d) => d.dateStr === selectedCalendarDate) || monthDays[0] || null,
    [monthDays, selectedCalendarDate]
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 1. Month Navigation & Controls Bar (Galaxy S25 360px-safe) */}
      <div className="bg-white p-3 sm:p-4 rounded-2xl shadow-sm border border-slate-200 space-y-2.5 sm:space-y-3">
        {/* Row 1: Month Nav + Jump to Today + View Mode Toggle */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
          {/* Month Prev / Title / Next + Today (fits cleanly on 1 line at 360px) */}
          <div className="flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 w-full sm:w-auto">
            <div className="flex items-center space-x-1 sm:space-x-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                disabled={!canGoPrev}
                className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] p-2 sm:p-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-colors flex items-center justify-center shrink-0"
                title={selectedMonth === 1 && year > 2026 ? `${year - 1}년 12월로 이동` : '이전 달'}
                aria-label="이전 달"
              >
                <ChevronLeft className="w-4 h-4 text-slate-700" />
              </button>

              <span className="font-extrabold text-slate-900 text-base sm:text-xl min-w-[102px] sm:min-w-[136px] text-center tracking-tight tabular-nums-strict whitespace-nowrap">
                {year}년 {selectedMonth}월
              </span>

              <button
                type="button"
                onClick={handleNextMonth}
                disabled={!canGoNext}
                className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] p-2 sm:p-1.5 rounded-xl sm:rounded-lg border border-slate-300 bg-white hover:bg-slate-50 active:bg-slate-100 disabled:opacity-30 disabled:pointer-events-none transition-colors flex items-center justify-center shrink-0"
                title={selectedMonth === 12 && year < 2027 ? `${year + 1}년 1월로 이동` : '다음 달'}
                aria-label="다음 달"
              >
                <ChevronRight className="w-4 h-4 text-slate-700" />
              </button>
            </div>

            {/* Jump to Today Button */}
            <button
              type="button"
              onClick={handleJumpToToday}
              className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-extrabold flex items-center space-x-1 sm:space-x-1.5 transition-all tabular-nums-strict shrink-0 ${
                isCurrentMonthToday
                  ? 'bg-brand-600 text-white shadow-sm ring-2 ring-brand-400/80'
                  : 'bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-300'
              }`}
              title="현재 오늘 날짜로 이동"
            >
              <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="sm:hidden">오늘 {todayMonth}/{todayDay}</span>
              <span className="hidden sm:inline">오늘 ({todayMonth}/{todayDay})</span>
              {isCurrentMonthToday && (
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
              )}
            </button>
          </div>

          {/* View Mode Switcher + Density Toggle + Desktop Quick Actions */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-between sm:justify-end">
            {/* Table vs Personal Calendar View Toggle */}
            <div
              className="grid grid-cols-2 sm:flex items-center bg-slate-100 p-1 rounded-xl text-xs sm:text-[13px] font-extrabold border border-slate-200/80 flex-1 sm:flex-initial"
              role="group"
              aria-label="보기 방식 선택"
            >
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`min-h-[40px] sm:min-h-[32px] px-2.5 sm:px-3 py-1.5 rounded-lg flex items-center justify-center space-x-1.5 transition-all whitespace-nowrap ${
                  viewMode === 'calendar'
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <CalendarDays className="w-4 h-4 shrink-0" />
                <span>개인 달력</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`min-h-[40px] sm:min-h-[32px] px-2.5 sm:px-3 py-1.5 rounded-lg flex items-center justify-center space-x-1.5 transition-all whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-700 hover:text-slate-950'
                }`}
              >
                <Table2 className="w-4 h-4 shrink-0" />
                <span>전체 표</span>
              </button>
            </div>

            {/* Density Toggle (Visible when in Matrix Table View) */}
            {viewMode === 'table' && (
              <div
                className="flex items-center bg-slate-100 p-1 rounded-xl text-xs font-extrabold border border-slate-200/80"
                role="group"
                aria-label="표 크기 선택"
              >
                <button
                  type="button"
                  onClick={() => setTableDensity('comfortable')}
                  className={`min-h-[38px] sm:min-h-[32px] px-2.5 py-1.5 rounded-lg transition-all ${
                    tableDensity === 'comfortable'
                      ? 'bg-white text-brand-700 shadow-sm ring-1 ring-brand-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="넓은 셀과 큰 글씨로 편하게 보기 (권장)"
                >
                  크게 보기
                </button>
                <button
                  type="button"
                  onClick={() => setTableDensity('compact')}
                  className={`min-h-[38px] sm:min-h-[32px] px-2.5 py-1.5 rounded-lg transition-all ${
                    tableDensity === 'compact'
                      ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="31일 전체를 한 화면에 모아 보기"
                >
                  한눈에 보기
                </button>
              </div>
            )}

            {activeCalendarMember && (
              <button
                type="button"
                onClick={() => setIsCalendarSyncOpen(true)}
                className="inline-flex items-center space-x-1.5 min-h-[38px] sm:min-h-[34px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-xl shadow-sm transition-all whitespace-nowrap"
                title="내 근무표를 구글 캘린더 / 네이버 캘린더에 등록"
              >
                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                <span>구글·네이버 캘린더</span>
              </button>
            )}

            {onOpenAnnualView && (
              <button
                type="button"
                onClick={onOpenAnnualView}
                className="hidden lg:inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold rounded-xl shadow-sm transition-all"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>연간 엑셀 양식</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Unit Filter Tabs + Status Indicators */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
          {/* Unit Filter Tabs (horizontally scrollable on narrow phones) */}
          <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl text-xs sm:text-[13px] font-extrabold text-slate-700 overflow-x-auto no-scrollbar max-w-full border border-slate-200/70">
            <button
              type="button"
              onClick={() => setUnitFilter('ALL')}
              className={`min-h-[38px] sm:min-h-[30px] px-3.5 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
                unitFilter === 'ALL' ? 'bg-white text-slate-950 shadow-sm' : 'hover:text-slate-950'
              }`}
            >
              전체
            </button>
            <button
              type="button"
              onClick={() => setUnitFilter('3U')}
              className={`min-h-[38px] sm:min-h-[30px] px-3.5 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
                unitFilter === '3U' ? 'bg-blue-600 text-white shadow-sm' : 'hover:text-blue-800'
              }`}
            >
              3호기
            </button>
            <button
              type="button"
              onClick={() => setUnitFilter('4U')}
              className={`min-h-[38px] sm:min-h-[30px] px-3.5 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
                unitFilter === '4U' ? 'bg-emerald-600 text-white shadow-sm' : 'hover:text-emerald-800'
              }`}
            >
              4호기
            </button>
            <button
              type="button"
              onClick={() => setUnitFilter('SUPPORT')}
              className={`min-h-[38px] sm:min-h-[30px] px-3.5 py-1.5 rounded-lg transition-all whitespace-nowrap shrink-0 ${
                unitFilter === 'SUPPORT' ? 'bg-purple-600 text-white shadow-sm' : 'hover:text-purple-800'
              }`}
            >
              {year === 2027 ? '지원조' : '통상Day'}
            </button>
          </div>

          {/* Right Status Badges & Mobile Legend Toggle */}
          <div className="flex items-center space-x-2">
            {overrideCount > 0 && (
              <div className="flex items-center space-x-1">
                <span className="text-xs bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-1 rounded-full font-extrabold">
                  수동 {overrideCount}건
                </span>
                {currentRole === 'L3_ADMIN' && (
                  <button
                    type="button"
                    onClick={onResetOverrides}
                    className="p-2 text-slate-500 hover:text-red-600"
                    title="수동 변경 초기화"
                    aria-label="수동 변경 초기화"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            <span className="hidden sm:inline-flex items-center space-x-1 text-xs text-slate-700 font-bold bg-slate-100 px-2.5 py-1 rounded-xl border border-slate-200">
              <Info className="w-3.5 h-3.5 text-brand-600" />
              <span>{currentRole === 'L3_ADMIN' ? '셀 클릭: 상세·수정' : '셀 클릭: 상세 보기'}</span>
            </span>

            {/* Mobile collapsible legend button */}
            <button
              type="button"
              onClick={() => setShowLegendMobile((v) => !v)}
              className="sm:hidden inline-flex items-center space-x-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-extrabold text-slate-700"
              aria-expanded={showLegendMobile}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>범례</span>
              {showLegendMobile ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* High-Contrast Color Legend Bar (Collapsible on mobile, always visible on sm+) */}
      <div
        className={`${
          showLegendMobile ? 'flex' : 'hidden sm:flex'
        } bg-white px-3.5 sm:px-4 py-2.5 rounded-2xl border border-slate-200 flex-wrap items-center gap-2 text-xs`}
      >
        <span className="text-slate-700 font-extrabold mr-1 flex items-center">
          <Sparkles className="w-3.5 h-3.5 mr-1 text-amber-500" />
          근무 범례:
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-sky-100 text-sky-900 border-sky-400">
          D 주간
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-amber-100 text-amber-950 border-amber-400">
          A 오후
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-purple-100 text-purple-950 border-purple-400">
          N 야간
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-orange-200/90 text-orange-950 border-orange-400">
          3D/4D 통상Day
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-emerald-100 text-emerald-950 border-emerald-400">
          일근 방안부
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-bold bg-slate-100 text-slate-600 border-slate-300">
          X 휴무
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-rose-600 text-white border-rose-700">
          연차·출장·교육 (휴가)
        </span>
        <span className="px-2.5 py-1 rounded-md border text-xs font-extrabold bg-indigo-600 text-white border-indigo-700">
          +D/A/N대 (대근)
        </span>
      </div>

      {/* 2. Dynamic Monthly Schedule Content */}
      {!isMonthConfigured ? (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-6 sm:p-10 text-center space-y-3 my-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto border border-amber-200">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-extrabold text-amber-950">근무자 설정 미완료 안내</h3>
          <p className="text-sm font-bold text-amber-800">
            해당 월 또는 해당 년도는 근무자 설정이 완료되지 않았습니다. 관리자에게 근무자 설정 완료를 요청해주세요
          </p>
          <p className="text-xs text-amber-600">
            [인원·근무 관리] 메뉴에서 슬롯별 근무 인원 배정 및 84일 교대 순환 설정을 완료해야 근무표가 정상적으로 표시됩니다.
          </p>
        </div>
      ) : viewMode === 'calendar' ? (
        /* ==============================================================
           MOBILE-OPTIMIZED PERSONAL CALENDAR VIEW
        ============================================================== */
        <div className="space-y-3.5">
          {/* Member Selector Horizontal Chips */}
          <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <span className="text-sm font-extrabold text-slate-900">근무자 선택</span>
                {currentUserSlotNo && (
                  <button
                    type="button"
                    onClick={() => {
                      const own = findLoggedInCalendarMember(calendarMembers);
                      if (own) {
                        hasManualMemberSelectionRef.current = false;
                        setSelectedMemberId(own.id);
                      }
                    }}
                    className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 border border-brand-200 text-[11px] font-extrabold hover:bg-brand-100"
                  >
                    내 근무
                  </button>
                )}
              </div>
              {activeCalendarMember && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold tabular-nums-strict">
                  <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 border border-sky-300">
                    D {activeCalendarMember.dCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300">
                    A {activeCalendarMember.aCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-950 border border-purple-300">
                    N {activeCalendarMember.nCount}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white">
                    총 {activeCalendarMember.totalWork}일
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              {calendarMembers.map((row) => {
                const isSelected = activeCalendarMember?.id === row.id;
                const displayName = getAnonymizedName(row.name, anonymize);
                const dotColor =
                  row.unit === '3호기'
                    ? 'bg-blue-500'
                    : row.unit === '4호기'
                    ? 'bg-emerald-500'
                    : 'bg-purple-500';
                return (
                  <button
                    type="button"
                    key={row.id}
                    onClick={() => {
                      hasManualMemberSelectionRef.current = true;
                      setSelectedMemberId(row.id);
                    }}
                    className={`flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-[13px] font-extrabold whitespace-nowrap shrink-0 border transition-all min-h-[44px] ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${dotColor}`} />
                    <span>{displayName}</span>
                    {row.slotNo && (
                      <span
                        className={`text-[11px] tabular-nums-strict ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        S{row.slotNo}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7-Column Calendar Grid for Selected Member (Galaxy S25 360px optimized) */}
          {activeCalendarMember && (
            <div className="bg-white p-2.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2">
              <div className="grid grid-cols-7 gap-1 text-center text-xs sm:text-[13px] font-extrabold pb-2 border-b border-slate-200">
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
                    return <div key={`empty-${idx}`} className="min-h-[68px] sm:min-h-[84px]" />;
                  }
                  const dayNum = parseInt(day.dateStr.slice(8), 10);
                  const shiftItem = activeCalendarMember.shifts.find((s) => s.dateStr === day.dateStr);
                  const code = shiftItem?.code || '';
                  const isToday = day.dateStr === todayDateStr;
                  const isSelectedDay = day.dateStr === selectedCalendarDate;
                  const isSun = day.dayOfWeek === 0;
                  const isSat = day.dayOfWeek === 6;
                  const isHol = day.isHoliday;
                  const badgeStyle = getExcelBadgeStyle(code);
                  const lookupSlot = activeCalendarMember.originalSlotNo ?? activeCalendarMember.slotNo;
                  const cellRec = lookupSlot
                    ? workRecordMap[`${day.dateStr}_${lookupSlot}`]
                    : undefined;
                  const reliefRec = cellRec?.relief;
                  const leaveRec = cellRec?.leave;
                  const origCodeForLeave =
                    shiftItem?.originalCode && shiftItem.originalCode !== '연차'
                      ? shiftItem.originalCode
                      : leaveRec?.own_scheduled_shift || code;
                  const isManualLeaveOnly = !leaveRec && code === '연차';
                  const safeLeaveShort = leaveRec
                    ? (() => {
                        const safe = maskSensitiveLeaveSubType(leaveRec.sub_type, {
                          isAdmin: currentRole === 'L3_ADMIN',
                          isOwnRecord: Boolean(
                            currentUserSlotNo && activeCalendarMember.slotNo === currentUserSlotNo
                          ),
                          forceMask: anonymize,
                        });
                        return safe === '휴가(비공개)' ? '휴가' : formatShortLeave(safe);
                      })()
                    : '';
                  const reliefMeta = reliefRec
                    ? getReliefDisplayMeta(reliefRec, activeCalendarMember.unit)
                    : null;

                  return (
                    <button
                      type="button"
                      key={day.dateStr}
                      onClick={() => setSelectedCalendarDate(day.dateStr)}
                      className={`min-h-[68px] sm:min-h-[86px] px-0.5 py-1.5 sm:p-2 rounded-xl border flex flex-col items-center justify-between transition-all min-w-0 ${
                        isSelectedDay
                          ? 'border-brand-600 bg-brand-50/80 ring-2 ring-brand-500/60 shadow-sm'
                          : leaveRec
                          ? 'border-rose-300 bg-rose-50/60'
                          : reliefRec
                          ? 'border-indigo-300 bg-indigo-50/50'
                          : isToday
                          ? 'border-brand-400 bg-blue-50/60'
                          : 'border-slate-200/80 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full px-0.5">
                        <span
                          className={`text-xs sm:text-sm font-extrabold leading-none tabular-nums-strict ${
                            isToday
                              ? 'px-1 py-0.5 rounded bg-brand-600 text-white'
                              : isHol || isSun
                              ? 'text-rose-600'
                              : isSat
                              ? 'text-blue-600'
                              : 'text-slate-800'
                          }`}
                        >
                          {dayNum}
                        </span>
                        {isHol && (
                          <span
                            className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-rose-500 shrink-0"
                            title={day.holidayName}
                          />
                        )}
                      </div>

                      <div className="flex flex-col items-center gap-0.5 sm:gap-1 w-full">
                        {leaveRec || isManualLeaveOnly ? (
                          <div className="flex flex-col items-center gap-0.5 w-full">
                            {origCodeForLeave && origCodeForLeave !== '연차' && (
                              <span className="text-[10px] text-slate-500 line-through font-bold leading-none">
                                {origCodeForLeave}
                              </span>
                            )}
                            <span className="w-full max-w-[38px] text-center py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold bg-rose-600 text-white leading-tight shadow-sm truncate">
                              {leaveRec ? safeLeaveShort : '연차'}
                            </span>
                          </div>
                        ) : code ? (
                          <span
                            className={`inline-flex items-center justify-center w-full max-w-[38px] sm:max-w-[44px] py-1 rounded-lg text-xs sm:text-[13px] font-extrabold border leading-none ${badgeStyle} ${
                              shiftItem?.isOverridden ? 'ring-2 ring-purple-600' : ''
                            }`}
                          >
                            {code}
                          </span>
                        ) : (
                          <span className="text-slate-300 text-xs">-</span>
                        )}
                        {reliefRec && reliefMeta && (
                          <span className="w-full max-w-[38px] text-center py-0.5 rounded-md text-[9.5px] sm:text-[11px] font-extrabold bg-indigo-600 text-white leading-tight shadow-sm truncate">
                            +{reliefMeta.chipText}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected Day Team Roster Card (Grouped by Unit with Full Leave & Relief Details) */}
          {selectedDayInfo && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleShiftSelectedCalendarDay(-1)}
                    disabled={monthDays[0]?.dateStr === selectedDayInfo.dateStr}
                    className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-30 flex items-center justify-center"
                    aria-label="이전 날짜"
                  >
                    <ChevronLeft className="w-4 h-4 text-slate-700" />
                  </button>
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tabular-nums-strict">
                      {selectedDayInfo.dateStr} ({['일', '월', '화', '수', '목', '금', '토'][selectedDayInfo.dayOfWeek]}) 전체 근무
                    </h3>
                    {selectedDayInfo.holidayName && (
                      <span className="text-xs font-extrabold text-rose-600 block">
                        공휴일 · {selectedDayInfo.holidayName}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleShiftSelectedCalendarDay(1)}
                    disabled={monthDays[monthDays.length - 1]?.dateStr === selectedDayInfo.dateStr}
                    className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-30 flex items-center justify-center"
                    aria-label="다음 날짜"
                  >
                    <ChevronRight className="w-4 h-4 text-slate-700" />
                  </button>
                </div>

                {currentRole === 'L3_ADMIN' && activeCalendarMember?.slotNo && (
                  <button
                    type="button"
                    onClick={() => {
                      const shiftItem = activeCalendarMember.shifts.find(
                        (s) => s.dateStr === selectedDayInfo.dateStr
                      );
                      if (!shiftItem?.slotNo) return;
                      setEditingCell({
                        dateStr: selectedDayInfo.dateStr,
                        slotNo: shiftItem.slotNo,
                        currentCode: shiftItem.code as ShiftCode,
                        tentativeCode: shiftItem.code as ShiftCode,
                        memberName: activeCalendarMember.name,
                        note: '관리자 수동 조정',
                      });
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-extrabold flex items-center space-x-1.5 shadow-xs"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{getAnonymizedName(activeCalendarMember.name, anonymize)} 수정</span>
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {(['3호기', '4호기'] as const).map((unitGroup) => {
                  const unitRows = dynamicRows.filter((r) => r.unit === unitGroup);
                  if (unitRows.length === 0) return null;
                  return (
                    <div key={unitGroup} className="space-y-2">
                      <div className="flex items-center space-x-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-extrabold border ${
                            unitGroup === '3호기'
                              ? 'bg-blue-100 text-blue-900 border-blue-300'
                              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          }`}
                        >
                          {unitGroup}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          {unitRows.length}명
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {unitRows.map((row) => {
                          const s = row.shifts.find((item) => item.dateStr === selectedDayInfo.dateStr);
                          const code = s?.code || '-';
                          const displayName = getAnonymizedName(row.name, anonymize);
                          const canEdit = currentRole === 'L3_ADMIN' && Boolean(s?.slotNo);
                          const isFocused = activeCalendarMember?.id === row.id;
                          const cellRec = s?.slotNo
                            ? workRecordMap[`${selectedDayInfo.dateStr}_${s.slotNo}`]
                            : undefined;
                          const leaveRec = cellRec?.leave;
                          const reliefRec = cellRec?.relief;
                          const origCodeForLeave =
                            s?.originalCode && s.originalCode !== '연차'
                              ? s.originalCode
                              : leaveRec?.own_scheduled_shift || code;
                          const isManualLeaveOnly = !leaveRec && code === '연차';
                          const safeLeave = leaveRec
                            ? maskSensitiveLeaveSubType(leaveRec.sub_type, {
                                isAdmin: currentRole === 'L3_ADMIN',
                                isOwnRecord: Boolean(currentUserSlotNo && s?.slotNo === currentUserSlotNo),
                                forceMask: anonymize,
                              })
                            : null;
                          const reliefMeta = reliefRec
                            ? getReliefDisplayMeta(reliefRec, row.unit)
                            : null;

                          return (
                            <button
                              type="button"
                              key={row.id}
                              onClick={() => {
                                setInspectedCell({
                                  dateStr: selectedDayInfo.dateStr,
                                  dayOfWeek: selectedDayInfo.dayOfWeek,
                                  holidayName: selectedDayInfo.holidayName,
                                  slotNo: s?.slotNo,
                                  unitLabel: row.unitLabel,
                                  memberName: row.name,
                                  code,
                                  originalCode: s?.originalCode,
                                  isOverridden: Boolean(s?.isOverridden),
                                  leave: leaveRec,
                                  relief: reliefRec,
                                });
                              }}
                              className={`w-full text-left px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 min-h-[52px] transition-colors ${
                                isFocused
                                  ? 'bg-brand-50/70 border-brand-300 ring-1 ring-brand-200'
                                  : leaveRec
                                  ? 'bg-rose-50/50 border-rose-200'
                                  : reliefRec
                                  ? 'bg-indigo-50/50 border-indigo-200'
                                  : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100/70'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center space-x-1.5">
                                  <span className="font-extrabold text-sm text-slate-900">
                                    {displayName}
                                  </span>
                                  {row.slotNo && (
                                    <span className="text-xs text-slate-500 font-semibold tabular-nums-strict">
                                      S{row.slotNo}
                                    </span>
                                  )}
                                  {canEdit && (
                                    <span className="text-[10px] text-purple-700 font-bold">
                                      · 탭
                                    </span>
                                  )}
                                </div>
                                {(safeLeave || reliefRec) && (
                                  <div className="text-xs text-slate-600 font-medium mt-0.5 truncate">
                                    {safeLeave && (
                                      <span className="text-rose-700 font-bold">
                                        {safeLeave}
                                        {leaveRec?.matched_counterpart && !anonymize
                                          ? ` (대근: ${leaveRec.matched_counterpart})`
                                          : ''}
                                      </span>
                                    )}
                                    {safeLeave && reliefRec && ' · '}
                                    {reliefRec && reliefMeta && (
                                      <span className="text-indigo-700 font-bold">
                                        {reliefMeta.targetUnitNo}호기 {reliefRec.relief_shift}대근
                                        {reliefRec.time_range ? ` (${reliefRec.time_range})` : ''}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {leaveRec || isManualLeaveOnly ? (
                                  <>
                                    {origCodeForLeave && origCodeForLeave !== '연차' && (
                                      <span className="text-xs text-slate-400 line-through font-bold">
                                        {origCodeForLeave}
                                      </span>
                                    )}
                                    <span className="px-2 py-1 rounded-lg text-xs font-extrabold bg-rose-600 text-white">
                                      {leaveRec
                                        ? safeLeave === '휴가(비공개)'
                                          ? '휴가'
                                          : formatShortLeave(safeLeave || leaveRec.sub_type)
                                        : '연차'}
                                    </span>
                                  </>
                                ) : (
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[38px] px-2.5 py-1 rounded-lg text-xs font-extrabold border ${getExcelBadgeStyle(
                                      code
                                    )} ${s?.isOverridden ? 'ring-2 ring-purple-600' : ''}`}
                                  >
                                    {code}
                                  </span>
                                )}
                                {reliefRec && reliefMeta && (
                                  <span className="px-2 py-1 rounded-lg text-xs font-extrabold bg-indigo-600 text-white shadow-sm">
                                    +{reliefMeta.chipText}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ==============================================================
           HIGH-READABILITY HORIZONTAL MATRIX TABLE VIEW
           (Comfortable large cells by default + optional Compact 31-day view)
        ============================================================== */
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          {/* Scroll Helper Bar */}
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 font-semibold">
            <span>
              {tableDensity === 'comfortable'
                ? '← 좌우로 스크롤해 전체 날짜 확인 · 셀을 클릭하면 상세 정보 표시 →'
                : '한눈에 보기 모드 · 셀을 클릭하면 상세 정보 표시'}
            </span>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className="sm:hidden text-brand-700 font-extrabold underline shrink-0 ml-2"
            >
              달력 보기
            </button>
          </div>

          <div
            className="overflow-x-auto max-h-[76dvh] touch-pan-x-y matrix-scrollbar"
            role="region"
            tabIndex={0}
            aria-label={`${year}년 ${selectedMonth}월 교대근무표`}
          >
            <table className="w-full text-xs border-separate border-spacing-0 table-auto tabular-nums-strict">
              <thead className="sticky top-0 z-20">
                {/* Row 1: Day numbers */}
                <tr className="bg-teal-50 text-slate-900">
                  <th className="sticky left-0 z-30 bg-teal-100 px-2.5 sm:px-3 py-2 text-left font-extrabold text-xs sm:text-[13px] min-w-[104px] sm:min-w-[144px] border-r border-b border-slate-300 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.16)] whitespace-nowrap">
                    호기 / 성명
                  </th>
                  {monthDays.map((d) => {
                    const dayNum = parseInt(d.dateStr.slice(8), 10);
                    const isToday = d.dateStr === todayDateStr;
                    const isSun = d.dayOfWeek === 0;
                    const isSat = d.dayOfWeek === 6;
                    const isHol = d.isHoliday;
                    const colWidthClass =
                      tableDensity === 'comfortable'
                        ? 'min-w-[46px] sm:min-w-[48px]'
                        : 'min-w-[34px] sm:min-w-[33px]';

                    return (
                      <th
                        key={d.dateStr}
                        ref={isToday ? todayHeaderRef : undefined}
                        title={d.holidayName || undefined}
                        className={`px-1 py-1.5 text-center border-b border-slate-300 transition-all ${colWidthClass} ${
                          isToday
                            ? 'bg-brand-600 text-white font-black border-x-2 border-t-2 border-brand-600 z-10'
                            : isHol || isSun
                            ? 'bg-rose-100 text-rose-800 font-extrabold border-r border-slate-200'
                            : isSat
                            ? 'bg-blue-100 text-blue-800 font-extrabold border-r border-slate-200'
                            : 'text-slate-900 font-extrabold border-r border-slate-200'
                        }`}
                      >
                        <div className="flex flex-col items-center justify-center">
                          {isToday ? (
                            <>
                              <span className="text-[10px] font-black bg-amber-300 text-slate-950 px-1.5 py-0.5 rounded leading-none mb-0.5">
                                오늘
                              </span>
                              <span className="text-xs sm:text-sm font-black text-white leading-tight">
                                {dayNum}
                              </span>
                            </>
                          ) : (
                            <span className="text-xs sm:text-[13px]">{dayNum}</span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                  <th className="px-3 py-2 text-center font-extrabold text-xs bg-teal-100 text-slate-900 border-l border-b border-slate-300 min-w-[124px] whitespace-nowrap">
                    월 합계 (D/A/N)
                  </th>
                </tr>

                {/* Row 2: Days of Week */}
                <tr className="bg-teal-50/90 text-slate-700">
                  <th className="sticky left-0 z-30 bg-teal-50 px-2.5 sm:px-3 py-1 text-left font-bold text-[11px] text-slate-700 border-r border-b-2 border-slate-300 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.16)] whitespace-nowrap">
                    84일 주기
                  </th>
                  {monthDays.map((d) => {
                    const isToday = d.dateStr === todayDateStr;
                    const isSun = d.dayOfWeek === 0;
                    const isSat = d.dayOfWeek === 6;
                    const isHol = d.isHoliday;
                    const dowText = ['일', '월', '화', '수', '목', '금', '토'][d.dayOfWeek];

                    return (
                      <th
                        key={`dow_${d.dateStr}`}
                        title={d.holidayName || undefined}
                        className={`px-1 py-1 text-center font-extrabold text-[11px] border-b-2 border-slate-300 ${
                          isToday
                            ? 'bg-brand-700 text-amber-200 border-x-2 border-brand-600'
                            : isHol || isSun
                            ? 'text-rose-700 bg-rose-50 border-r border-slate-200'
                            : isSat
                            ? 'text-blue-700 bg-blue-50 border-r border-slate-200'
                            : 'text-slate-700 bg-slate-50 border-r border-slate-200'
                        }`}
                      >
                        {dowText}
                      </th>
                    );
                  })}
                  <th className="px-3 py-1 text-center font-bold text-[11px] bg-teal-50 text-slate-700 border-l border-b-2 border-slate-300 min-w-[124px] whitespace-nowrap">
                    총 근무일
                  </th>
                </tr>
              </thead>

              {/* Body: Dynamic Rows with Clear Unit Dividers & Zebra Striping */}
              <tbody className="bg-white">
                {filteredRows.map((row, rowIdx) => {
                  const prevRow = rowIdx > 0 ? filteredRows[rowIdx - 1] : null;
                  const isUnitBoundary = prevRow !== null && prevRow.unit !== row.unit;
                  const isZebra = rowIdx % 2 === 1;
                  const displayName = getAnonymizedName(row.name, anonymize);
                  const unitBadgeStyle =
                    row.unit === '3호기'
                      ? 'bg-blue-100 text-blue-900 border-blue-300'
                      : row.unit === '4호기'
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-purple-100 text-purple-900 border-purple-300';
                  const shortUnit = row.unit === '3호기' ? '3U' : row.unit === '4호기' ? '4U' : '지원';
                  const isComfortable = tableDensity === 'comfortable';

                  return (
                    <tr
                      key={row.id}
                      className={`group transition-colors ${
                        isZebra ? 'bg-slate-50/70' : 'bg-white'
                      } hover:bg-brand-50/40`}
                    >
                      {/* Sticky Unit & Name Column */}
                      <td
                        className={`sticky left-0 z-10 px-2.5 sm:px-3 ${
                          isComfortable ? 'py-2.5' : 'py-1.5'
                        } font-bold text-slate-900 border-r border-b border-slate-200 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.14)] whitespace-nowrap min-w-[104px] sm:min-w-[144px] ${
                          isUnitBoundary ? 'border-t-2 border-t-slate-400' : ''
                        } ${isZebra ? 'bg-slate-50' : 'bg-white'} group-hover:bg-brand-50/60`}
                      >
                        <div className="flex items-center space-x-1.5 whitespace-nowrap">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-extrabold border ${unitBadgeStyle}`}
                          >
                            <span className="sm:hidden">{shortUnit}</span>
                            <span className="hidden sm:inline">{row.unitLabel}</span>
                          </span>
                          <span className="font-extrabold text-slate-950 text-[13px] sm:text-sm tracking-tight">
                            {displayName}
                          </span>
                          {row.slotNo && (
                            <span className="hidden sm:inline text-[11px] text-slate-500 font-bold">
                              S{row.slotNo}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Daily Shift Cells (High-Contrast Double-Badge Leave/Relief Overlay) */}
                      {row.shifts.map((s) => {
                        const dayMeta = monthDays.find((d) => d.dateStr === s.dateStr);
                        const isToday = s.dateStr === todayDateStr;
                        const isWeekendOrHol = Boolean(
                          dayMeta && (dayMeta.dayOfWeek === 0 || dayMeta.dayOfWeek === 6 || dayMeta.isHoliday)
                        );
                        const badgeStyle = getExcelBadgeStyle(s.code);
                        const cellRec = s.slotNo ? workRecordMap[`${s.dateStr}_${s.slotNo}`] : undefined;
                        const leaveRec = cellRec?.leave;
                        const reliefRec = cellRec?.relief;
                        const origCodeForLeave =
                          s.originalCode && s.originalCode !== '연차'
                            ? s.originalCode
                            : leaveRec?.own_scheduled_shift || s.code;
                        const isManualLeaveOnly = !leaveRec && s.code === '연차';
                        const safeLeaveSub = leaveRec
                          ? maskSensitiveLeaveSubType(leaveRec.sub_type, {
                              isAdmin: currentRole === 'L3_ADMIN',
                              isOwnRecord: Boolean(currentUserSlotNo && s.slotNo === currentUserSlotNo),
                              forceMask: anonymize,
                            })
                          : '';
                        const shortLeaveLabel = leaveRec
                          ? safeLeaveSub === '휴가(비공개)'
                            ? '휴가'
                            : formatShortLeave(safeLeaveSub)
                          : '';
                        const reliefMeta = reliefRec
                          ? getReliefDisplayMeta(reliefRec, row.unit)
                          : null;

                        return (
                          <td
                            key={s.dateStr}
                            onClick={() => {
                              setInspectedCell({
                                dateStr: s.dateStr,
                                dayOfWeek: dayMeta?.dayOfWeek ?? 0,
                                holidayName: dayMeta?.holidayName,
                                slotNo: s.slotNo,
                                unitLabel: row.unitLabel,
                                memberName: row.name,
                                code: s.code,
                                originalCode: s.originalCode,
                                isOverridden: s.isOverridden,
                                leave: leaveRec,
                                relief: reliefRec,
                              });
                            }}
                            className={`px-0.5 ${
                              isComfortable ? 'py-1.5' : 'py-1'
                            } text-center align-middle border-b border-slate-200 cursor-pointer transition-colors ${
                              isUnitBoundary ? 'border-t-2 border-t-slate-400' : ''
                            } ${
                              isToday
                                ? 'bg-blue-100/75 border-x-2 border-x-brand-500'
                                : leaveRec
                                ? 'bg-rose-50/80 border-r border-slate-200'
                                : reliefRec
                                ? 'bg-indigo-50/65 border-r border-slate-200'
                                : isWeekendOrHol
                                ? 'bg-slate-100/50 border-r border-slate-200'
                                : 'border-r border-slate-200'
                            } hover:bg-purple-100/70 active:bg-purple-100`}
                          >
                            {leaveRec && reliefRec && reliefMeta ? (
                              /* Same-day LEAVE + RELIEF: show BOTH clearly without hiding either */
                              <div
                                className="inline-flex flex-col items-center justify-center gap-0.5 leading-none"
                                title={`${s.dateStr} ${displayName}: ${safeLeaveSub} (기존 ${origCodeForLeave}) + ${reliefMeta.targetUnitNo}호기 ${reliefRec.relief_shift} 대근`}
                              >
                                <span
                                  className={`px-1 py-0.5 rounded bg-rose-600 text-white font-extrabold leading-none ${
                                    isComfortable ? 'text-[10.5px]' : 'text-[9.5px]'
                                  }`}
                                >
                                  {shortLeaveLabel}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded bg-indigo-600 text-white font-extrabold leading-none ${
                                    isComfortable ? 'text-[10.5px]' : 'text-[9.5px]'
                                  }`}
                                >
                                  +{reliefMeta.chipText}
                                </span>
                              </div>
                            ) : leaveRec || isManualLeaveOnly ? (
                              <div
                                className="inline-flex flex-col items-center justify-center gap-0.5 leading-none"
                                title={`${s.dateStr} ${displayName}: ${leaveRec ? safeLeaveSub : '연차'} (기존 ${origCodeForLeave})`}
                              >
                                {origCodeForLeave && origCodeForLeave !== '연차' && (
                                  <span
                                    className={`text-slate-500 line-through font-bold leading-none ${
                                      isComfortable ? 'text-[10.5px]' : 'text-[9.5px]'
                                    }`}
                                  >
                                    {origCodeForLeave}
                                  </span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-extrabold leading-none shadow-sm ${
                                    isComfortable ? 'text-[11px]' : 'text-[10px]'
                                  }`}
                                >
                                  {leaveRec ? shortLeaveLabel : '연차'}
                                </span>
                              </div>
                            ) : reliefRec && reliefMeta && s.code === 'X' ? (
                              <span
                                className={`inline-flex items-center justify-center rounded-lg font-extrabold bg-indigo-600 text-white border border-indigo-700 leading-none shadow-sm ${
                                  isComfortable
                                    ? 'min-w-[36px] min-h-[28px] px-1.5 text-xs'
                                    : 'min-w-[28px] min-h-[24px] px-1 text-[10.5px]'
                                }`}
                                title={`${s.dateStr} ${displayName}: ${reliefMeta.targetUnitNo}호기 ${reliefRec.relief_shift} 대근 (${reliefRec.time_range || ''})`}
                              >
                                {reliefMeta.chipText}
                              </span>
                            ) : reliefRec && reliefMeta ? (
                              <div
                                className="inline-flex flex-col items-center justify-center gap-0.5 leading-none"
                                title={`${s.dateStr} ${displayName}: 본인 ${s.code} + ${reliefMeta.targetUnitNo}호기 ${reliefRec.relief_shift} 대근 (16h 연근)`}
                              >
                                <span
                                  className={`inline-flex items-center justify-center rounded border leading-none ${badgeStyle} ${
                                    isComfortable
                                      ? 'min-w-[28px] px-1 py-0.5 text-[11px]'
                                      : 'min-w-[22px] px-0.5 py-0.5 text-[10px]'
                                  }`}
                                >
                                  {s.code}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded bg-indigo-600 text-white font-extrabold leading-none ${
                                    isComfortable ? 'text-[10.5px]' : 'text-[9.5px]'
                                  }`}
                                >
                                  +{reliefMeta.chipText}
                                </span>
                              </div>
                            ) : s.code ? (
                              <span
                                className={`inline-flex items-center justify-center rounded-lg border leading-none transition-transform hover:scale-105 ${badgeStyle} ${
                                  isComfortable
                                    ? 'min-w-[34px] min-h-[30px] px-1.5 text-[13px]'
                                    : 'min-w-[26px] min-h-[25px] px-1 text-[11px]'
                                } ${
                                  s.isOverridden ? 'ring-2 ring-purple-600 font-black shadow-xs' : ''
                                } ${
                                  isToday ? 'ring-2 ring-brand-600 ring-offset-1 font-black shadow-xs' : ''
                                }`}
                                title={`${s.dateStr} [${row.unitLabel}] ${displayName}: ${s.code}${
                                  s.isOverridden ? ' (수동 수정됨)' : ''
                                }${isToday ? ' [오늘]' : ''}`}
                              >
                                {s.code}
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                        );
                      })}

                      {/* Monthly Summary */}
                      <td
                        className={`px-2.5 py-1.5 text-center font-mono text-xs font-bold text-slate-700 bg-slate-50 border-l border-b border-slate-200 whitespace-nowrap min-w-[124px] ${
                          isUnitBoundary ? 'border-t-2 border-t-slate-400' : ''
                        }`}
                      >
                        <span className="text-sky-800 font-extrabold">{row.dCount}D</span>{' '}
                        <span className="text-slate-300">/</span>{' '}
                        <span className="text-amber-800 font-extrabold">{row.aCount}A</span>{' '}
                        <span className="text-slate-300">/</span>{' '}
                        <span className="text-purple-800 font-extrabold">{row.nCount}N</span>{' '}
                        <span className="text-slate-950 font-black">({row.totalWork}일)</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Monthly Operational Remark — generated live from current settings (holidays + slotMembers + engine rotation) */}
      {currentMonthRemark && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-start space-x-2.5">
            <Info className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h4 className="text-xs sm:text-[13px] font-extrabold text-amber-950">
                {year}년 {selectedMonth}월 교대근무 운영 특이사항 (비고)
              </h4>
              <div className="mt-1.5 space-y-1 text-xs sm:text-[13px] text-amber-900 leading-relaxed font-medium">
                {currentMonthRemark.split('\n').map((line, idx) => (
                  <div key={idx} className="flex items-start space-x-1.5">
                    <span className="font-bold text-amber-700">•</span>
                    <span>{line.replace(/^[○•-]\s*/, '')}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3.5. Touch-Friendly Cell Detail Sheet (All Roles — Mobile & Desktop) */}
      {inspectedCell && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 p-0 sm:p-4 backdrop-blur-sm"
          onClick={() => setInspectedCell(null)}
          role="dialog"
          aria-modal="true"
          aria-label="근무 셀 상세 정보"
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center space-x-2">
                  <span className="px-2 py-0.5 rounded-md text-xs font-extrabold bg-slate-100 text-slate-800 border border-slate-300">
                    {inspectedCell.unitLabel}
                  </span>
                  <h4 className="text-base font-extrabold text-slate-950">
                    {getAnonymizedName(inspectedCell.memberName, anonymize)}
                    {inspectedCell.slotNo ? ` (S${inspectedCell.slotNo})` : ''}
                  </h4>
                </div>
                <p className="text-xs sm:text-[13px] text-slate-600 font-semibold mt-1 tabular-nums-strict">
                  {inspectedCell.dateStr} ({['일', '월', '화', '수', '목', '금', '토'][inspectedCell.dayOfWeek]})
                  {inspectedCell.holidayName ? ` · 공휴일(${inspectedCell.holidayName})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedCell(null)}
                className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"
                aria-label="상세 창 닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5 text-sm">
              {/* Scheduled Shift */}
              {(() => {
                const regularCode =
                  inspectedCell.originalCode ||
                  inspectedCell.leave?.own_scheduled_shift ||
                  inspectedCell.code;
                return (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-slate-500 block">정규 배정 근무</span>
                      <span className="text-sm font-extrabold text-slate-900">
                        {describeShiftCode(regularCode)}
                      </span>
                    </div>
                    <span
                      className={`px-3 py-1.5 rounded-lg text-sm font-extrabold border ${getExcelBadgeStyle(
                        regularCode
                      )}`}
                    >
                      {regularCode || '-'}
                    </span>
                  </div>
                );
              })()}

              {/* Leave Info */}
              {inspectedCell.leave && (() => {
                const safeSub = maskSensitiveLeaveSubType(inspectedCell.leave.sub_type, {
                  isAdmin: currentRole === 'L3_ADMIN',
                  isOwnRecord: Boolean(
                    currentUserSlotNo && inspectedCell.slotNo === currentUserSlotNo
                  ),
                  forceMask: anonymize,
                });
                return (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-rose-800">휴가 / 결원 내역</span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-xs font-extrabold">
                        {safeSub}
                      </span>
                    </div>
                    {inspectedCell.leave.matched_counterpart && (
                      <p className="text-xs text-rose-900 font-semibold">
                        대근 투입자:{' '}
                        <strong>
                          {anonymize ? '동료 HP' : inspectedCell.leave.matched_counterpart}
                        </strong>
                        {inspectedCell.leave.same_unit_match !== null &&
                          inspectedCell.leave.same_unit_match !== undefined && (
                            <span className="ml-1.5 text-[11px] font-bold">
                              ({inspectedCell.leave.same_unit_match ? '동일호기' : '타호기'})
                            </span>
                          )}
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Relief Info */}
              {inspectedCell.relief && (() => {
                const ownUnit: '3호기' | '4호기' | '지원' =
                  inspectedCell.unitLabel.includes('3')
                    ? '3호기'
                    : inspectedCell.unitLabel.includes('4')
                    ? '4호기'
                    : '지원';
                const reliefMeta = getReliefDisplayMeta(inspectedCell.relief, ownUnit);
                return (
                  <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-300 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-indigo-900">대근 / 특근 투입</span>
                      <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-xs font-extrabold">
                        {reliefMeta.targetUnitNo}호기 {inspectedCell.relief.relief_shift} 대근
                      </span>
                    </div>
                    {inspectedCell.relief.time_range && (
                      <p className="text-xs text-indigo-950 font-semibold tabular-nums-strict">
                        근무 시간: <strong>{inspectedCell.relief.time_range}</strong>
                      </p>
                    )}
                    {inspectedCell.relief.matched_counterpart && (
                      <p className="text-xs text-indigo-950 font-semibold">
                        결원 대상자:{' '}
                        <strong>
                          {anonymize ? '동료 HP' : inspectedCell.relief.matched_counterpart}
                        </strong>
                        {inspectedCell.relief.same_unit_match !== null &&
                          inspectedCell.relief.same_unit_match !== undefined && (
                            <span className="ml-1.5 text-[11px] font-bold">
                              ({inspectedCell.relief.same_unit_match ? '동일호기' : '타호기'})
                            </span>
                          )}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-2 pt-2 border-t border-slate-200">
              <a
                href={buildGoogleCalendarSingleEventUrl(
                  inspectedCell.dateStr,
                  inspectedCell.originalCode || inspectedCell.code,
                  getAnonymizedName(inspectedCell.memberName, anonymize),
                  inspectedCell.unitLabel,
                  inspectedCell.leave?.sub_type
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-extrabold inline-flex items-center justify-center space-x-1.5"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>구글 캘린더에 이 일정 추가</span>
              </a>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectedCell(null)}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs sm:text-[13px] font-extrabold"
              >
                닫기
              </button>
              {currentRole === 'L3_ADMIN' && inspectedCell.slotNo && (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectedCell;
                    setInspectedCell(null);
                    setEditingCell({
                      dateStr: target.dateStr,
                      slotNo: target.slotNo!,
                      currentCode: target.code as ShiftCode,
                      tentativeCode: target.code as ShiftCode,
                      memberName: target.memberName,
                      note: '관리자 수동 조정',
                    });
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs sm:text-[13px] font-extrabold flex items-center justify-center space-x-1.5 shadow-sm"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>근무 코드 수정 (L3)</span>
                </button>
              )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Google & Naver Calendar Export Modal */}
      {activeCalendarMember && (
        <CalendarSyncModal
          isOpen={isCalendarSyncOpen}
          onClose={() => setIsCalendarSyncOpen(false)}
          schedule={schedule}
          slotNo={activeCalendarMember.originalSlotNo ?? activeCalendarMember.slotNo ?? 1}
          memberName={getAnonymizedName(activeCalendarMember.name, anonymize)}
          year={year}
          month={selectedMonth}
          overrides={overrides}
          workRecords={workRecords}
        />
      )}

      {/* 4. Admin 2-Layer Editing Palette Modal (Bottom Sheet on Mobile) */}
      {editingCell && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4 backdrop-blur-sm"
          onClick={() => setEditingCell(null)}
          role="dialog"
          aria-modal="true"
          aria-label="근무표 2-Layer 팔레트 수정"
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <Edit3 className="w-4 h-4 text-purple-600" />
                  근무표 2-Layer 팔레트 수정
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingCell.dateStr} | Slot {editingCell.slotNo} (
                  {getAnonymizedName(editingCell.memberName, anonymize)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                aria-label="닫기"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Code Selector */}
            <div>
              <span className="text-xs font-bold text-slate-700 block mb-2">
                변경할 근무 코드 선택:
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {(['D', 'A', 'N', 'X', '3D', '4D', '3N', '연차', '대근'] as ShiftCode[]).map(
                  (code) => (
                    <button
                      type="button"
                      key={code}
                      onClick={() =>
                        setEditingCell((prev) =>
                          prev ? { ...prev, tentativeCode: code } : null
                        )
                      }
                      className={`min-h-[44px] py-2 rounded-xl font-black text-xs border transition-all ${getExcelBadgeStyle(
                        code
                      )} ${
                        editingCell.tentativeCode === code
                          ? 'ring-2 ring-purple-600 scale-105 shadow-sm'
                          : ''
                      }`}
                    >
                      {code}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Guardrail Violations */}
            {!validation.isValid && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
                <div className="font-bold flex items-center gap-1">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  Hard 제약조건 위반 (반영 차단):
                </div>
                <ul className="list-disc list-inside text-[11px] space-y-0.5">
                  {validation.hardViolations.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              </div>
            )}

            {validation.isValid && validation.softWarnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                <div className="font-bold flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Soft 제약조건 경고:
                </div>
                <ul className="list-disc list-inside text-[11px] space-y-0.5">
                  {validation.softWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {validation.isValid && validation.softWarnings.length === 0 && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>모든 규칙 준수 (커버리지 오류 0건, 역순환 0건)</span>
              </div>
            )}

            {/* Audit Note */}
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                수정 사유 (감사 로그 기록):
              </label>
              <input
                type="text"
                value={editingCell.note}
                onChange={(e) =>
                  setEditingCell((prev) =>
                    prev ? { ...prev, note: e.target.value } : null
                  )
                }
                placeholder="예: 긴급 병가로 인한 대근 스왑"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm sm:text-xs font-medium"
              />
            </div>

            <div className="pt-2 border-t flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs text-slate-600 hover:bg-slate-100 rounded-xl font-bold"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleCommitEdit}
                disabled={!validation.isValid}
                className="min-h-[44px] sm:min-h-0 px-5 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl disabled:opacity-40 disabled:pointer-events-none shadow-sm"
              >
                근무표 반영
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
