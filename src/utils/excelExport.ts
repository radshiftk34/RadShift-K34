import ExcelJS from 'exceljs';
import { DaySchedule, ShiftCode } from '../engine/types';
import { master2027Data, getAnonymizedName } from '../data/master2027Data';
import { master2026Data } from '../data/master2026Data';
import { buildDynamicMasterMonths } from '../engine/dynamicScheduleService';
import { SlotMemberData, DEFAULT_SLOT_MEMBERS } from '../data/slotMembersData';
import { WorkRecord } from '../engine/reliefEngine';
import { isHoliday } from '../engine/holidays';
import { maskSensitiveLeaveSubType } from './privacy';
import { UserRole } from '../services/supabaseClient';

const FONT_NAME = 'Malgun Gothic';

const THIN_BORDER: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FFCBD5E1' },
};

const MEDIUM_DIVIDER: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: 'FF64748B' },
};

const HEADER_BOTTOM_BORDER: Partial<ExcelJS.Border> = {
  style: 'medium',
  color: { argb: 'FF94A3B8' },
};

interface CellVisualStyle {
  fill: string;
  font: string;
  bold?: boolean;
  border?: string;
}

function getShiftExcelVisual(code: string): CellVisualStyle {
  const c = (code || '').trim();
  if (c === 'D') {
    return { fill: 'FFE0F2FE', font: 'FF0C4A6E', bold: true, border: 'FF38BDF8' };
  }
  if (c === 'A') {
    return { fill: 'FFFEF3C7', font: 'FF451A03', bold: true, border: 'FFFBBF24' };
  }
  if (c === 'N' || c === '3N') {
    return { fill: 'FFF3E8FF', font: 'FF3B0764', bold: true, border: 'FFC084FC' };
  }
  if (c === '3D' || c === '4D') {
    return { fill: 'FFFED7AA', font: 'FF431407', bold: true, border: 'FFFB923C' };
  }
  if (c === '3D*' || c === '4D*') {
    return { fill: 'FFFEF08A', font: 'FF422006', bold: true, border: 'FFEAB308' };
  }
  if (c === '일근') {
    return { fill: 'FFD1FAE5', font: 'FF022C22', bold: true, border: 'FF34D399' };
  }
  if (c === '연차') {
    return { fill: 'FFFFE4E6', font: 'FFBE123C', bold: true, border: 'FFF43F5E' };
  }
  if (c === '대근') {
    return { fill: 'FF4F46E5', font: 'FFFFFFFF', bold: true, border: 'FF4338CA' };
  }
  if (c === 'X') {
    return { fill: 'FFF1F5F9', font: 'FF64748B', bold: false, border: 'FFCBD5E1' };
  }
  return { fill: 'FFFFFFFF', font: 'FF94A3B8', bold: false, border: 'FFE2E8F0' };
}

function formatShortLeave(subType: string): string {
  if (subType.includes('연차')) return '연차';
  if (subType.includes('공가')) return '공가';
  if (subType.includes('질병')) return '질병';
  if (subType.includes('교육')) return '교육';
  if (subType.includes('출장')) return '출장';
  if (subType.includes('돌봄')) return '돌봄';
  if (subType.includes('장기')) return '장기';
  return '휴가';
}

function getReliefChipText(relief: WorkRecord, ownUnit: '3' | '4'): string {
  const ownUnitNo = ownUnit === '3' ? 3 : 4;
  const targetUnitNo = relief.unit_no === 3 || relief.unit_no === 4 ? relief.unit_no : ownUnitNo;
  const isCrossUnit = relief.same_unit_match === false || targetUnitNo !== ownUnitNo;
  const shift = relief.relief_shift || '대';
  return isCrossUnit ? `${targetUnitNo}${shift}대` : `${shift}대`;
}

function styleInfoSheet(ws: ExcelJS.Worksheet, rows: any[][], sheetTitleColor = 'FF0F172A') {
  if (!rows || rows.length === 0) return;

  const maxCols = Math.max(...rows.map((r) => (Array.isArray(r) ? r.length : 1)), 1);

  rows.forEach((row, rIdx) => {
    const excelRow = ws.addRow(row);
    const firstVal = String(row[0] ?? '').trim();
    const isTitleRow = rIdx === 0;
    const isSubTitleRow = rIdx === 1 && row.filter((v) => v !== '' && v != null).length <= 1;
    const isHeaderRow =
      rIdx >= 2 &&
      rIdx <= 5 &&
      (firstVal.includes('HP') ||
        firstVal.includes('구분') ||
        firstVal.includes('회전') ||
        firstVal.includes('순번') ||
        firstVal.includes('호기'));
    const isTotalRow = firstVal.includes('합계') || firstVal.includes('평균');

    if (isTitleRow) {
      ws.mergeCells(rIdx + 1, 1, rIdx + 1, maxCols);
      excelRow.height = 26;
      const cell = excelRow.getCell(1);
      cell.font = { name: FONT_NAME, size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: sheetTitleColor } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      return;
    }

    if (isSubTitleRow && firstVal) {
      ws.mergeCells(rIdx + 1, 1, rIdx + 1, maxCols);
      excelRow.height = 20;
      const cell = excelRow.getCell(1);
      cell.font = { name: FONT_NAME, size: 10, italic: true, color: { argb: 'FF475569' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      return;
    }

    excelRow.height = isHeaderRow ? 24 : 20;

    for (let c = 1; c <= maxCols; c++) {
      const cell = excelRow.getCell(c);
      cell.font = {
        name: FONT_NAME,
        size: isHeaderRow ? 10 : 9.5,
        bold: isHeaderRow || isTotalRow || c === 1,
        color: { argb: isHeaderRow ? 'FF0F172A' : 'FF1E293B' },
      };
      cell.alignment = {
        vertical: 'middle',
        horizontal: c === 1 ? 'left' : 'center',
        wrapText: true,
      };
      if (isHeaderRow) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
        cell.border = {
          top: THIN_BORDER,
          left: THIN_BORDER,
          right: THIN_BORDER,
          bottom: HEADER_BOTTOM_BORDER,
        };
      } else if (isTotalRow) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.border = {
          top: MEDIUM_DIVIDER,
          left: THIN_BORDER,
          right: THIN_BORDER,
          bottom: HEADER_BOTTOM_BORDER,
        };
      } else if (row.some((v) => v !== '' && v != null)) {
        if (rIdx % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        }
        cell.border = {
          top: THIN_BORDER,
          left: THIN_BORDER,
          right: THIN_BORDER,
          bottom: THIN_BORDER,
        };
      }
    }
  });

  // Auto-size columns reasonably
  for (let c = 1; c <= maxCols; c++) {
    let maxLen = 10;
    rows.forEach((r, idx) => {
      if (idx <= 1) return;
      const val = String(r[c - 1] ?? '');
      maxLen = Math.max(maxLen, Math.min(36, val.length * 1.45 + 3));
    });
    ws.getColumn(c).width = Math.round(maxLen);
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
}

export interface ExportExcelOptions {
  workRecords?: WorkRecord[];
  anonymize?: boolean;
  currentRole?: UserRole;
  currentUserSlotNo?: number;
}

export async function buildStyledScheduleWorkbook(
  schedule2026: DaySchedule[],
  schedule2027: DaySchedule[],
  year: number = 2027,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
  overrides: Record<string, ShiftCode> = {},
  options: ExportExcelOptions = {}
): Promise<ExcelJS.Workbook> {
  const {
    workRecords = [],
    anonymize = false,
    currentRole = 'L3_ADMIN',
    currentUserSlotNo,
  } = options;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'RadShift_K34';
  wb.created = new Date();

  const activeSchedule = year === 2027 ? schedule2027 : schedule2026;
  const dynamicMonths = buildDynamicMasterMonths(activeSchedule, year, slotMembers, overrides);

  // Index workRecords by `${date}_${slotNo}`
  const workRecordMap: Record<string, { leave?: WorkRecord; relief?: WorkRecord }> = {};
  for (const r of workRecords) {
    if (r.status === 'CANCELLED') continue;
    const key = `${r.date}_${r.slot_no}`;
    if (!workRecordMap[key]) workRecordMap[key] = {};
    if (r.record_type === 'LEAVE') workRecordMap[key].leave = r;
    if (r.record_type === 'RELIEF') workRecordMap[key].relief = r;
  }

  // =========================================================================
  // Sheet 1: Styled Monthly/Annual Schedule Matrix (matching MonthlyMatrix UI)
  // =========================================================================
  const ws1 = wb.addWorksheet(`${year}년_교대근무표`, {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 0 }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  // Columns: [1: 호기, 2: 성명, 3..33: 1~31일, 34: 월 합계(D/A/N), 35: 비고]
  const TOTAL_COLS = 35;
  ws1.getColumn(1).width = 8.5;
  ws1.getColumn(2).width = 13.5;
  for (let c = 3; c <= 33; c++) {
    ws1.getColumn(c).width = 5.8;
  }
  ws1.getColumn(34).width = 18;
  ws1.getColumn(35).width = 34;

  // Row 1: Main Title Banner
  const titleRow = ws1.addRow([`${year}년도 고리 3,4호기 HP 교대근무표 (84일 9인 원형 큐)`]);
  ws1.mergeCells(titleRow.number, 1, titleRow.number, TOTAL_COLS);
  titleRow.height = 30;
  const titleCell = titleRow.getCell(1);
  titleCell.font = { name: FONT_NAME, size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Row 2: Shift Legend Bar (exact MonthlyMatrix colors)
  const legendRow = ws1.addRow([]);
  legendRow.height = 22;
  const legendLabelCell = legendRow.getCell(1);
  ws1.mergeCells(legendRow.number, 1, legendRow.number, 2);
  legendLabelCell.value = '근무 범례';
  legendLabelCell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF334155' } };
  legendLabelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  legendLabelCell.alignment = { vertical: 'middle', horizontal: 'center' };
  legendLabelCell.border = { top: THIN_BORDER, bottom: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER };

  const legendItems: Array<{ label: string; visual: CellVisualStyle; span: number }> = [
    { label: 'D 주간', visual: getShiftExcelVisual('D'), span: 3 },
    { label: 'A 오후', visual: getShiftExcelVisual('A'), span: 3 },
    { label: 'N 야간', visual: getShiftExcelVisual('N'), span: 3 },
    { label: '3D/4D 통상Day', visual: getShiftExcelVisual('3D'), span: 4 },
    { label: '일근 방안부', visual: getShiftExcelVisual('일근'), span: 3 },
    { label: 'X 휴무', visual: getShiftExcelVisual('X'), span: 3 },
    { label: '연차·출장·교육(휴가)', visual: getShiftExcelVisual('연차'), span: 5 },
    { label: '+D/A/N대 (대근)', visual: getShiftExcelVisual('대근'), span: 4 },
  ];

  let legendCol = 3;
  for (const item of legendItems) {
    const startCol = legendCol;
    const endCol = legendCol + item.span - 1;
    ws1.mergeCells(legendRow.number, startCol, legendRow.number, endCol);
    const cell = legendRow.getCell(startCol);
    cell.value = item.label;
    cell.font = {
      name: FONT_NAME,
      size: 9,
      bold: true,
      color: { argb: item.visual.font },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: item.visual.fill },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: item.visual.border || 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: item.visual.border || 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: item.visual.border || 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: item.visual.border || 'FFCBD5E1' } },
    };
    legendCol = endCol + 1;
  }

  ws1.addRow([]); // Spacer row

  // Render each month block
  for (const m of dynamicMonths) {
    const visibleMembers = m.members.filter(
      (mem) => !(year === 2027 && mem.name.includes('지원'))
    );
    if (visibleMembers.length === 0) continue;

    const monthStr = String(m.month).padStart(2, '0');
    const dayCount = m.days.length;

    // Month Banner Row
    const monthBannerRow = ws1.addRow([`${year}년 ${m.month}월 교대근무표 (${dayCount}일)`]);
    ws1.mergeCells(monthBannerRow.number, 1, monthBannerRow.number, TOTAL_COLS);
    monthBannerRow.height = 23;
    const mbCell = monthBannerRow.getCell(1);
    mbCell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: 'FF0F172A' } };
    mbCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    mbCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    mbCell.border = {
      top: MEDIUM_DIVIDER,
      bottom: THIN_BORDER,
      left: THIN_BORDER,
      right: THIN_BORDER,
    };

    // Header Row 1: 호기 | 성명 | 1..dayCount | (padding to 31) | 월 합계 (D/A/N) | 비고
    const headerRow1Values: any[] = ['호기', '성명'];
    for (let i = 0; i < 31; i++) {
      headerRow1Values.push(i < dayCount ? m.days[i] : '');
    }
    headerRow1Values.push('월 합계 (D/A/N)', '비고');
    const h1 = ws1.addRow(headerRow1Values);
    h1.height = 21;

    // Header Row 2: 84일 주기 | 요일 | 금,토,일... | (padding) | 총 근무일 | 운영 특이사항
    const headerRow2Values: any[] = ['84일 주기', '요일'];
    for (let i = 0; i < 31; i++) {
      headerRow2Values.push(i < dayCount ? m.dows[i] : '');
    }
    headerRow2Values.push('총 근무일', '운영 특이사항');
    const h2 = ws1.addRow(headerRow2Values);
    h2.height = 19;

    // Style Header Row 1 & Row 2
    for (let c = 1; c <= TOTAL_COLS; c++) {
      const c1 = h1.getCell(c);
      const c2 = h2.getCell(c);

      if (c <= 2 || c >= 34) {
        c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCFBF1' } };
        c1.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
        c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDFA' } };
        c2.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF334155' } };
      } else {
        const dayIdx = c - 3;
        const dayNum = m.days[dayIdx];
        const dow = m.dows[dayIdx] || '';
        const dateStr = dayNum
          ? `${year}-${monthStr}-${String(dayNum).padStart(2, '0')}`
          : '';
        const isHol = dateStr ? isHoliday(dateStr) : false;
        const isSun = dow === '일';
        const isSat = dow === '토';

        if (!dayNum) {
          c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        } else if (isHol || isSun) {
          c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
          c1.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF9F1239' } };
          c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF1F2' } };
          c2.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FFBE123C' } };
        } else if (isSat) {
          c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
          c1.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF1E40AF' } };
          c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
          c2.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF1D4ED8' } };
        } else {
          c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDFA' } };
          c1.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
          c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          c2.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF334155' } };
        }
      }

      c1.alignment = { vertical: 'middle', horizontal: 'center' };
      c2.alignment = { vertical: 'middle', horizontal: 'center' };
      c1.border = { top: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };
      c2.border = { top: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER, bottom: HEADER_BOTTOM_BORDER };
    }

    // Member Rows
    const firstMemberRowNum = ws1.rowCount + 1;
    let prevUnit: string | null = null;

    for (let memIdx = 0; memIdx < visibleMembers.length; memIdx++) {
      const mem = visibleMembers[memIdx];
      const isUnitBoundary = prevUnit !== null && prevUnit !== mem.unit;
      prevUnit = mem.unit;

      const displayName = getAnonymizedName(mem.name, anonymize);
      const nameWithSlot = mem.slotNo ? `${displayName} (S${mem.slotNo})` : displayName;
      const summaryText = `${mem.dCount}D / ${mem.aCount}A / ${mem.nCount}N (${mem.totalWork}일)`;

      const rowValues: any[] = [mem.unitLabel, nameWithSlot];
      for (let i = 0; i < 31; i++) {
        rowValues.push(i < mem.shifts.length ? mem.shifts[i].code : '');
      }
      rowValues.push(summaryText, memIdx === 0 ? m.remark || '' : '');

      const excelRow = ws1.addRow(rowValues);
      let hasMultiLineCell = false;

      const topBorder = isUnitBoundary ? MEDIUM_DIVIDER : THIN_BORDER;

      // Col 1: Unit badge
      const unitCell = excelRow.getCell(1);
      const isUnit3 = mem.unit === '3';
      unitCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isUnit3 ? 'FFDBEAFE' : 'FFD1FAE5' },
      };
      unitCell.font = {
        name: FONT_NAME,
        size: 9,
        bold: true,
        color: { argb: isUnit3 ? 'FF1E3A8A' : 'FF064E3B' },
      };
      unitCell.alignment = { vertical: 'middle', horizontal: 'center' };
      unitCell.border = { top: topBorder, left: THIN_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };

      // Col 2: Member Name
      const nameCell = excelRow.getCell(2);
      nameCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: memIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      nameCell.font = { name: FONT_NAME, size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
      nameCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      nameCell.border = { top: topBorder, left: THIN_BORDER, right: HEADER_BOTTOM_BORDER, bottom: THIN_BORDER };

      // Cols 3..33: Daily shift cells
      for (let i = 0; i < 31; i++) {
        const cell = excelRow.getCell(3 + i);
        if (i >= mem.shifts.length) {
          cell.value = '';
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          cell.border = { top: topBorder, left: THIN_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };
          continue;
        }

        const shiftItem = mem.shifts[i];
        const code = String(shiftItem.code || '-');
        const origCode =
          shiftItem.originalCode && shiftItem.originalCode !== '연차'
            ? String(shiftItem.originalCode)
            : code;

        const lookupSlotNo = mem.originalSlotNo || mem.slotNo;
        const cellRec = lookupSlotNo
          ? workRecordMap[`${shiftItem.dateStr}_${lookupSlotNo}`]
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
        const isManualLeaveOnly = !leaveRec && code === '연차';

        if (leaveRec && reliefRec) {
          hasMultiLineCell = true;
          const reliefChip = getReliefChipText(reliefRec, mem.unit);
          cell.value = {
            richText: [
              { text: `${shortLeaveLabel}\n`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FFBE123C' } } },
              { text: `+${reliefChip}`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF3730A3' } } },
            ],
          };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
          cell.border = { top: topBorder, left: THIN_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };
        } else if (leaveRec || isManualLeaveOnly) {
          hasMultiLineCell = true;
          const baseOrig =
            origCode && origCode !== '연차'
              ? origCode
              : leaveRec?.own_scheduled_shift || '';
          const leaveText = leaveRec ? shortLeaveLabel : '연차';
          if (baseOrig && baseOrig !== '연차') {
            cell.value = {
              richText: [
                {
                  text: `${baseOrig}\n`,
                  font: { name: FONT_NAME, size: 8, bold: true, strike: true, color: { argb: 'FF64748B' } },
                },
                {
                  text: leaveText,
                  font: { name: FONT_NAME, size: 9, bold: true, color: { argb: 'FFBE123C' } },
                },
              ],
            };
          } else {
            cell.value = leaveText;
            cell.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: 'FFBE123C' } };
          }
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
          cell.border = {
            top: isUnitBoundary ? MEDIUM_DIVIDER : { style: 'thin', color: { argb: 'FFF43F5E' } },
            left: { style: 'thin', color: { argb: 'FFF43F5E' } },
            right: { style: 'thin', color: { argb: 'FFF43F5E' } },
            bottom: { style: 'thin', color: { argb: 'FFF43F5E' } },
          };
        } else if (reliefRec) {
          const reliefChip = getReliefChipText(reliefRec, mem.unit);
          if (origCode === 'X') {
            cell.value = reliefChip;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
            cell.font = { name: FONT_NAME, size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
            cell.border = {
              top: isUnitBoundary ? MEDIUM_DIVIDER : { style: 'thin', color: { argb: 'FF4338CA' } },
              left: { style: 'thin', color: { argb: 'FF4338CA' } },
              right: { style: 'thin', color: { argb: 'FF4338CA' } },
              bottom: { style: 'thin', color: { argb: 'FF4338CA' } },
            };
          } else {
            hasMultiLineCell = true;
            const visual = getShiftExcelVisual(origCode);
            cell.value = {
              richText: [
                { text: `${origCode}\n`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: visual.font } } },
                { text: `+${reliefChip}`, font: { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF3730A3' } } },
              ],
            };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
            cell.border = {
              top: isUnitBoundary ? MEDIUM_DIVIDER : { style: 'thin', color: { argb: 'FF6366F1' } },
              left: { style: 'thin', color: { argb: 'FF6366F1' } },
              right: { style: 'thin', color: { argb: 'FF6366F1' } },
              bottom: { style: 'thin', color: { argb: 'FF6366F1' } },
            };
          }
        } else {
          const visual = getShiftExcelVisual(code);
          cell.value = code;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: visual.fill } };
          cell.font = {
            name: FONT_NAME,
            size: 9.5,
            bold: Boolean(visual.bold),
            color: { argb: visual.font },
          };
          cell.border = {
            top: isUnitBoundary ? MEDIUM_DIVIDER : { style: 'thin', color: { argb: visual.border || 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: visual.border || 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: visual.border || 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: visual.border || 'FFCBD5E1' } },
          };
        }

        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      }

      // Col 34: Monthly summary
      const sumCell = excelRow.getCell(34);
      sumCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: memIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF' },
      };
      sumCell.font = { name: FONT_NAME, size: 8.5, bold: true, color: { argb: 'FF334155' } };
      sumCell.alignment = { vertical: 'middle', horizontal: 'center' };
      sumCell.border = { top: topBorder, left: HEADER_BOTTOM_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };

      // Col 35: Remark cell (border set before merge)
      const remCell = excelRow.getCell(35);
      remCell.border = { top: THIN_BORDER, left: THIN_BORDER, right: THIN_BORDER, bottom: THIN_BORDER };

      excelRow.height = hasMultiLineCell ? 28 : 21;
    }

    // Merge Remark column across all member rows of this month
    const lastMemberRowNum = ws1.rowCount;
    if (lastMemberRowNum >= firstMemberRowNum) {
      if (lastMemberRowNum > firstMemberRowNum) {
        ws1.mergeCells(firstMemberRowNum, 35, lastMemberRowNum, 35);
      }
      const mergedRemarkCell = ws1.getCell(firstMemberRowNum, 35);
      mergedRemarkCell.value = m.remark || '-';
      mergedRemarkCell.font = {
        name: FONT_NAME,
        size: 8.5,
        bold: false,
        color: { argb: m.remark ? 'FF78350F' : 'FF94A3B8' },
      };
      mergedRemarkCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: m.remark ? 'FFFFFBEB' : 'FFFFFFFF' },
      };
      mergedRemarkCell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      mergedRemarkCell.border = {
        top: THIN_BORDER,
        left: THIN_BORDER,
        right: THIN_BORDER,
        bottom: THIN_BORDER,
      };
    }

    ws1.addRow([]); // Blank separator between months
  }

  // =========================================================================
  // Sheet 2 & 3: Styled Comparison & Timeline Sheets
  // =========================================================================
  if (year === 2027) {
    const ws2 = wb.addWorksheet('2026vs2027_근무일수_비교');
    styleInfoSheet(ws2, master2027Data.comparisonTable, 'FF1E3A8A');

    const ws3 = wb.addWorksheet('2027년_통상Day_순환일정');
    styleInfoSheet(ws3, master2027Data.timelineTable, 'FF0F766E');
  } else {
    const ws2 = wb.addWorksheet('2026년_개인별_근무통계');
    styleInfoSheet(ws2, master2026Data.comparisonTable, 'FF0F766E');
  }

  return wb;
}

export async function exportScheduleToExcel(
  schedule2026: DaySchedule[],
  schedule2027: DaySchedule[],
  year: number = 2027,
  slotMembers: SlotMemberData[] = DEFAULT_SLOT_MEMBERS,
  overrides: Record<string, ShiftCode> = {},
  options: ExportExcelOptions = {}
): Promise<void> {
  const wb = await buildStyledScheduleWorkbook(
    schedule2026,
    schedule2027,
    year,
    slotMembers,
    overrides,
    options
  );

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RadShift_K34_${year}년_HP교대근무표.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
