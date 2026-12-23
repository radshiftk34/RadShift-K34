import React, { useMemo, useState } from 'react';
import { DaySchedule, ShiftCode } from '../engine/types';
import { WorkRecord } from '../engine/reliefEngine';
import {
  buildPersonalCalendarEvents,
  exportPersonalICalendar,
} from '../utils/icsExport';
import {
  Calendar,
  Download,
  ExternalLink,
  X,
  CheckCircle2,
  Bell,
  Smartphone,
} from 'lucide-react';

interface CalendarSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  schedule: DaySchedule[];
  slotNo: number;
  memberName: string;
  year: number;
  month?: number; // 1~12
  overrides?: Record<string, ShiftCode>;
  workRecords?: WorkRecord[];
}

export const CalendarSyncModal: React.FC<CalendarSyncModalProps> = ({
  isOpen,
  onClose,
  schedule,
  slotNo,
  memberName,
  year,
  month,
  overrides = {},
  workRecords = [],
}) => {
  const defaultMonth = month || new Date().getMonth() + 1;
  const [rangeMode, setRangeMode] = useState<'month' | 'quarter' | 'year'>('month');
  const [includeOffDays, setIncludeOffDays] = useState<boolean>(false);
  const [includeAlarm, setIncludeAlarm] = useState<boolean>(true);
  const [downloadedMessage, setDownloadedMessage] = useState<string | null>(null);

  const dateRange = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    if (rangeMode === 'year') {
      return {
        startDate: `${year}-01-01`,
        endDate: `${year}-12-31`,
        label: `${year}년 전체`,
        suffix: `${year}년`,
      };
    }
    if (rangeMode === 'quarter') {
      const start = new Date(Date.UTC(year, defaultMonth - 1, 1));
      const end = new Date(Date.UTC(year, defaultMonth + 2, 0));
      const startDate = start.toISOString().slice(0, 10);
      const endDate = end.toISOString().slice(0, 10);
      return {
        startDate,
        endDate,
        label: `${year}년 ${defaultMonth}월부터 3개월`,
        suffix: `${year}${pad(defaultMonth)}_3M`,
      };
    }
    const lastDay = new Date(Date.UTC(year, defaultMonth, 0)).getUTCDate();
    return {
      startDate: `${year}-${pad(defaultMonth)}-01`,
      endDate: `${year}-${pad(defaultMonth)}-${pad(lastDay)}`,
      label: `${year}년 ${defaultMonth}월`,
      suffix: `${year}${pad(defaultMonth)}`,
    };
  }, [rangeMode, year, defaultMonth]);

  const previewEvents = useMemo(
    () =>
      buildPersonalCalendarEvents(schedule, slotNo, memberName, {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        overrides,
        workRecords,
        includeOffDays,
        includeAlarm,
      }),
    [schedule, slotNo, memberName, dateRange, overrides, workRecords, includeOffDays, includeAlarm]
  );

  const counts = useMemo(() => {
    let work = 0;
    let leave = 0;
    let relief = 0;
    let off = 0;
    for (const ev of previewEvents) {
      if (ev.kind === 'WORK') work++;
      else if (ev.kind === 'LEAVE') leave++;
      else if (ev.kind === 'RELIEF') relief++;
      else off++;
    }
    return { work, leave, relief, off, total: previewEvents.length };
  }, [previewEvents]);

  if (!isOpen) return null;

  const handleDownloadIcs = (targetLabel: string) => {
    const count = exportPersonalICalendar(
      schedule,
      slotNo,
      memberName,
      {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        overrides,
        workRecords,
        includeOffDays,
        includeAlarm,
      },
      dateRange.suffix
    );
    setDownloadedMessage(
      `${targetLabel}용 일정 파일(${dateRange.label} · ${count}건)이 다운로드되었습니다!`
    );
    setTimeout(() => setDownloadedMessage(null), 6000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="구글 · 네이버 캘린더 일정 등록"
    >
      <div
        className="max-w-lg w-full bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-md shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-950">
                구글 · 네이버 캘린더에 내 근무표 등록
              </h3>
              <p className="text-xs text-slate-600 font-semibold mt-0.5">
                대상: <strong className="text-brand-700">{memberName}</strong> (Slot {slotNo}) · KST(한국표준시) 자동 보정
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Range Selector */}
        <div className="space-y-2">
          <span className="text-xs font-extrabold text-slate-800 block">1. 등록할 기간 선택</span>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'month', label: `${year}년 ${defaultMonth}월` },
                { id: 'quarter', label: '향후 3개월' },
                { id: 'year', label: `${year}년 전체` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRangeMode(opt.id)}
                className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-extrabold border transition-all ${
                  rangeMode === opt.id
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Options + Live Preview Count */}
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center space-x-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAlarm}
                onChange={(e) => setIncludeAlarm(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-brand-600"
              />
              <span className="inline-flex items-center gap-1">
                <Bell className="w-3.5 h-3.5 text-amber-500" />
                출근 1시간 전 알림 포함
              </span>
            </label>
            <label className="inline-flex items-center space-x-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeOffDays}
                onChange={(e) => setIncludeOffDays(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-brand-600"
              />
              <span>휴무(X) 종일 일정 포함</span>
            </label>
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-1.5 tabular-nums-strict">
            <span className="font-extrabold text-slate-900">
              추출 일정 총 {counts.total}건:
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold">
              근무 {counts.work}
            </span>
            {counts.leave > 0 && (
              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 font-bold">
                휴가·출장 {counts.leave}
              </span>
            )}
            {counts.relief > 0 && (
              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
                대근 {counts.relief}
              </span>
            )}
            {counts.off > 0 && (
              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">
                휴무 {counts.off}
              </span>
            )}
          </div>
        </div>

        {downloadedMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-extrabold flex items-start space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{downloadedMessage}</span>
          </div>
        )}

        {/* Platform 1: Google Calendar */}
        <div className="p-4 rounded-2xl border border-blue-200 bg-blue-50/50 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="font-extrabold text-sm text-blue-950 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
              <span>구글 캘린더 (Google Calendar)</span>
            </div>
            <span className="text-[11px] font-bold text-blue-700">PC · 안드로이드 · iOS 동기화</span>
          </div>
          <p className="text-xs text-blue-900/90 leading-relaxed">
            ① 아래 <strong>.ics 파일 다운로드</strong> 후 ② <strong>구글 가져오기 열기</strong>에서{' '}
            <strong>[컴퓨터에서 파일 선택] → [가져오기]</strong>를 누르면 한 번에 등록됩니다.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDownloadIcs('구글 캘린더')}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center space-x-1.5 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>1. .ics 파일 다운로드</span>
            </button>
            <a
              href="https://calendar.google.com/calendar/u/0/r/settings/export"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-blue-100 text-blue-800 border border-blue-300 text-xs font-extrabold flex items-center justify-center space-x-1.5"
            >
              <ExternalLink className="w-4 h-4" />
              <span>2. 구글 가져오기 열기</span>
            </a>
          </div>
        </div>

        {/* Platform 2: Naver Calendar */}
        <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="font-extrabold text-sm text-emerald-950 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
              <span>네이버 캘린더 (Naver Calendar)</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-700">네이버 앱 자동 연동</span>
          </div>
          <p className="text-xs text-emerald-900/90 leading-relaxed">
            ① <strong>.ics 파일 다운로드</strong> 후 ② <strong>네이버 캘린더</strong> 좌측 하단{' '}
            <strong>[환경설정(⚙) → 일정 가져오기]</strong>에서 다운로드한 파일을 선택하면 일괄 등록됩니다.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDownloadIcs('네이버 캘린더')}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center justify-center space-x-1.5 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>1. .ics 파일 다운로드</span>
            </button>
            <a
              href="https://calendar.naver.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-extrabold flex items-center justify-center space-x-1.5"
            >
              <ExternalLink className="w-4 h-4" />
              <span>2. 네이버 캘린더 열기</span>
            </a>
          </div>
        </div>

        {/* Mobile Tip */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start space-x-2 leading-relaxed">
          <Smartphone className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
          <span>
            <strong>스마트폰 팁:</strong> 아이폰(iOS)·갤럭시에서 <code>.ics</code> 파일을 다운로드한 뒤 파일을 바로 누르면 기본 캘린더 앱(삼성/애플 캘린더)에도 즉시 일괄 추가됩니다.
          </span>
        </div>
      </div>
    </div>
  );
};
