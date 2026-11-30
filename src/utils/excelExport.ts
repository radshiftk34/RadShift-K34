import * as XLSX from 'xlsx';
import { DaySchedule, ShiftCode } from '../engine/types';
import { master2027Data } from '../data/master2027Data';
import { master2026Data } from '../data/master2026Data';
import { buildDynamicMasterMonths } from '../engine/dynamicScheduleService';
import { SlotMemberData, DEFAULT_SLOT_MEMBERS } from '../data/slotMembersData';

export function exportScheduleToExcel(
  schedule2026: DaySchedule[],
  schedule2027: DaySchedule[],
  year: number = 2027,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
  overrides: Record<string, ShiftCode> = {}
) {
  const wb = XLSX.utils.book_new();

  const activeSchedule = year === 2027 ? schedule2027 : schedule2026;
  const dynamicMonths = buildDynamicMasterMonths(activeSchedule, year, slotMembers, overrides);

  // 1. Sheet 1: Main Matrix Sheet
  const s1Rows: any[][] = [];
  const title = `${year}년도 고리 3,4호기 HP 교대근무표`;
  s1Rows.push([title]);
  s1Rows.push([]); // blank

  for (const m of dynamicMonths) {
    // Row 1: Month name + day numbers
    s1Rows.push([`${m.month}월`, '', ...m.days]);
    // Row 2: Day of week
    s1Rows.push(['호기', '성명', ...m.dows, '비고']);

    // Member rows
    for (let memIdx = 0; memIdx < m.members.length; memIdx++) {
      const mem = m.members[memIdx];
      const remark = memIdx === 0 ? m.remark : '';
      const shiftCodes = mem.shifts.map((s) => s.code);
      s1Rows.push([mem.unitLabel, mem.name, ...shiftCodes, remark]);
    }
    s1Rows.push([]); // blank between months
  }

  const sheetName = `${year}년_교대근무표`;
  const ws1 = XLSX.utils.aoa_to_sheet(s1Rows);
  XLSX.utils.book_append_sheet(wb, ws1, sheetName);

  if (year === 2027) {
    // 2. Sheet 2: 2026vs2027_근무일수_비교
    const ws2 = XLSX.utils.aoa_to_sheet(master2027Data.comparisonTable);
    XLSX.utils.book_append_sheet(wb, ws2, '2026vs2027_근무일수_비교');

    // 3. Sheet 3: 2027년_통상Day_순환일정
    const ws4 = XLSX.utils.aoa_to_sheet(master2027Data.timelineTable);
    XLSX.utils.book_append_sheet(wb, ws4, '2027년_통상Day_순환일정');
  } else {
    const ws2 = XLSX.utils.aoa_to_sheet(master2026Data.comparisonTable);
    XLSX.utils.book_append_sheet(wb, ws2, '2026년_개인별_근무통계');
  }

  // Trigger download
  const fileName = `RadShift_K34_${year}년_HP교대근무표.xlsx`;
  XLSX.writeFile(wb, fileName);
}
