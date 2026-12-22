import { DaySchedule, ShiftCode } from './types';
import { SlotMemberData, DEFAULT_SLOT_MEMBERS, getActiveMemberForSlot } from '../data/slotMembersData';

export interface DynamicMasterRow {
  unit: '3' | '4';
  unitLabel: '3호기' | '4호기';
  name: string;
  slotNo: number; // Displayed slot number (S1 ~ S9)
  originalSlotNo?: number; // Base engine slot number (1 ~ 9)
  shifts: {
    dateStr: string;
    code: ShiftCode | string;
    originalCode?: ShiftCode | string;
    isOverridden?: boolean;
    slotNo?: number;
  }[];
  dCount: number;
  aCount: number;
  nCount: number;
  totalWork: number;
}

export interface DynamicMasterMonth {
  month: number;
  year: number;
  days: number[];
  dows: string[];
  members: DynamicMasterRow[];
  remark: string;
}

export interface RosterSlotConfig {
  displaySlotNo: number; // S1 ~ S9
  baseSlotNo: number; // 1 ~ 9 (Single Source of Truth link to slotMembers)
  unit: '3' | '4';
  dateRange?: {
    startDate?: string; // e.g. '2027-04-26'
    endDate?: string; // e.g. '2027-04-25'
  };
  splitWith?: {
    switchDate: string; // YYYY-MM-DD (e.g. 2027-03-08 for mid-month personnel switch)
  };
}

/**
 * Returns exact official 9-person circular queue roster configuration for a given month,
 * strictly matching the official Excel schedule (1~12 months) and 84-day unit swap rules.
 *
 * All rows are bound to `baseSlotNo` (1~9), which dynamically resolves real personnel names
 * and details from the `slotMembers` SSOT in real time.
 */
export function getRosterConfigForMonth(year: number, month: number): RosterSlotConfig[] {
  if (year === 2027) {
    if (month === 1) {
      // 5th Cycle: 3U (4 persons), 4U (5 persons)
      // 3U: base 1 (정영철), base 2 (손정기), base 3 (박경욱), base 4 (임원택)
      // 4U: base 5 (박상현), base 6 (권재호), base 7 (이근현), base 8 (신욱제), base 9 (송명관)
      return [
        { displaySlotNo: 1, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 9, unit: '4' },
      ];
    } else if (month === 2) {
      // 6th Cycle (Starts 2/1): base 9 (송명관) moves to 3U as S1!
      // 3U: S1(base 9), S2(base 1), S3(base 2), S4(base 3), S5(base 4)
      // 4U: S6(base 5), S7(base 6), S8(base 7), S9(base 8)
      return [
        { displaySlotNo: 1, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 6, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 8, unit: '4' },
      ];
    } else if (month === 3) {
      // 6th Cycle Month 3: S2 (base 1) splits between Jeong Yeong-cheol (3/1~3/7) and Lee Jae-gyeom (3/8~3/31)
      return [
        { displaySlotNo: 1, baseSlotNo: 9, unit: '3' },
        {
          displaySlotNo: 2,
          baseSlotNo: 1,
          unit: '3',
          splitWith: { switchDate: '2027-03-08' },
        },
        { displaySlotNo: 3, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 6, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 8, unit: '4' },
      ];
    } else if (month === 4) {
      // 6th -> 7th Cycle: 4/26 base 4 (임원택) moves to 4U!
      // In Excel: Row 42 is Im Won-taek 3U (4/1~4/25, 4/26~30 blank)
      //           Row 43 is Im Won-taek 4U (4/1~4/25 blank, 4/26~30 work)
      return [
        { displaySlotNo: 1, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 3, unit: '3' },
        {
          displaySlotNo: 5,
          baseSlotNo: 4,
          unit: '3',
          dateRange: { endDate: '2027-04-25' },
        },
        {
          displaySlotNo: 5,
          baseSlotNo: 4,
          unit: '4',
          dateRange: { startDate: '2027-04-26' },
        },
        { displaySlotNo: 6, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 8, unit: '4' },
      ];
    } else if (month === 5 || month === 6) {
      // 7th Cycle: 3U (4 persons), 4U (5 persons)
      // 3U: S1(base 9), S2(base 1), S3(base 2), S4(base 3)
      // 4U: S5(base 4), S6(base 5), S7(base 6), S8(base 7), S9(base 8)
      return [
        { displaySlotNo: 1, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 4, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 8, unit: '4' },
      ];
    } else if (month >= 7 && month <= 9) {
      // 8th Cycle: In official Excel, Shin Uk-je (base 8) is positioned at Row 1 of Unit 3 starting July 1st!
      // 3U (5 persons): S1(base 8), S2(base 9), S3(base 1), S4(base 2), S5(base 3)
      // 4U (4 persons): S6(base 4), S7(base 5), S8(base 6), S9(base 7)
      return [
        { displaySlotNo: 1, baseSlotNo: 8, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 6, baseSlotNo: 4, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 7, unit: '4' },
      ];
    } else if (month === 10) {
      // 8th -> 9th Cycle: 10/11 base 3 (박경욱) moves to 4U!
      // In Excel: Row 109 is Park Gyeong-uk 3U (10/1~10/10, 10/11~31 blank)
      //           Row 110 is Park Gyeong-uk 4U (10/1~10/10 blank, 10/11~31 work)
      return [
        { displaySlotNo: 1, baseSlotNo: 8, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 2, unit: '3' },
        {
          displaySlotNo: 5,
          baseSlotNo: 3,
          unit: '3',
          dateRange: { endDate: '2027-10-10' },
        },
        {
          displaySlotNo: 5,
          baseSlotNo: 3,
          unit: '4',
          dateRange: { startDate: '2027-10-11' },
        },
        { displaySlotNo: 6, baseSlotNo: 4, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 7, unit: '4' },
      ];
    } else {
      // 9th Cycle (Nov & Dec): 3U (4 persons), 4U (5 persons)
      // 3U: S1(base 8), S2(base 9), S3(base 1), S4(base 2)
      // 4U: S5(base 3), S6(base 4), S7(base 5), S8(base 6), S9(base 7)
      return [
        { displaySlotNo: 1, baseSlotNo: 8, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 9, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 3, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 4, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 7, unit: '4' },
      ];
    }
  }

  // 2026 default circular queue order
  if (year === 2026) {
    if (month <= 2) {
      return [
        { displaySlotNo: 1, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 5, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 6, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 9, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 1, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 2, unit: '4' },
      ];
    } else if (month <= 4) {
      return [
        { displaySlotNo: 1, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 5, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 6, unit: '3' },
        { displaySlotNo: 6, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 9, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 1, unit: '4' },
      ];
    } else if (month <= 7) {
      return [
        { displaySlotNo: 1, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 5, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 9, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 1, unit: '4' },
      ];
    } else if (month <= 10) {
      return [
        { displaySlotNo: 1, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 5, unit: '3' },
        { displaySlotNo: 6, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 9, unit: '4' },
      ];
    } else {
      return [
        { displaySlotNo: 1, baseSlotNo: 1, unit: '3' },
        { displaySlotNo: 2, baseSlotNo: 2, unit: '3' },
        { displaySlotNo: 3, baseSlotNo: 3, unit: '3' },
        { displaySlotNo: 4, baseSlotNo: 4, unit: '3' },
        { displaySlotNo: 5, baseSlotNo: 5, unit: '4' },
        { displaySlotNo: 6, baseSlotNo: 6, unit: '4' },
        { displaySlotNo: 7, baseSlotNo: 7, unit: '4' },
        { displaySlotNo: 8, baseSlotNo: 8, unit: '4' },
        { displaySlotNo: 9, baseSlotNo: 9, unit: '4' },
      ];
    }
  }

  // Fallback
  return [
    { displaySlotNo: 1, baseSlotNo: 1, unit: '3' },
    { displaySlotNo: 2, baseSlotNo: 2, unit: '3' },
    { displaySlotNo: 3, baseSlotNo: 3, unit: '3' },
    { displaySlotNo: 4, baseSlotNo: 4, unit: '3' },
    { displaySlotNo: 5, baseSlotNo: 5, unit: '4' },
    { displaySlotNo: 6, baseSlotNo: 6, unit: '4' },
    { displaySlotNo: 7, baseSlotNo: 7, unit: '4' },
    { displaySlotNo: 8, baseSlotNo: 8, unit: '4' },
    { displaySlotNo: 9, baseSlotNo: 9, unit: '4' },
  ];
}

/**
 * Returns exact official Korean statutory holiday & memorial day remarks matching Excel.
 */
export function getExcelHolidaysRemark(year: number, month: number): string {
  if (year === 2027) {
    switch (month) {
      case 1:
        return '○ 1/1: 신정';
      case 2:
        return '○ 2/6~2/9: 설날';
      case 3:
        return '○ 3/1: 3.1절';
      case 5:
        return '○ 5/1: 근로자의날\n○ 5/5: 어린이날\n○ 5/13: 부처님오신날';
      case 6:
        return '○ 6/6: 현충일';
      case 8:
        return '○ 8/15: 광복절\n○ 8/16: 대체공휴일';
      case 9:
        return '○ 9/14~9/16: 추석';
      case 10:
        return '○ 10/3: 개천절\n○ 10/5: 대체공휴일\n○ 10/9: 한글날';
      case 12:
        return '○ 12/25: 성탄절\n○ 12/27: 대체공휴일';
      default:
        return '';
    }
  } else if (year === 2026) {
    switch (month) {
      case 1:
        return '○ 1/1: 신정';
      case 2:
        return '○ 2/16~2/18: 설날';
      case 3:
        return '○ 3/1: 3.1절\n○ 3/2: 대체공휴일';
      case 5:
        return '○ 5/5: 어린이날\n○ 5/24: 부처님오신날\n○ 5/25: 대체공휴일';
      case 6:
        return '○ 6/6: 현충일';
      case 8:
        return '○ 8/15: 광복절\n○ 8/17: 대체공휴일';
      case 9:
        return '○ 9/24~9/26: 추석';
      case 10:
        return '○ 10/3: 개천절\n○ 10/9: 한글날';
      case 12:
        return '○ 12/25: 성탄절';
      default:
        return '';
    }
  }
  return '';
}

/**
 * Builds the monthly operational remark strictly from the CURRENT settings (SSOT):
 *  1) Holidays from the generated schedule (respects admin-edited custom holidays)
 *  2) Personnel replacements from slotMembers (workStartDate within the month)
 *  3) 통상Day 진입 / 호기 이동 events detected from the generated shift engine output
 * This replaces the legacy static Excel remarks (e.g. old 8+1 scenario text).
 */
export function buildOperationalRemark(
  schedule: DaySchedule[],
  year: number,
  month: number,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS
): string {
  const monthStr = String(month).padStart(2, '0');
  const prefix = `${year}-${monthStr}-`;
  const fmt = (dateStr: string) => `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8, 10))}`;
  const nameOf = (slotNo: number, dateStr: string, fallback: string) =>
    getActiveMemberForSlot(slotMembers, slotNo, dateStr)?.name || fallback;

  const lines: { date: string; order: number; sub: number; text: string }[] = [];
  const coreHolidayName = (name: string) =>
    name.replace(/\s*(대체공휴일|연휴)\s*$/g, '').trim();

  // 1) Holidays (group consecutive days sharing the same core name, e.g. 설날 연휴·설날·대체공휴일)
  const monthDays = schedule.filter((d) => d.dateStr.startsWith(prefix));
  let i = 0;
  while (i < monthDays.length) {
    const d = monthDays[i];
    if (d.isHoliday && d.holidayName) {
      const core = coreHolidayName(d.holidayName);
      let j = i;
      while (
        j + 1 < monthDays.length &&
        monthDays[j + 1].isHoliday &&
        monthDays[j + 1].holidayName &&
        coreHolidayName(monthDays[j + 1].holidayName!) === core
      ) {
        j++;
      }
      const names = monthDays.slice(i, j + 1).map((x) => x.holidayName || '');
      let label = core;
      if (i !== j) {
        if (names.some((n) => n.includes('연휴'))) label = `${core} 연휴`;
        if (names.some((n) => n.includes('대체'))) label = `${label} (대체공휴일 포함)`;
      } else if (d.holidayName.includes('대체')) {
        label = d.holidayName;
      }
      const range = i === j ? fmt(d.dateStr) : `${fmt(d.dateStr)}~${fmt(monthDays[j].dateStr)}`;
      lines.push({ date: d.dateStr, order: 0, sub: 0, text: `○ ${range}: ${label}` });
      i = j + 1;
    } else {
      i++;
    }
  }
  if (!lines.some((l) => l.order === 0)) {
    const fallback = getExcelHolidaysRemark(year, month);
    if (fallback) {
      fallback.split('\n').forEach((t) => lines.push({ date: `${prefix}00`, order: 0, sub: 0, text: t }));
    }
  }

  // 2) Personnel replacements from slotMembers SSOT
  for (const mem of slotMembers) {
    if (!mem.workStartDate || !mem.workStartDate.startsWith(prefix)) continue;
    const predecessor = slotMembers
      .filter(
        (p) =>
          p.slotNo === mem.slotNo &&
          p.id !== mem.id &&
          (p.workEndDate || '9999-12-31') < mem.workStartDate
      )
      .sort((a, b) => (b.workEndDate || '').localeCompare(a.workEndDate || ''))[0];
    if (!predecessor) continue;
    const tag = mem.status === '임금피크' ? ' (임피)' : '';
    lines.push({
      date: mem.workStartDate,
      order: 1,
      sub: 0,
      text: `○ ${fmt(mem.workStartDate)}: S${mem.slotNo} ${predecessor.name}→${mem.name} 교체 투입${tag}`,
    });
  }

  // 3) 통상Day 진입 & 호기 이동 events from engine output
  const lastNonFloatUnit: Record<number, string> = {};
  const prevUnit: Record<number, string> = {};
  for (let k = 0; k < schedule.length; k++) {
    const day = schedule[k];
    const inMonth = day.dateStr.startsWith(prefix);
    for (const cell of day.shifts) {
      if (cell.slotNo < 1 || cell.slotNo > 9) continue;
      const before = prevUnit[cell.slotNo];
      if (inMonth && before !== undefined) {
        const who = nameOf(cell.slotNo, day.dateStr, cell.memberName);
        if (cell.unit === 'FLOAT' && before !== 'FLOAT') {
          lines.push({ date: day.dateStr, order: 1, sub: 1, text: `○ ${fmt(day.dateStr)}: ${who} 통상Day 진입` });
        }
        if (
          cell.unit !== 'FLOAT' &&
          lastNonFloatUnit[cell.slotNo] &&
          lastNonFloatUnit[cell.slotNo] !== cell.unit
        ) {
          const from = lastNonFloatUnit[cell.slotNo].replace('U', '');
          const to = cell.unit.replace('U', '');
          lines.push({
            date: day.dateStr,
            order: 1,
            sub: 2,
            text: `○ ${fmt(day.dateStr)}: ${who} ${from}→${to}호기 이동 (84일 주기)`,
          });
        }
      }
      prevUnit[cell.slotNo] = cell.unit;
      if (cell.unit === '3U' || cell.unit === '4U') lastNonFloatUnit[cell.slotNo] = cell.unit;
    }
    if (day.dateStr > `${prefix}31`) break;
  }

  return lines
    .sort((a, b) => a.order - b.order || a.date.localeCompare(b.date) || a.sub - b.sub)
    .map((l) => l.text)
    .join('\n');
}

/**
 * Builds dynamic master months from continuous schedule, strictly respecting slotMembers SSOT,
 * 84-day unit rotation (slot shift), mid-month personnel switches, and Excel-matched rows.
 */
export function buildDynamicMasterMonths(
  schedule: DaySchedule[],
  year: number,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
  overrides: Record<string, ShiftCode> = {}
): DynamicMasterMonth[] {
  const months: DynamicMasterMonth[] = [];
  const dowsMap = ['일', '월', '화', '수', '목', '금', '토'];

  for (let m = 1; m <= 12; m++) {
    const monthStr = String(m).padStart(2, '0');
    const monthDays = schedule.filter((d) => d.dateStr.startsWith(`${year}-${monthStr}-`));
    if (monthDays.length === 0) continue;

    const days = monthDays.map((d) => parseInt(d.dateStr.split('-')[2], 10));
    const dows = monthDays.map((d) => dowsMap[new Date(d.dateStr + 'T00:00:00Z').getUTCDay()]);

    const rosterConfigs = getRosterConfigForMonth(year, m);
    const rows: DynamicMasterRow[] = [];

    for (const cfg of rosterConfigs) {
      if (cfg.splitWith) {
        // Split into 2 rows: Before switchDate and After switchDate (e.g. 2027-03-08 Slot 1)
        const switchDate = cfg.splitWith.switchDate;

        // Resolve names dynamically from slotMembers SSOT
        const firstDayStr = `${year}-${monthStr}-01`;
        const memberBefore = getActiveMemberForSlot(slotMembers, cfg.baseSlotNo, firstDayStr);
        const memberAfter = getActiveMemberForSlot(slotMembers, cfg.baseSlotNo, switchDate);

        const personA = memberBefore?.name || '정영철';
        const personB = memberAfter?.name || '이재겸';

        // Row 1: Person A (active before switchDate)
        const shiftsA = monthDays.map((d) => {
          if (d.dateStr >= switchDate) {
            return { dateStr: d.dateStr, code: '-', isOverridden: false, slotNo: cfg.displaySlotNo };
          }
          const s = d.shifts.find((shift) => shift.slotNo === cfg.baseSlotNo);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const origCode = s?.shiftCode || 'X';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : origCode;
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return { dateStr: d.dateStr, code: activeCode, originalCode: origCode, isOverridden, slotNo: cfg.displaySlotNo };
        });

        let dCountA = 0, aCountA = 0, nCountA = 0;
        for (const s of shiftsA) {
          if (['D', '3D', '4D', '3D*', '4D*', '일근'].includes(s.code as string)) dCountA++;
          else if (s.code === 'A') aCountA++;
          else if (['N', '3N'].includes(s.code as string)) nCountA++;
        }

        rows.push({
          unit: cfg.unit,
          unitLabel: cfg.unit === '3' ? '3호기' : '4호기',
          name: personA,
          slotNo: cfg.displaySlotNo,
          originalSlotNo: cfg.baseSlotNo,
          shifts: shiftsA,
          dCount: dCountA,
          aCount: aCountA,
          nCount: nCountA,
          totalWork: dCountA + aCountA + nCountA,
        });

        // Row 2: Person B (active from switchDate onwards)
        const shiftsB = monthDays.map((d) => {
          if (d.dateStr < switchDate) {
            return { dateStr: d.dateStr, code: '-', isOverridden: false, slotNo: cfg.displaySlotNo };
          }
          const s = d.shifts.find((shift) => shift.slotNo === cfg.baseSlotNo);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const origCode = s?.shiftCode || 'X';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : origCode;
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return { dateStr: d.dateStr, code: activeCode, originalCode: origCode, isOverridden, slotNo: cfg.displaySlotNo };
        });

        let dCountB = 0, aCountB = 0, nCountB = 0;
        for (const s of shiftsB) {
          if (['D', '3D', '4D', '3D*', '4D*', '일근'].includes(s.code as string)) dCountB++;
          else if (s.code === 'A') aCountB++;
          else if (['N', '3N'].includes(s.code as string)) nCountB++;
        }

        rows.push({
          unit: cfg.unit,
          unitLabel: cfg.unit === '3' ? '3호기' : '4호기',
          name: personB,
          slotNo: cfg.displaySlotNo,
          originalSlotNo: cfg.baseSlotNo,
          shifts: shiftsB,
          dCount: dCountB,
          aCount: aCountB,
          nCount: nCountB,
          totalWork: dCountB + aCountB + nCountB,
        });
      } else {
        // Normal row or dateRange row (e.g. 4월 임원택, 10월 박경욱)
        // Resolve member name dynamically from slotMembers SSOT based on active target date
        const targetDateForName =
          cfg.dateRange?.startDate ||
          cfg.dateRange?.endDate ||
          `${year}-${monthStr}-15`;
        const activeMember = getActiveMemberForSlot(slotMembers, cfg.baseSlotNo, targetDateForName);
        const memberName = activeMember?.name || `HP-0${cfg.baseSlotNo}`;

        const shifts = monthDays.map((d) => {
          // Check dateRange
          if (cfg.dateRange) {
            if (cfg.dateRange.startDate && d.dateStr < cfg.dateRange.startDate) {
              return { dateStr: d.dateStr, code: '-', isOverridden: false, slotNo: cfg.displaySlotNo };
            }
            if (cfg.dateRange.endDate && d.dateStr > cfg.dateRange.endDate) {
              return { dateStr: d.dateStr, code: '-', isOverridden: false, slotNo: cfg.displaySlotNo };
            }
          }

          const s = d.shifts.find((shift) => shift.slotNo === cfg.baseSlotNo);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const origCode = s?.shiftCode || 'X';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : origCode;
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return { dateStr: d.dateStr, code: activeCode, originalCode: origCode, isOverridden, slotNo: cfg.displaySlotNo };
        });

        let dCount = 0, aCount = 0, nCount = 0;
        for (const s of shifts) {
          if (['D', '3D', '4D', '3D*', '4D*', '일근'].includes(s.code as string)) dCount++;
          else if (s.code === 'A') aCount++;
          else if (['N', '3N'].includes(s.code as string)) nCount++;
        }

        rows.push({
          unit: cfg.unit,
          unitLabel: cfg.unit === '3' ? '3호기' : '4호기',
          name: memberName,
          slotNo: cfg.displaySlotNo,
          originalSlotNo: cfg.baseSlotNo,
          shifts,
          dCount,
          aCount,
          nCount,
          totalWork: dCount + aCount + nCount,
        });
      }
    }

    const remark = getExcelHolidaysRemark(year, m);

    months.push({
      month: m,
      year,
      days,
      dows,
      members: rows,
      remark,
    });
  }

  return months;
}

/**
 * Builds dynamic master schedule structure compatible with MasterSchedule
 */
export function buildDynamicMasterSchedule(
  schedule: DaySchedule[],
  year: number,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
  overrides: Record<string, ShiftCode> = {}
) {
  const dynamicMonths = buildDynamicMasterMonths(schedule, year, slotMembers, overrides);

  return dynamicMonths.map((dm) => ({
    month: dm.month,
    year: dm.year,
    days: dm.days,
    dows: dm.dows,
    members: dm.members.map((m) => ({
      unit: m.unit,
      unitLabel: m.unitLabel,
      name: m.name,
      slotNo: m.slotNo,
      originalSlotNo: m.originalSlotNo,
      shifts: m.shifts.map((s) => s.code as ShiftCode),
      dCount: m.dCount,
      aCount: m.aCount,
      nCount: m.nCount,
      totalWork: m.totalWork,
    })),
    remark: dm.remark,
  }));
}
