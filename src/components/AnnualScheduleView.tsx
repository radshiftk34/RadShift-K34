import React, { useState, useEffect, useMemo } from 'react';
import {
  master2027Data,
  getAnonymizedName,
  getExcelBadgeStyle,
} from '../data/master2027Data';
import { master2026Data } from '../data/master2026Data';
import {
  Download,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Printer,
  CheckCircle2,
  TrendingUp,
  Clock,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';

import {
  SlotMemberData,
  DEFAULT_SLOT_MEMBERS,
} from '../data/slotMembersData';
import { DaySchedule, ShiftCode } from '../engine/types';
import { WorkRecord } from '../engine/reliefEngine';
import { UserRole } from '../services/supabaseClient';
import { isHoliday, getHolidayName } from '../engine/holidays';
import { buildDynamicMasterMonths } from '../engine/dynamicScheduleService';
import { maskSensitiveLeaveSubType } from '../utils/privacy';
import {
  loadPersistedViewState,
  savePersistedViewState,
} from '../utils/viewStatePersistence';

interface AnnualScheduleViewProps {
  schedule?: DaySchedule[];
  anonymize: boolean;
  onExportExcel: () => void;
  initialYear?: number;
  onYearChange?: (year: number) => void;
  slotMembers?: SlotMemberData[];
  overrides?: Record<string, ShiftCode>;
  workRecords?: WorkRecord[];
  currentRole?: UserRole;
  currentUserSlotNo?: number;
}

export const AnnualScheduleView: React.FC<AnnualScheduleViewProps> = ({
  schedule = [],
  anonymize,
  onExportExcel,
  initialYear = 2026,
  onYearChange,
  slotMembers = DEFAULT_SLOT_MEMBERS,
  overrides = {},
  workRecords = [],
  currentRole = 'L3_ADMIN',
  currentUserSlotNo,
}) => {
  const [selectedYear, setSelectedYear] = useState<2026 | 2027>(() =>
    initialYear === 2027 ? 2027 : 2026
  );

  useEffect(() => {
    if (initialYear === 2026 || initialYear === 2027) {
      setSelectedYear(initialYear);
    }
  }, [initialYear]);

  const [selectedMonthTab, setSelectedMonthTab] = useState<number | 'ALL'>(() => {
    const saved = loadPersistedViewState().annualMonthTab;
    if (saved === 'ALL' || (typeof saved === 'number' && saved >= 1 && saved <= 12)) {
      return saved;
    }
    return 'ALL';
  });

  useEffect(() => {
    savePersistedViewState({ annualMonthTab: selectedMonthTab });
  }, [selectedMonthTab]);
  const [showComparison, setShowComparison] = useState<boolean>(true);
  const [showCredit, setShowCredit] = useState<boolean>(true);
  const [showTimeline, setShowTimeline] = useState<boolean>(true);
  const [showLegendMobile, setShowLegendMobile] = useState<boolean>(false);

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

  const getReliefChipText = (relief: WorkRecord, ownUnit: string) => {
    const ownUnitNo = ownUnit === '3' || ownUnit === '3호기' ? 3 : 4;
    const targetUnitNo = relief.unit_no === 3 || relief.unit_no === 4 ? relief.unit_no : ownUnitNo;
    const isCrossUnit = relief.same_unit_match === false || targetUnitNo !== ownUnitNo;
    const shift = relief.relief_shift || '대';
    return isCrossUnit ? `${targetUnitNo}${shift}대` : `${shift}대`;
  };

  const handleYearToggle = (targetYear: 2026 | 2027) => {
    setSelectedYear(targetYear);
    if (onYearChange) {
      onYearChange(targetYear);
    }
  };

  const fallbackData = selectedYear === 2026 ? master2026Data : master2027Data;

  // Dynamically generated master months from schedule SSOT
  const dynamicMonths = useMemo(() => {
    if (schedule && schedule.length > 0) {
      return buildDynamicMasterMonths(schedule, selectedYear, slotMembers, overrides);
    }
    return null;
  }, [schedule, selectedYear, slotMembers, overrides]);

  const currentMonths = useMemo(() => {
    if (dynamicMonths && dynamicMonths.length > 0) {
      return dynamicMonths;
    }
    return fallbackData.months;
  }, [dynamicMonths, fallbackData]);

  const isYearConfigured = useMemo(() => {
    if (!currentMonths || currentMonths.length === 0) return false;
    return currentMonths.some((m) =>
      m.members && m.members.length > 0 && m.members.some((mem) => mem.shifts && mem.shifts.length > 0)
    );
  }, [currentMonths]);

  const isMonthConfigured = (m: any) => {
    if (!m.members || m.members.length === 0) return false;
    return m.members.some((mem: any) => mem.shifts && mem.shifts.length > 0);
  };

  const currentData = useMemo(() => {
    return {
      ...fallbackData,
      months: currentMonths as any,
    };
  }, [fallbackData, currentMonths]);

  const displayedMonths: any[] =
    selectedMonthTab === 'ALL'
      ? currentMonths
      : currentMonths.filter((m: any) => m.month === selectedMonthTab);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* 1. Unified Clean Header Card (Matching MonthlyMatrix UI) */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-sm border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-extrabold bg-teal-100 text-teal-900 border border-teal-300 flex items-center space-x-1 shrink-0">
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>연간 엑셀 양식</span>
              </span>
              <span className="text-xs text-slate-600 font-bold">
                고리 3,4호기 HP 교대근무 84일 9칸 원형 큐 ({selectedYear}년도)
              </span>
            </div>
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-slate-950 mt-1">
              {currentData.title}
            </h1>
          </div>

          {/* Action Buttons & Year Selector */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => handleYearToggle(2026)}
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-extrabold transition-all whitespace-nowrap ${
                  selectedYear === 2026
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-200'
                }`}
              >
                2026년 (9인)
              </button>
              <button
                type="button"
                onClick={() => handleYearToggle(2027)}
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-extrabold transition-all whitespace-nowrap ${
                  selectedYear === 2027
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-slate-200'
                }`}
              >
                2027년 (9인)
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center space-x-1.5 min-h-[38px] px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-extrabold rounded-xl border border-slate-300 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>인쇄</span>
            </button>
            <button
              type="button"
              onClick={onExportExcel}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center space-x-1.5 min-h-[38px] px-3.5 sm:px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl shadow-sm transition-all"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>엑셀(.xlsx) 다운로드</span>
            </button>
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

      {/* High-Contrast Color Legend Bar (Identical to MonthlyMatrix) */}
      <div
        className={`${
          showLegendMobile ? 'flex' : 'hidden sm:flex'
        } bg-white px-3.5 sm:px-4 py-2.5 rounded-2xl border border-slate-200 flex-wrap items-center gap-2 text-xs shadow-sm`}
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

      {/* Month Navigation Pills (horizontally scrollable without shrinking on mobile) */}
      <div className="bg-white p-2.5 sm:p-3 rounded-2xl shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center space-x-1.5 sm:space-x-2 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
          {/* Year Step Buttons */}
          <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => handleYearToggle(Math.max(2026, selectedYear - 1) as 2026 | 2027)}
              disabled={selectedYear <= 2026}
              className="p-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="이전 연도 (2026년)"
              aria-label="이전 연도"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-black text-slate-800 px-1.5 whitespace-nowrap">
              {selectedYear}년
            </span>
            <button
              type="button"
              onClick={() => handleYearToggle(Math.min(2027, selectedYear + 1) as 2026 | 2027)}
              disabled={selectedYear >= 2027}
              className="p-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              title="다음 연도 (2027년)"
              aria-label="다음 연도"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-4 w-px bg-slate-300 mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => setSelectedMonthTab('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              selectedMonthTab === 'ALL'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            전체(1~12월)
          </button>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
            <button
              type="button"
              key={m}
              onClick={() => setSelectedMonthTab(m)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                selectedMonthTab === m
                  ? selectedYear === 2026
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'bg-brand-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {m}월
            </button>
          ))}
        </div>

        <div className="text-[11px] sm:text-xs text-slate-500 font-medium shrink-0">
          {selectedMonthTab === 'ALL'
            ? `${selectedYear}년 전체 12개월 매트릭스`
            : `${selectedYear}년 ${selectedMonthTab}월 단독 보기`}
        </div>
      </div>

      {/* 2. Monthly Matrix Tables (Stacked) */}
      {!isYearConfigured ? (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-10 text-center space-y-3 my-6 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto border border-amber-200">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-extrabold text-amber-950">
            근무자 설정 미완료 안내
          </h3>
          <p className="text-sm font-bold text-amber-800">
            해당 월 또는 해당 년도는 근무자 설정이 완료되지 않았습니다. 관리자에게 근무자 설정 완료를 요청해주세요
          </p>
          <p className="text-xs text-amber-600">
            [인원·근무 관리] 메뉴에서 슬롯별 근무 인원 배정 및 84일 교대 순환 설정을 완료해야 근무표가 정상적으로 표시됩니다.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {displayedMonths.map((m) => {
            if (!isMonthConfigured(m)) {
              return (
                <div
                  key={m.month}
                  className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center space-y-2"
                >
                  <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto" />
                  <p className="text-sm font-bold text-amber-800">
                    해당 월 또는 해당 년도는 근무자 설정이 완료되지 않았습니다. 관리자에게 근무자 설정 완료를 요청해주세요
                  </p>
                </div>
              );
            }

            return (
              <div
                key={m.month}
                className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden"
              >
              {/* Month Header Banner */}
              <div className="bg-slate-100 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span
                    className={`w-8 h-8 rounded-lg text-white font-extrabold flex items-center justify-center text-sm shadow-xs ${
                      selectedYear === 2026 ? 'bg-teal-600' : 'bg-brand-600'
                    }`}
                  >
                    {m.month}
                  </span>
                  <span className="font-bold text-slate-800 text-base">
                    {selectedYear}년 {m.month}월 교대근무표
                  </span>
                  <span className="text-xs text-slate-500 font-medium">
                    ({m.days.length}일)
                  </span>
                </div>
                {m.remark && (
                  <div className="text-xs text-amber-900 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 max-w-xl truncate hidden lg:block font-medium">
                    {m.remark.split('\n')[0]}
                  </div>
                )}
              </div>

              {/* Table Container (Unified with MonthlyMatrix Design) */}
              <div
                className="overflow-x-auto touch-pan-x-y matrix-scrollbar"
                role="region"
                tabIndex={0}
                aria-label={`${selectedYear}년 ${m.month}월 교대근무표`}
              >
                <table className="w-full text-xs border-separate border-spacing-0 table-auto tabular-nums-strict">
                  <thead>
                    {/* Row 1: Day numbers */}
                    <tr className="bg-teal-50 text-slate-900">
                      <th className="sticky left-0 z-20 bg-teal-100 px-2.5 sm:px-3 py-2 text-left font-extrabold text-xs sm:text-[13px] min-w-[104px] sm:min-w-[140px] whitespace-nowrap border-r border-b border-slate-300 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.16)]">
                        호기 / 성명
                      </th>
                      {m.days.map((dayNum: number, idx: number) => {
                        const monthStr = String(m.month).padStart(2, '0');
                        const dayStr = String(dayNum).padStart(2, '0');
                        const dateStr = `${selectedYear}-${monthStr}-${dayStr}`;
                        const isHol = isHoliday(dateStr);
                        const holName = getHolidayName(dateStr);
                        const dow = m.dows[idx] || '';
                        const isSunday = dow === '일';
                        const isSaturday = dow === '토';
                        return (
                          <th
                            key={dayNum}
                            title={holName || undefined}
                            className={`px-1 py-1.5 text-center font-extrabold min-w-[32px] border-r border-b border-slate-300 ${
                              isHol || isSunday
                                ? 'bg-rose-100 text-rose-800'
                                : isSaturday
                                ? 'bg-blue-100 text-blue-800'
                                : 'text-slate-900'
                            }`}
                          >
                            <span className="text-xs sm:text-[13px]">{dayNum}</span>
                          </th>
                        );
                      })}
                      <th className="px-3 py-2 text-left font-extrabold text-xs bg-teal-100 text-slate-900 border-l border-b border-slate-300 min-w-[160px] w-auto">
                        비 고
                      </th>
                    </tr>

                    {/* Row 2: Days of Week */}
                    <tr className="bg-teal-50/90 text-slate-700">
                      <th className="sticky left-0 z-20 bg-teal-50 px-2.5 sm:px-3 py-1 text-left font-bold text-[11px] text-slate-700 whitespace-nowrap border-r border-b-2 border-slate-300 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.16)]">
                        84일 주기
                      </th>
                      {m.dows.map((dow: string, idx: number) => {
                        const dayNum = m.days[idx];
                        const monthStr = String(m.month).padStart(2, '0');
                        const dayStr = String(dayNum).padStart(2, '0');
                        const dateStr = `${selectedYear}-${monthStr}-${dayStr}`;
                        const isHol = isHoliday(dateStr);
                        const holName = getHolidayName(dateStr);
                        const isSunday = dow === '일';
                        const isSaturday = dow === '토';
                        return (
                          <th
                            key={idx}
                            title={holName || undefined}
                            className={`px-1 py-1 text-center font-extrabold text-[11px] border-r border-b-2 border-slate-300 ${
                              isHol || isSunday
                                ? 'text-rose-700 bg-rose-50'
                                : isSaturday
                                ? 'text-blue-700 bg-blue-50'
                                : 'text-slate-700 bg-slate-50'
                            }`}
                          >
                            {dow}
                          </th>
                        );
                      })}
                      <th className="px-3 py-1 text-left font-bold text-[11px] bg-teal-50 text-slate-700 border-l border-b-2 border-slate-300">
                        운영 특이사항
                      </th>
                    </tr>
                  </thead>

                  {/* Body: Members (Unified with MonthlyMatrix Unit Divider, Zebra & Double-Badge) */}
                  <tbody className="bg-white">
                    {(() => {
                      const visibleMembers = m.members.filter(
                        (mem: any) => !(selectedYear === 2027 && mem.name.includes('지원'))
                      );
                      return visibleMembers.map((mem: any, memIdx: number) => {
                        const prevMem = memIdx > 0 ? visibleMembers[memIdx - 1] : null;
                        const isUnitBoundary = prevMem !== null && prevMem.unit !== mem.unit;
                        const isZebra = memIdx % 2 === 1;
                        const resolvedMemberName = mem.name;

                        const unitLabel =
                          mem.unitLabel ||
                          (mem.unit === '3'
                            ? '3호기'
                            : mem.unit === '4'
                            ? '4호기'
                            : mem.unit === '지원'
                            ? '지원'
                            : `${mem.unit}호기`);

                        const isUnit3 = mem.unit === '3' || mem.unit === '3호기';
                        const isUnit4 = mem.unit === '4' || mem.unit === '4호기';
                        const isSupport = mem.unit === '지원';
                        const shortUnit = isUnit3 ? '3U' : isUnit4 ? '4U' : '지원';

                        const unitBadgeStyle = isUnit3
                          ? 'bg-blue-100 text-blue-900 border-blue-300'
                          : isUnit4
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                          : isSupport
                          ? 'bg-purple-100 text-purple-900 border-purple-300'
                          : 'bg-slate-100 text-slate-700 border-slate-300';

                        const displayName = getAnonymizedName(resolvedMemberName, anonymize);
                        const lookupSlotNo = mem.originalSlotNo || mem.slotNo;

                        return (
                          <tr
                            key={`${resolvedMemberName}_${mem.unit}_${memIdx}`}
                            className={`group transition-colors ${
                              isZebra ? 'bg-slate-50/45' : 'bg-white'
                            } hover:bg-brand-50/40`}
                          >
                            {/* Combined Sticky Unit / Name Cell (Matching MonthlyMatrix) */}
                            <td
                              className={`sticky left-0 z-10 px-2.5 sm:px-3 py-1.5 border-r border-b border-slate-200 shadow-[3px_0_8px_-3px_rgba(15,23,42,0.12)] whitespace-nowrap ${
                                isUnitBoundary ? 'border-t-2 border-t-slate-400' : ''
                              } ${isZebra ? 'bg-slate-50' : 'bg-white'} group-hover:bg-brand-50`}
                            >
                              <div className="flex items-center space-x-1.5 sm:space-x-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold border shrink-0 ${unitBadgeStyle}`}
                                >
                                  <span className="sm:hidden">{shortUnit}</span>
                                  <span className="hidden sm:inline">{unitLabel}</span>
                                </span>
                                <span className="font-extrabold text-slate-950 text-[13px] tracking-tight">
                                  {displayName}
                                </span>
                                {mem.slotNo && (
                                  <span className="hidden sm:inline text-[11px] text-slate-500 font-bold">
                                    S{mem.slotNo}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Shifts (Matching MonthlyMatrix Double-Badge & Strikethrough) */}
                            {mem.shifts.map((codeItem: any, sIdx: number) => {
                              const code = typeof codeItem === 'string' ? codeItem : codeItem?.code || '-';
                              const originalCode =
                                typeof codeItem === 'object' && codeItem?.originalCode
                                  ? String(codeItem.originalCode)
                                  : code;
                              const dayNum = m.days[sIdx];
                              const dateStr =
                                typeof codeItem === 'object' && codeItem?.dateStr
                                  ? codeItem.dateStr
                                  : `${selectedYear}-${String(m.month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                              const badgeStyle = getExcelBadgeStyle(code);
                              const dow = m.dows[sIdx];
                              const isHol = isHoliday(dateStr);
                              const isWeekendOrHol = dow === '일' || dow === '토' || isHol;

                              const cellRec = lookupSlotNo
                                ? workRecordMap[`${dateStr}_${lookupSlotNo}`]
                                : undefined;
                              const leaveRec = cellRec?.leave;
                              const reliefRec = cellRec?.relief;
                              const safeLeaveSub = leaveRec
                                ? maskSensitiveLeaveSubType(leaveRec.sub_type, {
                                    isAdmin: currentRole === 'L3_ADMIN',
                                    isOwnRecord: Boolean(currentUserSlotNo && lookupSlotNo === currentUserSlotNo),
                                    forceMask: anonymize,
                                  })
                                : '';
                              const shortLeaveLabel = leaveRec
                                ? safeLeaveSub === '휴가(비공개)'
                                  ? '휴가'
                                  : formatShortLeave(safeLeaveSub)
                                : '';
                              const origCodeForLeave =
                                originalCode && originalCode !== '연차'
                                  ? originalCode
                                  : leaveRec?.own_scheduled_shift || code;
                              const isManualLeaveOnly = !leaveRec && code === '연차';
                              const reliefChip = reliefRec
                                ? getReliefChipText(reliefRec, mem.unit)
                                : '';

                              return (
                                <td
                                  key={sIdx}
                                  className={`px-0.5 py-1 text-center align-middle border-b border-r border-slate-200 ${
                                    isUnitBoundary ? 'border-t-2 border-t-slate-400' : ''
                                  } ${
                                    leaveRec || isManualLeaveOnly
                                      ? 'bg-rose-50/80'
                                      : reliefRec
                                      ? 'bg-indigo-50/65'
                                      : isWeekendOrHol
                                      ? 'bg-slate-100/50'
                                      : ''
                                  }`}
                                >
                                  {leaveRec && reliefRec ? (
                                    <div className="inline-flex flex-col items-center justify-center gap-0.5 leading-none">
                                      <span className="px-1 py-0.5 rounded bg-rose-600 text-white font-extrabold text-[9.5px] leading-none">
                                        {shortLeaveLabel}
                                      </span>
                                      <span className="px-1 py-0.5 rounded bg-indigo-600 text-white font-extrabold text-[9.5px] leading-none">
                                        +{reliefChip}
                                      </span>
                                    </div>
                                  ) : leaveRec || isManualLeaveOnly ? (
                                    <div
                                      className="inline-flex flex-col items-center justify-center gap-0.5 leading-none"
                                      title={`${dateStr} ${displayName}: ${leaveRec ? safeLeaveSub : '연차'} (기존 ${origCodeForLeave})`}
                                    >
                                      {origCodeForLeave && origCodeForLeave !== '연차' && (
                                        <span className="text-[9.5px] text-slate-500 line-through font-bold leading-none">
                                          {origCodeForLeave}
                                        </span>
                                      )}
                                      <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white font-extrabold text-[10px] leading-none shadow-sm">
                                        {leaveRec ? shortLeaveLabel : '연차'}
                                      </span>
                                    </div>
                                  ) : reliefRec && originalCode === 'X' ? (
                                    <span className="inline-flex items-center justify-center min-w-[28px] min-h-[24px] px-1 rounded-lg font-extrabold bg-indigo-600 text-white border border-indigo-700 text-[10.5px] leading-none shadow-sm">
                                      {reliefChip}
                                    </span>
                                  ) : reliefRec ? (
                                    <div className="inline-flex flex-col items-center justify-center gap-0.5 leading-none">
                                      <span
                                        className={`inline-flex items-center justify-center min-w-[22px] px-0.5 py-0.5 rounded border text-[10px] font-extrabold leading-none ${badgeStyle}`}
                                      >
                                        {originalCode}
                                      </span>
                                      <span className="px-1 py-0.5 rounded bg-indigo-600 text-white font-extrabold text-[9.5px] leading-none">
                                        +{reliefChip}
                                      </span>
                                    </div>
                                  ) : code && code !== '-' ? (
                                    <span
                                      className={`inline-flex items-center justify-center min-w-[26px] min-h-[24px] px-1 rounded-md text-[11px] font-extrabold border leading-none ${badgeStyle}`}
                                    >
                                      {code}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center justify-center min-w-[26px] min-h-[24px] text-slate-300 text-[10px]">
                                      -
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            {/* Remark: Rowspanned for the entire month */}
                            {memIdx === 0 && (
                              <td
                                rowSpan={visibleMembers.length}
                                className="px-3 py-2 text-left text-[11px] text-slate-700 align-top border-l border-b border-slate-300 bg-amber-50/35"
                              >
                                {m.remark ? (
                                  <div className="space-y-1 text-amber-950 font-medium leading-relaxed">
                                    {m.remark
                                      .split('\n')
                                      .filter(Boolean)
                                      .map((line: string, lIdx: number) => (
                                        <div key={lIdx} className="leading-tight">
                                          {line}
                                        </div>
                                      ))}
                                  </div>
                                ) : (
                                  <span className="text-slate-300">-</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* 3. Bottom Comparison & Settlement Tables (L3 Admin Only) */}
      {currentRole === 'L3_ADMIN' && (
      <div className="space-y-6 pt-4">
        {/* Section 1: Annual Statistics & Comparison */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div
            onClick={() => setShowComparison((v) => !v)}
            className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
          >
            <div className="flex items-center space-x-2">
              <TrendingUp className="w-5 h-5 text-brand-600" />
              <h2 className="font-extrabold text-slate-900 text-base">
                {selectedYear === 2026
                  ? '2026년도 고리3,4호기 HP 9인 연간 근무일수 및 근무유형 통계'
                  : '2026년 9인 체제 vs 2027년 확정 시나리오 HP 근무일수 비교표'}
              </h2>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                  selectedYear === 2026
                    ? 'bg-teal-100 text-teal-800'
                    : 'bg-brand-100 text-brand-800'
                }`}
              >
                {selectedYear === 2026 ? '시트 2 (9인 통계)' : '시트 2 (비교표)'}
              </span>
            </div>
            {showComparison ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
          </div>

          {showComparison && (
            <div className="p-5 space-y-5">
              {/* Summary KPI Cards */}
              {selectedYear === 2026 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-teal-50 border border-teal-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-teal-700">
                      연간 개인 평균 근무일 / 휴무일
                    </div>
                    <div className="text-2xl font-black text-teal-950 mt-1">
                      243.3일 / 121.7일
                    </div>
                    <p className="text-xs text-teal-600 mt-1">
                      정확히 2/3 근무 · 1/3 휴무 황금비율
                    </p>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-emerald-700">
                      9인 간 연간 근무일 편차
                    </div>
                    <div className="text-2xl font-black text-emerald-950 mt-1">
                      최대 1일 편차
                    </div>
                    <p className="text-xs text-emerald-600 mt-1">
                      243일 ~ 244일 (전원 균등 부하 실현)
                    </p>
                  </div>
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-blue-700">
                      365일 안전 제약 준수율
                    </div>
                    <div className="text-2xl font-black text-blue-950 mt-1">
                      오류 0건 · 최대 3연속
                    </div>
                    <p className="text-xs text-blue-600 mt-1">
                      전원 역순환(N→D) 0건 · 365일 100% 커버
                    </p>
                  </div>
                  <div className="bg-purple-50 border border-purple-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-purple-700">
                      통상 Day 18회전 일정
                    </div>
                    <div className="text-2xl font-black text-purple-950 mt-1">
                      18회전 100% 가동
                    </div>
                    <p className="text-xs text-purple-600 mt-1">
                      21일 주기 순환 · 84일 호기 이동 완비
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-blue-700">
                      8명 유지인원 평균 근무일
                    </div>
                    <div className="text-2xl font-black text-blue-950 mt-1">
                      243.4일 → 244.0일
                    </div>
                    <p className="text-xs text-blue-600 mt-1">
                      연간 평균 +0.6일 차이 (사실상 동일)
                    </p>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-emerald-700">
                      2027년 최대 근무일 편차
                    </div>
                    <div className="text-2xl font-black text-emerald-950 mt-1">
                      최대 3일 편차
                    </div>
                    <p className="text-xs text-emerald-600 mt-1">
                      243일 ~ 246일 (편차 3일 이내 달성)
                    </p>
                  </div>
                  <div className="bg-purple-50 border border-purple-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-purple-700">
                      방안부 일근 지원 투입 (1/4~3/7)
                    </div>
                    <div className="text-2xl font-black text-purple-950 mt-1">
                      42일 출근 / 21일 OFF
                    </div>
                    <p className="text-xs text-purple-600 mt-1">
                      직접 29일 + 대체스왑 10일 + 일근 3일
                    </p>
                  </div>
                  <div className="bg-teal-50 border border-teal-200 rounded-xl p-4">
                    <div className="text-xs font-bold text-teal-700">
                      2027년 안전 제약 준수율
                    </div>
                    <div className="text-2xl font-black text-teal-950 mt-1">
                      오류 0건 · 최대 3연속
                    </div>
                    <p className="text-xs text-teal-600 mt-1">
                      전원 역순환(N→D) 0건 · 365일 100% 커버
                    </p>
                  </div>
                </div>
              )}

              {/* Detail Table */}
              {selectedYear === 2026 ? (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">HP 요원 (고정순번)</th>
                        <th className="px-2 py-2 text-center font-bold text-teal-900 bg-teal-50/50">
                          총 근무일
                        </th>
                        <th className="px-2 py-2 text-center text-slate-600">총 휴무(X)</th>
                        <th className="px-2 py-2 text-center text-blue-700">자체 주간(D)</th>
                        <th className="px-2 py-2 text-center text-amber-700">3호기 지원(3D)</th>
                        <th className="px-2 py-2 text-center text-orange-700">4호기 지원(4D)</th>
                        <th className="px-2 py-2 text-center text-amber-800">오후(A)</th>
                        <th className="px-2 py-2 text-center text-purple-800">야간(N)</th>
                        <th className="px-2 py-2 text-center font-bold text-slate-800">
                          최대 연속근무
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {master2026Data.comparisonTable.slice(5).map((row, rIdx) => {
                        const isTotal = row[0]?.includes('합계');
                        return (
                          <tr
                            key={rIdx}
                            className={
                              isTotal
                                ? 'bg-slate-100 font-extrabold text-slate-900'
                                : 'hover:bg-slate-50'
                            }
                          >
                            <td className="px-3 py-2 font-bold">{row[0]}</td>
                            <td className="px-2 py-2 text-center font-extrabold text-teal-900 bg-teal-50/30">
                              {row[1]}일
                            </td>
                            <td className="px-2 py-2 text-center font-medium text-slate-600">
                              {row[2]}일
                            </td>
                            <td className="px-2 py-2 text-center text-blue-700 font-semibold">
                              {row[3]}일
                            </td>
                            <td className="px-2 py-2 text-center text-amber-700 font-semibold">
                              {row[4]}일
                            </td>
                            <td className="px-2 py-2 text-center text-orange-700 font-semibold">
                              {row[5]}일
                            </td>
                            <td className="px-2 py-2 text-center text-amber-800 font-semibold">
                              {row[6]}일
                            </td>
                            <td className="px-2 py-2 text-center text-purple-800 font-semibold">
                              {row[7]}일
                            </td>
                            <td className="px-2 py-2 text-center font-bold text-slate-800">
                              {row[8] || '3'}일
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-100 text-slate-700 font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">HP 요원 (고정순번)</th>
                        <th className="px-3 py-2 text-left">구분 / 변동사항</th>
                        <th className="px-2 py-2 text-center bg-blue-50/50">2026 총근무</th>
                        <th className="px-2 py-2 text-center bg-blue-50/50">2026 휴무</th>
                        <th className="px-2 py-2 text-center bg-blue-50/50">2026 주간</th>
                        <th className="px-2 py-2 text-center bg-blue-50/50">2026 오후·야간</th>
                        <th className="px-2 py-2 text-center bg-emerald-50/50 font-bold text-emerald-900">
                          2027 총근무
                        </th>
                        <th className="px-2 py-2 text-center bg-emerald-50/50 font-bold text-emerald-900">
                          2027 휴무
                        </th>
                        <th className="px-2 py-2 text-center bg-emerald-50/50">2027 주간</th>
                        <th className="px-2 py-2 text-center bg-emerald-50/50">2027 오후·야간</th>
                        <th className="px-2 py-2 text-center font-bold text-slate-800">
                          근무일 증감
                        </th>
                        <th className="px-2 py-2 text-center font-bold text-slate-800">
                          최대연속
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 bg-white">
                      {master2027Data.comparisonTable.slice(5).map((row, rIdx) => {
                        const isAverage = row[0]?.includes('평균');
                        const isTotal = row[0]?.includes('합계');
                        const rowStyle = isAverage
                          ? 'bg-amber-50/70 font-bold text-amber-950'
                          : isTotal
                          ? 'bg-slate-100 font-extrabold text-slate-900'
                          : 'hover:bg-slate-50';

                        return (
                          <tr key={rIdx} className={rowStyle}>
                            <td className="px-3 py-2 font-bold">{row[0]}</td>
                            <td className="px-3 py-2 text-slate-600">{row[1]}</td>
                            <td className="px-2 py-2 text-center bg-blue-50/20">{row[2]}</td>
                            <td className="px-2 py-2 text-center bg-blue-50/20">{row[3]}</td>
                            <td className="px-2 py-2 text-center bg-blue-50/20">{row[4]}</td>
                            <td className="px-2 py-2 text-center bg-blue-50/20">{row[5]}</td>
                            <td className="px-2 py-2 text-center bg-emerald-50/30 font-bold text-emerald-900">
                              {row[6]}
                            </td>
                            <td className="px-2 py-2 text-center bg-emerald-50/30 font-bold text-emerald-900">
                              {row[7]}
                            </td>
                            <td className="px-2 py-2 text-center bg-emerald-50/30">{row[8]}</td>
                            <td className="px-2 py-2 text-center bg-emerald-50/30">{row[9]}</td>
                            <td className="px-2 py-2 text-center font-bold text-brand-700">
                              {row[10] ? `${Number(row[10]) > 0 ? '+' : ''}${row[10]}` : '-'}
                            </td>
                            <td className="px-2 py-2 text-center font-bold text-slate-700">
                              {row[11] || '3'}일
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section 2: 8+1 Credit Settlement & Bang-an-bu results (2027 ONLY) */}
        {selectedYear === 2027 && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div
              onClick={() => setShowCredit((v) => !v)}
              className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
            >
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <h2 className="font-extrabold text-slate-900 text-base">
                  2027년 8+1 체제 구간(1/1~3/7) 대체휴무 크레딧 정산 및 방안부 지원 실적
                </h2>
                <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-800">
                  시트 3 (정산)
                </span>
              </div>
              {showCredit ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </div>

            {showCredit && (
              <div className="p-5 space-y-6">
                {/* Part 1: Credit settlement table */}
                <div>
                  <h3 className="text-xs font-bold text-slate-800 mb-2 flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>
                      1. HP 8인 휴일 Phase-11 투입 및 평일 대체휴무 스왑 정산 (1/1~3/7)
                    </span>
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-100 text-slate-700 font-bold">
                        <tr>
                          <th className="px-3 py-2 text-left">HP 요원</th>
                          <th className="px-3 py-2 text-left">구간 배치 호기</th>
                          <th className="px-2 py-2 text-center text-blue-700">휴일 투입(+1)</th>
                          <th className="px-2 py-2 text-center text-amber-700">평일 보상(-1)</th>
                          <th className="px-2 py-2 text-center text-purple-700 font-bold">
                            잔여 크레딧
                          </th>
                          <th className="px-2 py-2 text-center">구간 총근무</th>
                          <th className="px-2 py-2 text-center">구간 휴무</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {master2027Data.creditTable.slice(4, 13).map((row, idx) => {
                          const isTotal = row[0]?.includes('합계');
                          return (
                            <tr
                              key={idx}
                              className={
                                isTotal
                                  ? 'bg-slate-100 font-extrabold text-slate-900'
                                  : 'hover:bg-slate-50'
                              }
                            >
                              <td className="px-3 py-2 font-bold">{row[0]}</td>
                              <td className="px-3 py-2 text-slate-600">{row[1]}</td>
                              <td className="px-2 py-2 text-center font-semibold text-blue-700">
                                {row[2]}회
                              </td>
                              <td className="px-2 py-2 text-center font-semibold text-amber-700">
                                {row[3]}회
                              </td>
                              <td className="px-2 py-2 text-center font-bold text-purple-800">
                                {row[4] ? `${row[4]}회` : '0회'}
                              </td>
                              <td className="px-2 py-2 text-center font-medium">{row[5]}일</td>
                              <td className="px-2 py-2 text-center font-medium">{row[6]}일</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Part 2: Bang-an-bu support results */}
                <div>
                  <h3 className="text-xs font-bold text-slate-800 mb-2 flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-purple-500" />
                    <span>2. 방안부 지원조 근무 실적 (1/4~3/7, 총 63일)</span>
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-100 text-slate-700 font-bold">
                        <tr>
                          <th className="px-3 py-2 text-left">근무 유형</th>
                          <th className="px-3 py-2 text-center">일수(일)</th>
                          <th className="px-3 py-2 text-center">비중(%)</th>
                          <th className="px-3 py-2 text-left">비고</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {master2027Data.creditTable.slice(17, 24).map((row, idx) => {
                          const isTotal = row[0]?.includes('합계');
                          const pct = row[2]
                            ? `${(parseFloat(row[2]) * 100).toFixed(1)}%`
                            : '-';
                          return (
                            <tr
                              key={idx}
                              className={
                                isTotal
                                  ? 'bg-purple-50 font-extrabold text-purple-950'
                                  : 'hover:bg-slate-50'
                              }
                            >
                              <td className="px-3 py-2 font-bold">{row[0]}</td>
                              <td className="px-3 py-2 text-center font-extrabold text-brand-700">
                                {row[1]}일
                              </td>
                              <td className="px-3 py-2 text-center font-semibold text-slate-600">
                                {pct}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{row[3]}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Section 3: Float Day Timeline & 84-day rotation */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div
            onClick={() => setShowTimeline((v) => !v)}
            className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-100 transition-colors"
          >
            <div className="flex items-center space-x-2">
              <Clock className="w-5 h-5 text-indigo-600" />
              <h2 className="font-extrabold text-slate-900 text-base">
                {selectedYear === 2026
                  ? master2026Data.timelineTable[0][0]
                  : master2027Data.timelineTable[0][0]}
              </h2>
              <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-800">
                {selectedYear === 2026 ? '시트 3 (18회전 타임라인)' : '시트 4 (15회차 타임라인)'}
              </span>
            </div>
            {showTimeline ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
          </div>

          {showTimeline && (
            <div className="p-5">
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="px-2 py-2 text-center w-14">회차</th>
                      <th className="px-3 py-2 text-left">통상 Day 담당자</th>
                      <th className="px-2 py-2 text-center">시작일</th>
                      <th className="px-2 py-2 text-center">종료일</th>
                      <th className="px-2 py-2 text-center">일수</th>
                      <th className="px-3 py-2 text-left">차기 진입자</th>
                      <th className="px-4 py-2 text-left">
                        {selectedYear === 2026
                          ? '일요일 경계 조정 및 84일 호기 이동'
                          : '전환 규칙 및 84일 호기 이동'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {currentData.timelineTable.slice(2).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 transition-colors">
                        <td className="px-2 py-2 text-center font-extrabold">
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">
                            {row[0]}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-900">{row[1]}</td>
                        <td className="px-2 py-2 text-center font-mono text-slate-600">{row[2]}</td>
                        <td className="px-2 py-2 text-center font-mono text-slate-600">{row[3]}</td>
                        <td className="px-2 py-2 text-center font-bold text-indigo-700">{row[4]}일</td>
                        <td className="px-3 py-2 font-semibold text-slate-700">{row[5]}</td>
                        <td className="px-4 py-2 text-slate-700 leading-relaxed">{row[6]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
