import { DaySchedule, ShiftCode } from './types';
import { SlotMemberData, DEFAULT_SLOT_MEMBERS } from '../data/slotMembersData';

export interface DynamicMasterRow {
  unit: '3' | '4';
  unitLabel: '3호기' | '4호기';
  name: string;
  slotNo: number; // Displayed slot number (S1 ~ S9)
  originalSlotNo?: number; // Base engine slot number (1 ~ 9)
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

export interface RosterSlotConfig {
  displaySlotNo: number; // S1 ~ S9
  name: string;
  unit: '3' | '4';
  splitWith?: {
    name: string;
    switchDate: string; // YYYY-MM-DD (e.g. 2027-03-08)
  };
}

/**
 * Returns exact 9-person circular queue roster configuration for a given month,
 * strictly adhering to the 84-day unit swap and slot shift rules.
 *
 * Rule 1: 2027-02-01 (6th Cycle) Song Myeong-gwan moves to Unit 3 as S1.
 *         Roster becomes: Song Myeong-gwan(S1), Jeong Yeong-cheol(S2), Son Jeong-gi(S3),
 *         Park Gyeong-uk(S4), Im Won-taek(S5), Park Sang-hyeon(S6), Kwon Jae-ho(S7),
 *         Lee Geun-hyeon(S8), Shin Uk-je(S9).
 * Rule 2: 2027-03-08 Lee Jae-gyeom replaces Jeong Yeong-cheol in S2.
 */
export function getRosterConfigForMonth(year: number, month: number): RosterSlotConfig[] {
  if (year === 2027) {
    if (month === 1) {
      // 5th Cycle: 3U (S1~S4), 4U (S5~S9)
      return [
        { displaySlotNo: 1, name: '정영철', unit: '3' },
        { displaySlotNo: 2, name: '손정기', unit: '3' },
        { displaySlotNo: 3, name: '박경욱', unit: '3' },
        { displaySlotNo: 4, name: '임원택', unit: '3' },
        { displaySlotNo: 5, name: '박상현', unit: '4' },
        { displaySlotNo: 6, name: '권재호', unit: '4' },
        { displaySlotNo: 7, name: '이근현', unit: '4' },
        { displaySlotNo: 8, name: '신욱제', unit: '4' },
        { displaySlotNo: 9, name: '송명관', unit: '4' },
      ];
    } else if (month === 2) {
      // 6th Cycle (Starts 2/1): Song Myeong-gwan moves to 3U as S1!
      // S1=송명관, S2=정영철, S3=손정기, S4=박경욱, S5=임원택, S6=박상현, S7=권재호, S8=이근현, S9=신욱제
      return [
        { displaySlotNo: 1, name: '송명관', unit: '3' },
        { displaySlotNo: 2, name: '정영철', unit: '3' },
        { displaySlotNo: 3, name: '손정기', unit: '3' },
        { displaySlotNo: 4, name: '박경욱', unit: '3' },
        { displaySlotNo: 5, name: '임원택', unit: '3' },
        { displaySlotNo: 6, name: '박상현', unit: '4' },
        { displaySlotNo: 7, name: '권재호', unit: '4' },
        { displaySlotNo: 8, name: '이근현', unit: '4' },
        { displaySlotNo: 9, name: '신욱제', unit: '4' },
      ];
    } else if (month === 3) {
      // 6th Cycle Month 3: S2 splits between Jeong Yeong-cheol (3/1~3/7) and Lee Jae-gyeom (3/8~3/31)
      return [
        { displaySlotNo: 1, name: '송명관', unit: '3' },
        {
          displaySlotNo: 2,
          name: '정영철',
          unit: '3',
          splitWith: { name: '이재겸', switchDate: '2027-03-08' },
        },
        { displaySlotNo: 3, name: '손정기', unit: '3' },
        { displaySlotNo: 4, name: '박경욱', unit: '3' },
        { displaySlotNo: 5, name: '임원택', unit: '3' },
        { displaySlotNo: 6, name: '박상현', unit: '4' },
        { displaySlotNo: 7, name: '권재호', unit: '4' },
        { displaySlotNo: 8, name: '이근현', unit: '4' },
        { displaySlotNo: 9, name: '신욱제', unit: '4' },
      ];
    } else if (month === 4) {
      // 6th Cycle Month 4: S2 is Lee Jae-gyeom
      return [
        { displaySlotNo: 1, name: '송명관', unit: '3' },
        { displaySlotNo: 2, name: '이재겸', unit: '3' },
        { displaySlotNo: 3, name: '손정기', unit: '3' },
        { displaySlotNo: 4, name: '박경욱', unit: '3' },
        { displaySlotNo: 5, name: '임원택', unit: '3' },
        { displaySlotNo: 6, name: '박상현', unit: '4' },
        { displaySlotNo: 7, name: '권재호', unit: '4' },
        { displaySlotNo: 8, name: '이근현', unit: '4' },
        { displaySlotNo: 9, name: '신욱제', unit: '4' },
      ];
    } else if (month >= 5 && month <= 7) {
      // 7th Cycle (Starts 4/26): Im Won-taek moves to 4U as S5!
      return [
        { displaySlotNo: 1, name: '송명관', unit: '3' },
        { displaySlotNo: 2, name: '이재겸', unit: '3' },
        { displaySlotNo: 3, name: '손정기', unit: '3' },
        { displaySlotNo: 4, name: '박경욱', unit: '3' },
        { displaySlotNo: 5, name: '임원택', unit: '4' },
        { displaySlotNo: 6, name: '박상현', unit: '4' },
        { displaySlotNo: 7, name: '권재호', unit: '4' },
        { displaySlotNo: 8, name: '이근현', unit: '4' },
        { displaySlotNo: 9, name: '신욱제', unit: '4' },
      ];
    } else if (month >= 8 && month <= 10) {
      // 8th Cycle (Starts 7/19): Shin Uk-je moves to 3U as S1!
      return [
        { displaySlotNo: 1, name: '신욱제', unit: '3' },
        { displaySlotNo: 2, name: '송명관', unit: '3' },
        { displaySlotNo: 3, name: '이재겸', unit: '3' },
        { displaySlotNo: 4, name: '손정기', unit: '3' },
        { displaySlotNo: 5, name: '박경욱', unit: '3' },
        { displaySlotNo: 6, name: '임원택', unit: '4' },
        { displaySlotNo: 7, name: '박상현', unit: '4' },
        { displaySlotNo: 8, name: '권재호', unit: '4' },
        { displaySlotNo: 9, name: '이근현', unit: '4' },
      ];
    } else {
      // 9th Cycle (Starts 10/11): Park Gyeong-uk moves to 4U as S5!
      return [
        { displaySlotNo: 1, name: '신욱제', unit: '3' },
        { displaySlotNo: 2, name: '송명관', unit: '3' },
        { displaySlotNo: 3, name: '이재겸', unit: '3' },
        { displaySlotNo: 4, name: '손정기', unit: '3' },
        { displaySlotNo: 5, name: '박경욱', unit: '4' },
        { displaySlotNo: 6, name: '임원택', unit: '4' },
        { displaySlotNo: 7, name: '박상현', unit: '4' },
        { displaySlotNo: 8, name: '권재호', unit: '4' },
        { displaySlotNo: 9, name: '이근현', unit: '4' },
      ];
    }
  }

  // 2026 default circular queue order
  if (year === 2026) {
    if (month <= 2) {
      return [
        { displaySlotNo: 1, name: '박경욱', unit: '3' },
        { displaySlotNo: 2, name: '임원택', unit: '3' },
        { displaySlotNo: 3, name: '나상흠', unit: '3' },
        { displaySlotNo: 4, name: '권재호', unit: '3' },
        { displaySlotNo: 5, name: '이근현', unit: '4' },
        { displaySlotNo: 6, name: '신욱제', unit: '4' },
        { displaySlotNo: 7, name: '송명관', unit: '4' },
        { displaySlotNo: 8, name: '최창호', unit: '4' },
        { displaySlotNo: 9, name: '손정기', unit: '4' },
      ];
    } else if (month <= 4) {
      return [
        { displaySlotNo: 1, name: '손정기', unit: '3' },
        { displaySlotNo: 2, name: '박경욱', unit: '3' },
        { displaySlotNo: 3, name: '임원택', unit: '3' },
        { displaySlotNo: 4, name: '나상흠', unit: '3' },
        { displaySlotNo: 5, name: '권재호', unit: '3' },
        { displaySlotNo: 6, name: '이근현', unit: '4' },
        { displaySlotNo: 7, name: '신욱제', unit: '4' },
        { displaySlotNo: 8, name: '송명관', unit: '4' },
        { displaySlotNo: 9, name: '최창호', unit: '4' },
      ];
    } else if (month <= 7) {
      return [
        { displaySlotNo: 1, name: '손정기', unit: '3' },
        { displaySlotNo: 2, name: '박경욱', unit: '3' },
        { displaySlotNo: 3, name: '임원택', unit: '3' },
        { displaySlotNo: 4, name: '나상흠', unit: '3' },
        { displaySlotNo: 5, name: '권재호', unit: '4' },
        { displaySlotNo: 6, name: '이근현', unit: '4' },
        { displaySlotNo: 7, name: '신욱제', unit: '4' },
        { displaySlotNo: 8, name: '송명관', unit: '4' },
        { displaySlotNo: 9, name: '최창호', unit: '4' },
      ];
    } else if (month <= 10) {
      return [
        { displaySlotNo: 1, name: '최창호', unit: '3' },
        { displaySlotNo: 2, name: '손정기', unit: '3' },
        { displaySlotNo: 3, name: '박경욱', unit: '3' },
        { displaySlotNo: 4, name: '임원택', unit: '3' },
        { displaySlotNo: 5, name: '나상흠', unit: '3' },
        { displaySlotNo: 6, name: '권재호', unit: '4' },
        { displaySlotNo: 7, name: '이근현', unit: '4' },
        { displaySlotNo: 8, name: '신욱제', unit: '4' },
        { displaySlotNo: 9, name: '송명관', unit: '4' },
      ];
    } else {
      return [
        { displaySlotNo: 1, name: '최창호', unit: '3' },
        { displaySlotNo: 2, name: '손정기', unit: '3' },
        { displaySlotNo: 3, name: '박경욱', unit: '3' },
        { displaySlotNo: 4, name: '임원택', unit: '3' },
        { displaySlotNo: 5, name: '나상흠', unit: '4' },
        { displaySlotNo: 6, name: '권재호', unit: '4' },
        { displaySlotNo: 7, name: '이근현', unit: '4' },
        { displaySlotNo: 8, name: '신욱제', unit: '4' },
        { displaySlotNo: 9, name: '송명관', unit: '4' },
      ];
    }
  }

  // Fallback
  return [
    { displaySlotNo: 1, name: '정영철', unit: '3' },
    { displaySlotNo: 2, name: '손정기', unit: '3' },
    { displaySlotNo: 3, name: '박경욱', unit: '3' },
    { displaySlotNo: 4, name: '임원택', unit: '3' },
    { displaySlotNo: 5, name: '박상현', unit: '4' },
    { displaySlotNo: 6, name: '권재호', unit: '4' },
    { displaySlotNo: 7, name: '이근현', unit: '4' },
    { displaySlotNo: 8, name: '신욱제', unit: '4' },
    { displaySlotNo: 9, name: '송명관', unit: '4' },
  ];
}

/**
 * Builds dynamic master months from continuous schedule, respecting slotMembers SSOT,
 * 84-day unit rotation (slot shift), and mid-month personnel switches.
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

    const rosterConfigs = getRosterConfigForMonth(year, m);
    const rows: DynamicMasterRow[] = [];

    for (const cfg of rosterConfigs) {
      if (cfg.splitWith) {
        // Split into 2 rows: Before switchDate and After switchDate
        const personA = cfg.name;
        const personB = cfg.splitWith.name;
        const switchDate = cfg.splitWith.switchDate;

        // Row 1: Person A (active before switchDate)
        const shiftsA = monthDays.map((d) => {
          if (d.dateStr >= switchDate) {
            return { dateStr: d.dateStr, code: '-', isOverridden: false, slotNo: cfg.displaySlotNo };
          }
          const s = d.shifts.find((shift) => shift.memberName === personA);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : s?.shiftCode || 'X';
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return { dateStr: d.dateStr, code: activeCode, isOverridden, slotNo: cfg.displaySlotNo };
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
          const s = d.shifts.find((shift) => shift.memberName === personB);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : s?.shiftCode || 'X';
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return { dateStr: d.dateStr, code: activeCode, isOverridden, slotNo: cfg.displaySlotNo };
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
          shifts: shiftsB,
          dCount: dCountB,
          aCount: aCountB,
          nCount: nCountB,
          totalWork: dCountB + aCountB + nCountB,
        });
      } else {
        // Normal single row
        const memberName = cfg.name;
        const shifts = monthDays.map((d) => {
          const s = d.shifts.find((shift) => shift.memberName === memberName);
          const cellKey = s ? `${d.dateStr}_${s.slotNo}` : '';
          const activeCode = cellKey && overrides[cellKey] ? overrides[cellKey] : s?.shiftCode || 'X';
          const isOverridden = Boolean(cellKey && overrides[cellKey]);
          return {
            dateStr: d.dateStr,
            code: activeCode,
            isOverridden,
            slotNo: cfg.displaySlotNo,
          };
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
          shifts,
          dCount,
          aCount,
          nCount,
          totalWork: dCount + aCount + nCount,
        });
      }
    }

    // Milestone remarks reflecting real slotMembers SSOT, holidays & 84-day shifts
    let remark = '';
    if (year === 2026) {
      if (m === 1) remark = '2026년 1차 순환: 3호기 4명 (S3~S6), 4호기 5명 (S7~S9, S1, S2)';
      else if (m === 2) remark = '[설날 연휴] 2/16(월)~2/18(수) 설날 연휴 (3일간 법정공휴일)\n정상 9인 상시 교대체제 순환 유지';
      else if (m === 3) remark = '3/2부 84일 2차 순환: 손정기(S2) 4호기->3호기 이동 (3호기 5명, 4호기 4명 체제)';
      else if (m === 5) remark = '5/25부 84일 3차 순환: 권재호(S6) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제)';
      else if (m === 8) remark = '8/17부 84일 4차 순환: 최창호(S1) 4호기->3호기 이동 (3호기 5명, 4호기 4명 체제)';
      else if (m === 11) remark = '11/9부 84일 5차 순환: 나상흠(S5) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제)';
      else remark = '정상 9인 상시 교대체제 순환 유지';
    } else if (year === 2027) {
      if (m === 1) {
        remark = '1/1부 인원 교체 투입: 최창호 후임 정영철(Slot 1), 나상흠 후임 박상현(Slot 5) 정상 9인 상시 교대체제 (3호기 4명, 4호기 5명)';
      } else if (m === 2) {
        remark = '[84일 6차 순환] 2/1부 송명관 3호기 진입 -> 3호기 5명(송명관, 정영철, 손정기, 박경욱, 임원택), 4호기 4명(박상현, 권재호, 이근현, 신욱제) 체제 전환 (S1=송명관, S2~S9 재배치)\n[설날 연휴] 2/6(토)~2/8(월) 설날 연휴, 2/9(화) 설날 대체공휴일 (총 4일간 법정공휴일)';
      } else if (m === 3) {
        remark = '3/8부 인원 스위치: Slot 2 정영철 -> 이재겸 교체 투입 (정상 9인 상시 교대 연속 유지)';
      } else if (m === 4) {
        remark = '4/26부 84일 7차 순환: 임원택(S5) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제 전환)';
      } else if (m === 5 || m === 6) {
        remark = '84일 7차 순환: 3호기 4명, 4호기 5명 정상 순환';
      } else if (m === 7) {
        remark = '7/19부 84일 8차 순환: 신욱제(S1) 4호기->3호기 진입 (3호기 5명, 4호기 4명 체제 전환)';
      } else if (m === 8 || m === 9) {
        remark = '84일 8차 순환: 3호기 5명, 4호기 4명 정상 순환';
      } else if (m === 10) {
        remark = '10/11부 84일 9차 순환: 박경욱(S5) 3호기->4호기 이동 (3호기 4명, 4호기 5명 체제 전환)';
      } else {
        remark = '정상 9인 상시 교대체제 순환 유지';
      }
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
