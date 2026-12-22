import { describe, it, expect } from 'vitest';
import { ShiftEngine } from '../../engine/shiftEngine';
import { DEFAULT_SLOT_MEMBERS } from '../../data/slotMembersData';
import { buildStyledScheduleWorkbook } from '../excelExport';
import { WorkRecord } from '../../engine/reliefEngine';

describe('buildStyledScheduleWorkbook', () => {
  it('generates styled 2027 workbook with legend, shift colors, strikethrough leave, and relief badges', async () => {
    const engine = new ShiftEngine();
    const s2026 = engine.generateSchedule('2026-01-01', '2026-12-31', 'NORMAL_9', DEFAULT_SLOT_MEMBERS);
    const s2027 = engine.generateSchedule('2027-01-01', '2027-12-31', 'NORMAL_9', DEFAULT_SLOT_MEMBERS);

    const workRecords: WorkRecord[] = [
      {
        id: 'leave-1',
        date: '2027-01-05',
        worker_name: '박상현',
        slot_no: 5,
        record_type: 'LEAVE',
        sub_type: '출장',
        own_scheduled_shift: 'N',
        unit_no: 4,
        matched_counterpart: '송명관',
        same_unit_match: true,
        status: 'APPROVED',
      },
      {
        id: 'relief-1',
        date: '2027-01-05',
        worker_name: '송명관',
        slot_no: 9,
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'N',
        own_scheduled_shift: 'X',
        unit_no: 4,
        matched_counterpart: '박상현',
        same_unit_match: true,
        status: 'APPROVED',
      },
    ];

    const wb = await buildStyledScheduleWorkbook(
      s2026,
      s2027,
      2027,
      DEFAULT_SLOT_MEMBERS,
      { '2027-01-05_5': '연차', '2027-01-05_9': 'N' },
      { workRecords }
    );

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      '2027년_교대근무표',
      '2026vs2027_근무일수_비교',
      '2027년_통상Day_순환일정',
    ]);

    const ws1 = wb.getWorksheet('2027년_교대근무표')!;
    // Row 1 title banner has dark navy fill
    const titleFill = ws1.getRow(1).getCell(1).fill as any;
    expect(titleFill?.fgColor?.argb).toBe('FF0F172A');

    // Row 2 legend row exists
    expect(ws1.getRow(2).getCell(1).value).toBe('근무 범례');

    // Find 박상현 and 송명관 rows in January (rows 7..15) and inspect Jan 5 (col 3 + 4 = col 7)
    let leaveCell: any = null;
    let reliefCell: any = null;
    for (let r = 1; r <= 15; r++) {
      const nameVal = String(ws1.getRow(r).getCell(2).value || '');
      if (nameVal.includes('박상현')) {
        leaveCell = ws1.getRow(r).getCell(7); // Jan 5 = col 3 + (5 - 1)
      }
      if (nameVal.includes('송명관')) {
        reliefCell = ws1.getRow(r).getCell(7);
      }
    }

    expect(leaveCell).toBeTruthy();
    expect(leaveCell.value?.richText?.[0]?.font?.strike).toBe(true);
    expect(leaveCell.value?.richText?.[0]?.text).toBe('N\n');
    expect(leaveCell.value?.richText?.[1]?.text).toBe('출장');
    expect((leaveCell.fill as any)?.fgColor?.argb).toBe('FFFFE4E6');

    expect(reliefCell).toBeTruthy();
    expect(reliefCell.value).toBe('N대');
    expect((reliefCell.fill as any)?.fgColor?.argb).toBe('FF4F46E5');

    // Verify valid binary buffer generation
    const buf = await wb.xlsx.writeBuffer();
    expect(buf.byteLength).toBeGreaterThan(10_000);
  });
});
