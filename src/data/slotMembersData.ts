import { UserRole } from '../services/supabaseClient';

export interface SlotMemberData {
  id: string; // unique ID
  slotNo: number; // 1 to 9
  unit: '3호기' | '4호기';
  name: string;
  phone: string;
  telegramId: string;
  email: string;
  workStartDate: string; // YYYY-MM-DD
  workEndDate: string; // YYYY-MM-DD (기본: 9999-12-31)
  terminationReason: string;
  status: '재직중' | '교체완료' | '임금피크' | '퇴직' | '결원';
  role: UserRole;
  accountStatus: 'approved' | 'pending' | 'rejected';
}

export const DEFAULT_SLOT_MEMBERS: SlotMemberData[] = [
  // Slot 1 (① 위치): 2026 최창호 -> 2027-01-01~03-07 정영철 -> 2027-03-08~ 이재겸
  {
    id: 'm-1-2026',
    slotNo: 1,
    unit: '3호기',
    name: '최창호',
    phone: '010-1123-1001',
    telegramId: '@choi_hp',
    email: 'choi@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '2026-12-31',
    terminationReason: '2026년 고정순번 ① (2027년 퇴직/교체)',
    status: '교체완료',
    role: 'L2_HP',
    accountStatus: 'approved',
  },
  {
    id: 'm-1-2027',
    slotNo: 1,
    unit: '3호기',
    name: '정영철',
    phone: '010-7182-1001',
    telegramId: '@jeong_yc',
    email: 'jeong_yc@khnp.co.kr',
    workStartDate: '2027-01-01',
    workEndDate: '2027-03-07',
    terminationReason: '2027-01-01 최창호 후임 신규 교체 투입 (정상 9인 체제)',
    status: '재직중',
    role: 'L2_HP',
    accountStatus: 'approved',
  },
  {
    id: 'm-1-2027-lee',
    slotNo: 1,
    unit: '3호기',
    name: '이재겸',
    phone: '010-3841-8888',
    telegramId: '@lee_jk',
    email: 'lee_jk@khnp.co.kr',
    workStartDate: '2027-03-08',
    workEndDate: '9999-12-31',
    terminationReason: '2027-03-08 부터 정영철 과장 자리에 투입',
    status: '재직중',
    role: 'L2_HP',
    accountStatus: 'approved',
  },

  // Slot 2 (② 위치): 손정기
  {
    id: 'm-2',
    slotNo: 2,
    unit: '3호기',
    name: '손정기',
    phone: '010-5923-2002',
    telegramId: '@son_hp',
    email: 'son@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무)',
    status: '재직중',
    role: 'L2_HP',
    accountStatus: 'approved',
  },

  // Slot 3 (③ 위치): 박경욱
  {
    id: 'm-3',
    slotNo: 3,
    unit: '3호기',
    name: '박경욱',
    phone: '010-8274-3003',
    telegramId: '@park_hp',
    email: 'park@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무)',
    status: '재직중',
    role: 'L1_VIEWER',
    accountStatus: 'approved',
  },

  // Slot 4 (④ 위치): 임원택
  {
    id: 'm-4',
    slotNo: 4,
    unit: '3호기',
    name: '임원택',
    phone: '010-4491-4004',
    telegramId: '@lim_hp',
    email: 'lim@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무)',
    status: '재직중',
    role: 'L2_HP',
    accountStatus: 'approved',
  },

  // Slot 5 (⑤ 위치): 2026 나상흠 -> 2027 박상현
  {
    id: 'm-5-2026',
    slotNo: 5,
    unit: '4호기',
    name: '나상흠',
    phone: '010-5512-5001',
    telegramId: '@na_hp',
    email: 'na@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '2026-12-31',
    terminationReason: '2026년 고정순번 ⑤ (2026말 정년퇴직)',
    status: '퇴직',
    role: 'L2_HP',
    accountStatus: 'approved',
  },
  {
    id: 'm-5-2027',
    slotNo: 5,
    unit: '4호기',
    name: '박상현',
    phone: '010-7712-5005',
    telegramId: '@park_sh',
    email: 'sanghyunpark@khnp.co.kr',
    workStartDate: '2027-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '2027-01-01 나상흠 후임 임피 교체 투입 (L3 관리자 · 사번 14196374)',
    status: '임금피크',
    role: 'L3_ADMIN',
    accountStatus: 'approved',
  },

  // Slot 6 (⑥ 위치): 권재호
  {
    id: 'm-6',
    slotNo: 6,
    unit: '4호기',
    name: '권재호',
    phone: '010-6318-6006',
    telegramId: '@kwon_hp',
    email: 'kwon@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무)',
    status: '재직중',
    role: 'L1_VIEWER',
    accountStatus: 'approved',
  },

  // Slot 7 (⑦ 위치): 이근현
  {
    id: 'm-7',
    slotNo: 7,
    unit: '4호기',
    name: '이근현',
    phone: '010-9182-7007',
    telegramId: '@lee_hp',
    email: 'lee@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무)',
    status: '재직중',
    role: 'L1_VIEWER',
    accountStatus: 'approved',
  },

  // Slot 8 (⑧ 위치): 신욱제
  {
    id: 'm-8-2026',
    slotNo: 8,
    unit: '4호기',
    name: '신욱제',
    phone: '010-3841-1008',
    telegramId: '@shin_hp',
    email: 'shin@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (고정순번 ⑧ 본래 슬롯)',
    status: '재직중',
    role: 'L2_HP',
    accountStatus: 'approved',
  },

  // Slot 9 (⑨ 위치): 송명관
  {
    id: 'm-9',
    slotNo: 9,
    unit: '4호기',
    name: '송명관',
    phone: '010-2234-9009',
    telegramId: '@song_hp',
    email: 'song@khnp.co.kr',
    workStartDate: '2026-01-01',
    workEndDate: '9999-12-31',
    terminationReason: '재직중 (정상 근무 / 통상Day)',
    status: '재직중',
    role: 'L3_ADMIN',
    accountStatus: 'approved',
  },
];

/**
 * Returns active member for given slot number and target date string (YYYY-MM-DD)
 */
export function getActiveMemberForSlot(
  members: SlotMemberData[],
  slotNo: number,
  targetDate: string
): SlotMemberData | undefined {
  const targetTime = new Date(targetDate + 'T00:00:00Z').getTime();

  // Find by date range match
  const matched = members.filter((m) => {
    if (m.slotNo !== slotNo) return false;
    const startTime = new Date(m.workStartDate + 'T00:00:00Z').getTime();
    const endTime = new Date((m.workEndDate || '9999-12-31') + 'T23:59:59Z').getTime();
    return targetTime >= startTime && targetTime <= endTime;
  });

  if (matched.length > 0) {
    return matched[0];
  }

  // Fallback to any member registered for this slot
  return members.find((m) => m.slotNo === slotNo);
}

/**
 * Helper to get 9 active members for a given target date ordered by slotNo (1 to 9)
 */
export function getRosterForDate(
  members: SlotMemberData[],
  targetDate: string
): Array<{ slotNo: number; name: string; unit: '3호기' | '4호기'; phone: string; email: string }> {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((slotNo) => {
    const active = getActiveMemberForSlot(members, slotNo, targetDate);
    return {
      slotNo,
      name: active?.name || `HP-0${slotNo}`,
      unit: active?.unit || (slotNo <= 4 ? '3호기' : '4호기'),
      phone: active?.phone || '',
      email: active?.email || '',
    };
  });
}
