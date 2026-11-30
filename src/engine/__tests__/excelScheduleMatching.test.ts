import { describe, it, expect } from 'vitest';
import { ShiftEngine } from '../shiftEngine';
import { buildDynamicMasterMonths } from '../dynamicScheduleService';
import { DEFAULT_SLOT_MEMBERS, SlotMemberData } from '../../data/slotMembersData';

describe('2027 Excel Schedule Strict Matching and Realtime slotMembers Reactivity', () => {
  const engine = new ShiftEngine();
  const schedule2027 = engine.generateSchedule('2027-01-01', '2027-12-31', 'NORMAL_9');

  it('matches Excel April: Im Won-taek is split into Unit 3 (4/1~4/25) and Unit 4 (4/26~4/30)', () => {
    const months = buildDynamicMasterMonths(schedule2027, 2027, DEFAULT_SLOT_MEMBERS);
    const apr = months.find((m) => m.month === 4);
    expect(apr).toBeDefined();

    // In April, Im Won-taek has 2 rows
    const imRows = apr!.members.filter((mem) => mem.name === '임원택');
    expect(imRows.length).toBe(2);

    const im3U = imRows.find((r) => r.unit === '3');
    const im4U = imRows.find((r) => r.unit === '4');
    expect(im3U).toBeDefined();
    expect(im4U).toBeDefined();

    // 3U: active 4/1~4/25, 4/26~30 is '-'
    expect(im3U!.shifts[24].dateStr).toBe('2027-04-25');
    expect(im3U!.shifts[24].code).not.toBe('-'); // 4/25 has active shift
    expect(im3U!.shifts[25].dateStr).toBe('2027-04-26');
    expect(im3U!.shifts[25].code).toBe('-'); // 4/26 blank

    // 4U: 4/1~4/25 is '-', active 4/26~4/30 ('D', 'D', 'X', 'A', 'A')
    expect(im4U!.shifts[24].dateStr).toBe('2027-04-25');
    expect(im4U!.shifts[24].code).toBe('-'); // 4/25 blank
    expect(im4U!.shifts[25].dateStr).toBe('2027-04-26');
    expect(im4U!.shifts[25].code).toBe('D'); // 4/26 'D'
    expect(im4U!.shifts[26].code).toBe('D'); // 4/27 'D'
  });

  it('matches Excel July: Shin Uk-je is Row 1 of Unit 3 starting July 1st, Unit 3 has 5 members, Unit 4 has 4 members', () => {
    const months = buildDynamicMasterMonths(schedule2027, 2027, DEFAULT_SLOT_MEMBERS);
    const jul = months.find((m) => m.month === 7);
    expect(jul).toBeDefined();

    expect(jul!.members.length).toBe(9);
    expect(jul!.members[0].unit).toBe('3');
    expect(jul!.members[0].name).toBe('신욱제');
    expect(jul!.members[0].slotNo).toBe(1);

    const unit3Members = jul!.members.filter((m) => m.unit === '3');
    const unit4Members = jul!.members.filter((m) => m.unit === '4');
    expect(unit3Members.length).toBe(5);
    expect(unit4Members.length).toBe(4);

    expect(unit3Members.map((m) => m.name)).toEqual([
      '신욱제',
      '송명관',
      '이재겸',
      '손정기',
      '박경욱',
    ]);
    expect(unit4Members.map((m) => m.name)).toEqual([
      '임원택',
      '박상현',
      '권재호',
      '이근현',
    ]);
  });

  it('matches Excel October: Park Gyeong-uk is split into Unit 3 (10/1~10/10) and Unit 4 (10/11~10/31)', () => {
    const months = buildDynamicMasterMonths(schedule2027, 2027, DEFAULT_SLOT_MEMBERS);
    const oct = months.find((m) => m.month === 10);
    expect(oct).toBeDefined();

    // In October, Park Gyeong-uk has 2 rows
    const parkRows = oct!.members.filter((mem) => mem.name === '박경욱');
    expect(parkRows.length).toBe(2);

    const park3U = parkRows.find((r) => r.unit === '3');
    const park4U = parkRows.find((r) => r.unit === '4');
    expect(park3U).toBeDefined();
    expect(park4U).toBeDefined();

    // 3U: active 10/1~10/10, 10/11~31 is '-'
    expect(park3U!.shifts[9].dateStr).toBe('2027-10-10');
    expect(park3U!.shifts[9].code).not.toBe('-');
    expect(park3U!.shifts[10].dateStr).toBe('2027-10-11');
    expect(park3U!.shifts[10].code).toBe('-');

    // 4U: 10/1~10/10 is '-', active 10/11~10/31 ('D', 'D', 'X', 'A', 'A', 'A', 'X', 'N', 'N', 'N'...)
    expect(park4U!.shifts[9].dateStr).toBe('2027-10-10');
    expect(park4U!.shifts[9].code).toBe('-');
    expect(park4U!.shifts[10].dateStr).toBe('2027-10-11');
    expect(park4U!.shifts[10].code).toBe('D');
    expect(park4U!.shifts[11].code).toBe('D');
  });

  it('reflects realtime modifications in slotMembers SSOT immediately', () => {
    // Clone slotMembers and modify Slot 1 name to '홍길동' and Slot 2 to '김철수'
    const modifiedSlots: SlotMemberData[] = DEFAULT_SLOT_MEMBERS.map((m) => {
      if (m.slotNo === 1 && m.name === '정영철') {
        return { ...m, name: '홍길동' };
      }
      if (m.slotNo === 2 && m.name === '손정기') {
        return { ...m, name: '김철수' };
      }
      return m;
    });

    const months = buildDynamicMasterMonths(schedule2027, 2027, modifiedSlots);

    // January: Slot 1 should be '홍길동', Slot 2 should be '김철수'
    const jan = months.find((m) => m.month === 1)!;
    expect(jan.members[0].name).toBe('홍길동');
    expect(jan.members[1].name).toBe('김철수');

    // February: Slot 2 is base 1 ('홍길동'), Slot 3 is base 2 ('김철수')
    const feb = months.find((m) => m.month === 2)!;
    expect(feb.members[1].name).toBe('홍길동');
    expect(feb.members[2].name).toBe('김철수');

    // March: split row 1 should be '홍길동', row 2 should be '이재겸'
    const mar = months.find((m) => m.month === 3)!;
    expect(mar.members[1].name).toBe('홍길동');
    expect(mar.members[2].name).toBe('이재겸');
  });

  it('displays concise official statutory holidays in remarks matching Excel', () => {
    const months = buildDynamicMasterMonths(schedule2027, 2027, DEFAULT_SLOT_MEMBERS);

    expect(months[0].remark).toBe('○ 1/1: 신정');
    expect(months[1].remark).toBe('○ 2/6~2/9: 설날');
    expect(months[2].remark).toBe('○ 3/1: 3.1절');
    expect(months[3].remark).toBe(''); // 4월 비고 없음
    expect(months[4].remark).toBe('○ 5/1: 근로자의날\n○ 5/5: 어린이날\n○ 5/13: 부처님오신날');
    expect(months[5].remark).toBe('○ 6/6: 현충일');
    expect(months[6].remark).toBe(''); // 7월 비고 없음
    expect(months[7].remark).toBe('○ 8/15: 광복절\n○ 8/16: 대체공휴일');
    expect(months[8].remark).toBe('○ 9/14~9/16: 추석');
    expect(months[9].remark).toBe('○ 10/3: 개천절\n○ 10/5: 대체공휴일\n○ 10/9: 한글날');
    expect(months[10].remark).toBe(''); // 11월 비고 없음
    expect(months[11].remark).toBe('○ 12/25: 성탄절\n○ 12/27: 대체공휴일');
  });
});
