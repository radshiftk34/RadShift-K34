import { describe, it, expect } from 'vitest';
import {
  resolvePairedOverrideRestore,
  synthesizeWorkRecordsFromRemoteOverrides,
} from '../workRecordsService';
import { ShiftCode } from '../../engine/types';
import { WorkRecord } from '../../engine/reliefEngine';

function makeRecord(overrides: Partial<WorkRecord>): WorkRecord {
  return {
    id: 'rec-1',
    date: '2026-12-22',
    worker_name: '김철수',
    slot_no: 3,
    record_type: 'LEAVE',
    sub_type: '출장',
    time_range: null,
    relief_shift: null,
    own_scheduled_shift: 'D',
    unit_no: 3,
    matched_counterpart: '박영희',
    same_unit_match: true,
    comp_type: 'OT_PAY',
    status: 'APPROVED',
    ...overrides,
  };
}

describe('resolvePairedOverrideRestore', () => {
  it('restores both LEAVE and RELIEF overrides and removes both WorkRecords when restoring the LEAVE person (via pair_id)', () => {
    const overrides: Record<string, ShiftCode> = {
      '2026-12-22_3': '연차',
      '2026-12-22_1': 'D',
    };
    const workRecords: WorkRecord[] = [
      makeRecord({
        id: 'leave-1',
        slot_no: 3,
        worker_name: '김철수',
        record_type: 'LEAVE',
        sub_type: '출장',
        matched_counterpart: '박영희',
        pair_id: 'pair-1',
      }),
      makeRecord({
        id: 'relief-1',
        slot_no: 1,
        worker_name: '박영희',
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'D',
        own_scheduled_shift: 'X',
        matched_counterpart: '김철수',
        pair_id: 'pair-1',
      }),
    ];

    const res = resolvePairedOverrideRestore('2026-12-22_3', overrides, workRecords);
    expect(res.nextOverrides).toEqual({});
    expect(res.nextWorkRecords).toEqual([]);
    expect(res.removedOverrideKeys.sort()).toEqual(['2026-12-22_1', '2026-12-22_3']);
    expect(res.removedRecordIds.sort()).toEqual(['leave-1', 'relief-1']);
  });

  it('restores both LEAVE and RELIEF overrides and removes both WorkRecords when restoring the RELIEF person', () => {
    const overrides: Record<string, ShiftCode> = {
      '2026-12-22_3': '연차',
      '2026-12-22_1': 'D',
    };
    const workRecords: WorkRecord[] = [
      makeRecord({
        id: 'leave-1',
        slot_no: 3,
        worker_name: '김철수',
        record_type: 'LEAVE',
        sub_type: '출장',
        matched_counterpart: '박영희',
        pair_id: 'pair-1',
      }),
      makeRecord({
        id: 'relief-1',
        slot_no: 1,
        worker_name: '박영희',
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'D',
        own_scheduled_shift: 'X',
        matched_counterpart: '김철수',
        pair_id: 'pair-1',
      }),
    ];

    const res = resolvePairedOverrideRestore('2026-12-22_1', overrides, workRecords);
    expect(res.nextOverrides).toEqual({});
    expect(res.nextWorkRecords).toEqual([]);
    expect(res.removedOverrideKeys.sort()).toEqual(['2026-12-22_1', '2026-12-22_3']);
    expect(res.removedRecordIds.sort()).toEqual(['leave-1', 'relief-1']);
  });

  it('matches legacy records without pair_id using matched_counterpart and leaves unrelated pairs intact', () => {
    const overrides: Record<string, ShiftCode> = {
      '2026-12-22_3': '연차',
      '2026-12-22_1': 'D',
      '2026-12-22_5': '연차',
      '2026-12-22_7': 'A',
    };
    const workRecords: WorkRecord[] = [
      makeRecord({
        id: 'leave-a',
        slot_no: 3,
        worker_name: 'HP-03',
        record_type: 'LEAVE',
        sub_type: '연차휴가',
        matched_counterpart: 'HP-01',
      }),
      makeRecord({
        id: 'relief-a',
        slot_no: 1,
        worker_name: 'HP-01',
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'D',
        matched_counterpart: 'HP-03',
      }),
      makeRecord({
        id: 'leave-b',
        slot_no: 5,
        worker_name: 'HP-05',
        record_type: 'LEAVE',
        sub_type: '출장',
        matched_counterpart: 'HP-07',
      }),
      makeRecord({
        id: 'relief-b',
        slot_no: 7,
        worker_name: 'HP-07',
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'A',
        matched_counterpart: 'HP-05',
      }),
    ];

    const res = resolvePairedOverrideRestore('2026-12-22_5', overrides, workRecords);
    expect(res.nextOverrides).toEqual({
      '2026-12-22_3': '연차',
      '2026-12-22_1': 'D',
    });
    expect(res.nextWorkRecords.map((r) => r.id).sort()).toEqual(['leave-a', 'relief-a']);
  });

  it('falls back to pairing a unique LEAVE <-> RELIEF override on the same date when workRecords are empty', () => {
    const overrides: Record<string, ShiftCode> = {
      '2026-12-22_3': '연차',
      '2026-12-22_2': 'N',
    };

    const res = resolvePairedOverrideRestore('2026-12-22_2', overrides, []);
    expect(res.nextOverrides).toEqual({});
    expect(res.removedOverrideKeys.sort()).toEqual(['2026-12-22_2', '2026-12-22_3']);
  });

  it('restores paired workRecords and returns both targetOverrideKeys for remote DB cleanup even when local overrides are empty after refresh', () => {
    const workRecords: WorkRecord[] = [
      makeRecord({
        id: 'leave-2027',
        date: '2027-01-05',
        slot_no: 5,
        worker_name: '박상현',
        record_type: 'LEAVE',
        sub_type: '연차휴가',
        matched_counterpart: '송명관',
      }),
      makeRecord({
        id: 'relief-2027',
        date: '2027-01-05',
        slot_no: 9,
        worker_name: '송명관',
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        relief_shift: 'N',
        matched_counterpart: '박상현',
      }),
    ];

    const res = resolvePairedOverrideRestore('2027-01-05_5', {}, workRecords, undefined, 'leave-2027');
    expect(res.nextWorkRecords).toEqual([]);
    expect(res.removedRecordIds.sort()).toEqual(['leave-2027', 'relief-2027']);
    expect(res.targetOverrideKeys.sort()).toEqual(['2027-01-05_5', '2027-01-05_9']);
  });
});

describe('synthesizeWorkRecordsFromRemoteOverrides', () => {
  it('reconstructs paired LEAVE (출장) and RELIEF (N) WorkRecords from Supabase shift_overrides note metadata', () => {
    const rows = [
      {
        cell_key: '2027-01-05_5',
        target_date: '2027-01-05',
        slot_no: 5,
        member_name: '박상현',
        orig_code: 'N',
        new_code: '연차' as ShiftCode,
        note: '출장 (대근: S9)',
      },
      {
        cell_key: '2027-01-05_9',
        target_date: '2027-01-05',
        slot_no: 9,
        member_name: '송명관',
        orig_code: 'X',
        new_code: 'N' as ShiftCode,
        note: '대근 투입 [N] (결원: S5)',
      },
    ];

    const hydrated = synthesizeWorkRecordsFromRemoteOverrides(rows, []);
    expect(hydrated).toHaveLength(2);
    const leave = hydrated.find((r) => r.record_type === 'LEAVE')!;
    const relief = hydrated.find((r) => r.record_type === 'RELIEF')!;
    expect(leave.sub_type).toBe('출장');
    expect(leave.matched_counterpart).toBe('송명관');
    expect(relief.relief_shift).toBe('N');
    expect(relief.matched_counterpart).toBe('박상현');
    expect(leave.pair_id).toBeTruthy();
    expect(leave.pair_id).toBe(relief.pair_id);
  });
});
