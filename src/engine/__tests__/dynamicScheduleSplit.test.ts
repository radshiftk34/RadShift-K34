import { describe, it, expect } from 'vitest';
import { ShiftEngine } from '../shiftEngine';
import { buildDynamicMasterMonths } from '../dynamicScheduleService';
import { DEFAULT_SLOT_MEMBERS, SlotMemberData } from '../../data/slotMembersData';

describe('buildDynamicMasterMonths — dynamic mid-month handover splitting from slotMembers', () => {
  it('splits Feb 2027 into 이은경 (2/1~2/26) and 이재겸 (2/27~2/28) and keeps Mar 2027 as a single 이재겸 row', () => {
    const customMembers: SlotMemberData[] = [
      ...DEFAULT_SLOT_MEMBERS.filter((m) => m.slotNo !== 1),
      {
        id: 'slot-1-choi',
        slotNo: 1,
        unit: '3호기',
        name: '최창호',
        phone: '010-1123-1001',
        telegramId: '@choi_hp',
        email: 'choi@khnp.co.kr',
        workStartDate: '2026-01-01',
        workEndDate: '2026-12-31',
        status: '재직중',
        role: 'L2_HP',
        accountStatus: 'approved',
      },
      {
        id: 'slot-1-jeong',
        slotNo: 1,
        unit: '3호기',
        name: '정영철',
        phone: '010-7182-1001',
        telegramId: '@jeong_yc',
        email: 'jeong_yc@khnp.co.kr',
        workStartDate: '2027-01-01',
        workEndDate: '2027-01-31',
        status: '재직중',
        role: 'L2_HP',
        accountStatus: 'approved',
      },
      {
        id: 'slot-1-lee-ek',
        slotNo: 1,
        unit: '3호기',
        name: '이은경',
        phone: '010-',
        telegramId: '@',
        email: '@khnp.co.kr',
        workStartDate: '2027-02-01',
        workEndDate: '2027-02-26',
        status: '재직중',
        role: 'L2_HP',
        accountStatus: 'approved',
      },
      {
        id: 'slot-1-lee-jg',
        slotNo: 1,
        unit: '3호기',
        name: '이재겸',
        phone: '010-',
        telegramId: '@',
        email: '@khnp.co.kr',
        workStartDate: '2027-02-27',
        workEndDate: '9999-12-31',
        status: '재직중',
        role: 'L2_HP',
        accountStatus: 'approved',
      },
    ];

    const engine = new ShiftEngine();
    const s2027 = engine.generateSchedule('2027-01-01', '2027-12-31', 'NORMAL_9', customMembers);
    const months = buildDynamicMasterMonths(s2027, 2027, customMembers);

    const feb = months.find((m) => m.month === 2)!;
    const febSlot1Rows = feb.members.filter((m) => m.originalSlotNo === 1);
    expect(febSlot1Rows.map((r) => r.name)).toEqual(['이은경', '이재겸']);

    const eunkyeong = febSlot1Rows[0];
    const jaegyeomFeb = febSlot1Rows[1];
    // 2/1 ~ 2/26 active for 이은경, 2/27 ~ 2/28 blank
    expect(eunkyeong.shifts[0].code).not.toBe('-');
    expect(eunkyeong.shifts[25].code).not.toBe('-'); // Feb 26
    expect(eunkyeong.shifts[26].code).toBe('-'); // Feb 27
    expect(eunkyeong.shifts[27].code).toBe('-'); // Feb 28

    // 2/1 ~ 2/26 blank for 이재겸, 2/27 ~ 2/28 active
    expect(jaegyeomFeb.shifts[0].code).toBe('-');
    expect(jaegyeomFeb.shifts[25].code).toBe('-'); // Feb 26
    expect(jaegyeomFeb.shifts[26].code).not.toBe('-'); // Feb 27
    expect(jaegyeomFeb.shifts[27].code).not.toBe('-'); // Feb 28

    // March 2027 should have ONLY ONE row for 이재겸 (no duplicate split!)
    const mar = months.find((m) => m.month === 3)!;
    const marSlot1Rows = mar.members.filter((m) => m.originalSlotNo === 1);
    expect(marSlot1Rows.map((r) => r.name)).toEqual(['이재겸']);
    expect(marSlot1Rows[0].shifts.every((s) => s.code !== '-')).toBe(true);
  });
});
