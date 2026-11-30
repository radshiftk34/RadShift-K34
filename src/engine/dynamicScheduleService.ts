import { DaySchedule, UnitType, ShiftCode } from './types';
import { getDaysBetween } from './shiftEngine';
import { SlotMemberData, DEFAULT_SLOT_MEMBERS } from '../data/slotMembersData';

export interface DynamicMasterRow {
  unit: '3' | '4';
  unitLabel: '3호기' | '4호기';
  name: string;
  slotNo: number;
  shifts: {
    dateStr: string;
    code: ShiftCode | string;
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

/**
 * Determines exact unit ('3' or '4') for a given slot on a given date based on 84-day cycle
 */
export function getUnitForSlotOnDate(unit: UnitType, dateStr: string): '3' | '4' {
  if (unit === '3U') return '3';
  if (unit === '4U') return '4';
  // FLOAT unit determines which plant (Unit 3 or 4) has 5 members in this 84-day cycle
  const dayIndex = getDaysBetween('2025-12-29', dateStr);
  let cycleNum = 1;
  if (dayIndex < 63) cycleNum = 1;
  else cycleNum = 2 + Math.floor((dayIndex - 63) / 84);

  // Even cycle (2nd, 4th, 6th, 8th): Unit 3 has 5 members (FLOAT belongs to Unit 3)
  // Odd cycle (1st, 3rd, 5th, 7th, 9th): Unit 4 has 5 members (FLOAT belongs to Unit 4)
  return cycleNum % 2 === 0 ? '3' : '4';
}

/**
 * Builds dynamic master months from continuous schedule, respecting slotMembers SSOT,
 * 84-day unit rotation (slot shift), and mid-month personnel switches (e.g. Jeong Yeong-cheol -> Lee Jae-gyeom).
 */
export function buildDynamicMasterMonths(
  schedule: DaySchedule[],
  year: number,
  _slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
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

    // Group shifts by (slotNo + memberName) to accurately handle mid-month transitions
    const memberSlotsMap = new Map<
      string,
      {
        slotNo: number;
        name: string;
        unitCounts: { '3': number; '4': number };
        shifts: {
          dateStr: string;
          code: ShiftCode | string;
          isOverridden: boolean;
          slotNo: number;
        }[];
      }
    >();

    for (let dayIdx = 0; dayIdx < monthDays.length; dayIdx++) {
      const d = monthDays[dayIdx];
      for (const s of d.shifts) {
        const key = `S${s.slotNo}_${s.memberName}`;
        if (!memberSlotsMap.has(key)) {
          memberSlotsMap.set(key, {
            slotNo: s.slotNo,
            name: s.memberName,
            unitCounts: { '3': 0, '4': 0 },
            shifts: monthDays.map((md) => ({
              dateStr: md.dateStr,
              code: '-',
              isOverridden: false,
              slotNo: s.slotNo,
            })),
          });
        }

        const entry = memberSlotsMap.get(key)!;
        const cellKey = `${d.dateStr}_${s.slotNo}`;
        const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : s.shiftCode;
        const isOverridden = Boolean(cellKey && overrides[cellKey]);

        entry.shifts[dayIdx] = {
          dateStr: d.dateStr,
          code: activeCode,
          isOverridden,
          slotNo: s.slotNo,
        };

        const resolvedUnit = getUnitForSlotOnDate(s.unit, d.dateStr);
        entry.unitCounts[resolvedUnit]++;
      }
    }

    // Convert map to rows
    const rows: DynamicMasterRow[] = [];
    for (const entry of memberSlotsMap.values()) {
      const primaryUnit: '3' | '4' = entry.unitCounts['3'] >= entry.unitCounts['4'] ? '3' : '4';

      let dCount = 0,
        aCount = 0,
        nCount = 0;
      for (const s of entry.shifts) {
        if (['D', '3D', '4D', '3D*', '4D*', '일근'].includes(s.code)) dCount++;
        else if (s.code === 'A') aCount++;
        else if (['N', '3N'].includes(s.code)) nCount++;
      }

      rows.push({
        unit: primaryUnit,
        unitLabel: primaryUnit === '3' ? '3호기' : '4호기',
        name: entry.name,
        slotNo: entry.slotNo,
        shifts: entry.shifts,
        dCount,
        aCount,
        nCount,
        totalWork: dCount + aCount + nCount,
      });
    }

    // Sort rows: 3호기 first, then 4호기. Within each unit, sort by slotNo.
    rows.sort((a, b) => {
      if (a.unit !== b.unit) {
        return a.unit === '3' ? -1 : 1;
      }
      return a.slotNo - b.slotNo;
    });

    // Milestone remarks reflecting real slotMembers SSOT & 84-day shifts
    let remark = '';
    if (year === 2026) {
      if (m === 1) remark = '2026년 1차 순환: 3호기 4명 (S3~S6), 4호기 5명 (S7~S9, S1, S2)';
      else if (m === 3) remark = '3/2부 84일 2차 순환: 손정기(S2) 4호기->3호기 이동 (3호기 5명, 4호기 4명 체제)';
      else if (m === 5) remark = '5/25부 84일 3차 순환: 권재호(S6) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제)';
      else if (m === 8) remark = '8/17부 84일 4차 순환: 최창호(S1) 4호기->3호기 이동 (3호기 5명, 4호기 4명 체제)';
      else if (m === 11) remark = '11/9부 84일 5차 순환: 나상흠(S5) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제)';
      else remark = '정상 9인 상시 교대체제 순환 유지';
    } else if (year === 2027) {
      if (m === 1) remark = '1/1부 인원 교체 투입: 최창호 후임 정영철(Slot 1), 나상흠 후임 박상현(Slot 5) 정상 9인 상시 교대체제 (3호기 4명, 4호기 5명)';
      else if (m === 2) remark = '2/1부 84일 6차 순환: 송명관(S9) 4호기->3호기 진입 (3호기 5명, 4호기 4명 체제 전환)';
      else if (m === 3) remark = '3/8부 인원 스위치: Slot 1 정영철 -> 이재겸 교체 투입 (정상 9인 상시 교대 연속 유지)';
      else if (m === 4) remark = '4/26부 84일 7차 순환: 임원택(S4) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제 전환)';
      else if (m === 5 || m === 6) remark = '84일 7차 순환: 3호기 4명, 4호기 5명 정상 순환';
      else if (m === 7) remark = '7/19부 84일 8차 순환: 신욱제(S8) 4호기->3호기 진입 (3호기 5명, 4호기 4명 체제 전환)';
      else if (m === 8 || m === 9) remark = '84일 8차 순환: 3호기 5명, 4호기 4명 정상 순환';
      else if (m === 10) remark = '10/11부 84일 9차 순환: 박경욱(S3) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제 전환)';
      else remark = '정상 9인 상시 교대체제 순환 유지';
    } else {
      remark = '정상 9인 상시 교대체제 순환 유지';
    }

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
 * Adapter that produces MasterMonth[] compatible with official Excel view (AnnualScheduleView)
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
    days: dm.days,
    dows: dm.dows,
    members: dm.members.map((mem) => ({
      unit: mem.unit,
      name: mem.name,
      slotNo: mem.slotNo,
      shifts: mem.shifts.map((s) => String(s.code)),
    })),
    remark: dm.remark,
  }));
}

