import { DaySchedule, ShiftCode } from '../engine/types';
import { WorkRecord } from '../engine/reliefEngine';

export interface IcsExportOptions {
  /** Inclusive YYYY-MM-DD start filter */
  startDate?: string;
  /** Inclusive YYYY-MM-DD end filter */
  endDate?: string;
  /** Manual shift overrides keyed by `${dateStr}_${slotNo}` */
  overrides?: Record<string, ShiftCode>;
  /** Unified leave/relief records */
  workRecords?: WorkRecord[];
  /** Include off-duty (X) days as all-day events (default: false) */
  includeOffDays?: boolean;
  /** Include 1-hour-before reminder VALARM on work shifts (default: true) */
  includeAlarm?: boolean;
}

export interface CalendarEventItem {
  dateStr: string;
  title: string;
  description: string;
  isAllDay: boolean;
  startHour: number;
  endHour: number; // 24 means next day 00:00
  kind: 'WORK' | 'LEAVE' | 'RELIEF' | 'OFF';
}

function addOneDayCompact(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function escapeIcsText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function getShiftTimeInfo(code: string): { label: string; startHour: number; endHour: number } {
  const c = (code || '').trim();
  if (c === 'D' || c === '3D' || c === '4D' || c === '3D*' || c === '4D*' || c === '일근') {
    return { label: `[주간] ${c} 근무`, startHour: 8, endHour: 16 };
  }
  if (c === 'A') {
    return { label: `[오후] A 근무`, startHour: 16, endHour: 24 };
  }
  if (c === 'N' || c === '3N') {
    return { label: `[야간] ${c} 근무`, startHour: 0, endHour: 8 };
  }
  return { label: `${c} 근무`, startHour: 8, endHour: 16 };
}

/**
 * Build structured calendar events for a given worker slot, respecting overrides and workRecords.
 */
export function buildPersonalCalendarEvents(
  schedule: DaySchedule[],
  slotNo: number,
  memberName: string,
  options: IcsExportOptions = {}
): CalendarEventItem[] {
  const {
    startDate,
    endDate,
    overrides = {},
    workRecords = [],
    includeOffDays = false,
  } = options;

  const leaveByDate = new Map<string, WorkRecord>();
  const reliefByDate = new Map<string, WorkRecord>();
  for (const r of workRecords) {
    if (r.status === 'CANCELLED' || r.slot_no !== slotNo) continue;
    if (r.record_type === 'LEAVE') leaveByDate.set(r.date, r);
    if (r.record_type === 'RELIEF') reliefByDate.set(r.date, r);
  }

  const items: CalendarEventItem[] = [];

  for (const day of schedule) {
    if (startDate && day.dateStr < startDate) continue;
    if (endDate && day.dateStr > endDate) continue;

    const shift = day.shifts.find((s) => s.slotNo === slotNo);
    if (!shift) continue;

    const key = `${day.dateStr}_${slotNo}`;
    const effectiveCode = overrides[key] || shift.shiftCode;
    const leaveRec = leaveByDate.get(day.dateStr);
    const reliefRec = reliefByDate.get(day.dateStr);
    const unitLabel = shift.unit === '3U' ? '3호기' : shift.unit === '4U' ? '4호기' : '통상';

    // 1. Leave / Business Trip / Education
    if (leaveRec || effectiveCode === '연차') {
      const subType = leaveRec?.sub_type || '연차휴가';
      const counterpart = leaveRec?.matched_counterpart
        ? ` / 대근: ${leaveRec.matched_counterpart}`
        : '';
      items.push({
        dateStr: day.dateStr,
        title: `[${subType}] (원근무 ${shift.shiftCode})`,
        description: `고리 3,4호기 HP 교대근무 - ${memberName} (Slot ${slotNo}) · ${subType}${counterpart}`,
        isAllDay: true,
        startHour: 0,
        endHour: 24,
        kind: 'LEAVE',
      });
    } else if (shift.shiftCode === 'X') {
      if (includeOffDays && !reliefRec) {
        items.push({
          dateStr: day.dateStr,
          title: '[휴무] X',
          description: `고리 3,4호기 HP 교대근무 - ${memberName} (Slot ${slotNo}) 휴무일`,
          isAllDay: true,
          startHour: 0,
          endHour: 24,
          kind: 'OFF',
        });
      }
    } else {
      const info = getShiftTimeInfo(shift.shiftCode);
      items.push({
        dateStr: day.dateStr,
        title: `${info.label} (${unitLabel})`,
        description: `고리 3,4호기 HP 교대근무 - ${memberName} (Slot ${slotNo}) · ${unitLabel} ${shift.shiftCode}`,
        isAllDay: false,
        startHour: info.startHour,
        endHour: info.endHour,
        kind: 'WORK',
      });
    }

    // 2. Relief shift (can be standalone on X day or 16h double shift on work day)
    if (reliefRec) {
      const reliefCode = reliefRec.relief_shift || 'D';
      const info = getShiftTimeInfo(reliefCode);
      const targetUnit = reliefRec.unit_no ? `${reliefRec.unit_no}호기` : unitLabel;
      const counterpart = reliefRec.matched_counterpart
        ? ` (결원: ${reliefRec.matched_counterpart})`
        : '';
      items.push({
        dateStr: day.dateStr,
        title: `[대근] ${targetUnit} ${reliefCode} 근무`,
        description: `고리 3,4호기 HP 대근 투입 - ${memberName} (Slot ${slotNo}) · ${targetUnit} ${reliefCode}${counterpart}`,
        isAllDay: false,
        startHour: info.startHour,
        endHour: info.endHour,
        kind: 'RELIEF',
      });
    }
  }

  return items;
}

/**
 * Generate RFC 5545 compliant .ics file with Asia/Seoul VTIMEZONE
 * (Compatible with Google Calendar, Naver Calendar, Apple Calendar, and Samsung Calendar)
 */
export function generateICSFile(
  schedule: DaySchedule[],
  slotNo: number,
  memberName: string,
  options: IcsExportOptions = {}
): string {
  const includeAlarm = options.includeAlarm ?? true;
  const items = buildPersonalCalendarEvents(schedule, slotNo, memberName, options);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const events: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const ev = items[i];
    const dateCompact = ev.dateStr.replace(/-/g, '');
    const nextDateCompact = addOneDayCompact(ev.dateStr);
    const uid = `radshift-${ev.dateStr}-s${slotNo}-${ev.kind.toLowerCase()}-${i}@radshift-k34`;

    const lines: string[] = [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtStamp}`,
    ];

    if (ev.isAllDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateCompact}`);
      lines.push(`DTEND;VALUE=DATE:${nextDateCompact}`);
    } else {
      const startTime = `${dateCompact}T${String(ev.startHour).padStart(2, '0')}0000`;
      // RFC 5545: 24:00 MUST be represented as next day 00:00:00
      const endTime =
        ev.endHour >= 24
          ? `${nextDateCompact}T000000`
          : `${dateCompact}T${String(ev.endHour).padStart(2, '0')}0000`;
      lines.push(`DTSTART;TZID=Asia/Seoul:${startTime}`);
      lines.push(`DTEND;TZID=Asia/Seoul:${endTime}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(ev.title)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    lines.push('LOCATION:한국수력원자력 고리 3,4호기');
    lines.push('STATUS:CONFIRMED');

    if (includeAlarm && !ev.isAllDay) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(ev.title)} 1시간 전 알림`,
        'TRIGGER:-PT60M',
        'END:VALARM'
      );
    }

    lines.push('END:VEVENT');
    events.push(lines.join('\r\n'));
  }

  const vtimezone = [
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'X-LIC-LOCATION:Asia/Seoul',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
  ].join('\r\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//KHNP Kori 3,4 HP//RadShift_K34//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`고리3,4 HP_${memberName}`)}`,
    'X-WR-TIMEZONE:Asia/Seoul',
    vtimezone,
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
}

/**
 * Trigger browser download of a personal .ics calendar file
 */
export function exportPersonalICalendar(
  schedule: DaySchedule[],
  slotNo: number,
  memberName: string,
  options: IcsExportOptions = {},
  fileSuffix?: string
): number {
  const items = buildPersonalCalendarEvents(schedule, slotNo, memberName, options);
  const icsContent = generateICSFile(schedule, slotNo, memberName, options);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = memberName.replace(/[^\w가-힣-]/g, '');
  const suffix = fileSuffix ? `_${fileSuffix}` : '';
  a.download = `RadShift_K34_${safeName}${suffix}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return items.length;
}

/**
 * Build a direct 1-click Google Calendar "Add Event" URL for a single shift
 */
export function buildGoogleCalendarSingleEventUrl(
  dateStr: string,
  code: string,
  memberName: string,
  unitLabel?: string,
  leaveSubType?: string | null
): string {
  const dateCompact = dateStr.replace(/-/g, '');
  const nextDateCompact = addOneDayCompact(dateStr);

  let title = '';
  let datesParam = '';
  if (leaveSubType || code === '연차') {
    title = `[${leaveSubType || '연차'}] ${memberName} (원근무 ${code})`;
    datesParam = `${dateCompact}/${nextDateCompact}`;
  } else if (code === 'X') {
    title = `[휴무] ${memberName}`;
    datesParam = `${dateCompact}/${nextDateCompact}`;
  } else {
    const info = getShiftTimeInfo(code);
    title = `${info.label}${unitLabel ? ` (${unitLabel})` : ''}`;
    const start = `${dateCompact}T${String(info.startHour).padStart(2, '0')}0000`;
    const end =
      info.endHour >= 24
        ? `${nextDateCompact}T000000`
        : `${dateCompact}T${String(info.endHour).padStart(2, '0')}0000`;
    datesParam = `${start}/${end}`;
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: datesParam,
    ctz: 'Asia/Seoul',
    details: `고리 3,4호기 HP 교대근무 - ${memberName}`,
    location: '한국수력원자력 고리 3,4호기',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
