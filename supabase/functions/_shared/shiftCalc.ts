// Shared deterministic RadShift_K34 schedule & formatting engine for Supabase Edge Functions
// Mirrors src/engine/shiftEngine.ts (NORMAL_9) + live Supabase rotation_slots, shift_overrides, work_records_history

export const CYCLE_12 = ['D', 'D', 'X', 'A', 'A', 'A', 'X', 'N', 'N', 'N', 'X', 'X'] as const;
export const ANCHOR_DATE_STR = '2025-12-29';
export const WEB_APP_URL = 'https://radshiftk34.github.io/RadShift-K34/';
export const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'] as const;

export interface SlotRow {
  slot_no: number;
  member_name: string;
  work_start_date?: string | null;
  work_end_date?: string | null;
}

export interface WorkRecordRow {
  record_date: string;
  slot_no: number;
  worker_name: string;
  record_type: 'LEAVE' | 'RELIEF';
  sub_type: string;
  relief_shift?: string | null;
  matched_counterpart?: string | null;
  unit_no?: number | null;
  status?: string | null;
}

export interface LiveRosterContext {
  slots: SlotRow[];
  overrides: Record<string, string>;
  workRecords: WorkRecordRow[];
}

export interface ComputedShiftCell {
  slotNo: number;
  memberName: string;
  unit: '3U' | '4U' | 'FLOAT';
  baseCode: string;
  effectiveCode: string;
  leave?: WorkRecordRow;
  relief?: WorkRecordRow;
}

const INITIAL_SLOTS: Array<{
  slotNo: number;
  initialName: string;
  initialUnit: '3U' | '4U' | 'FLOAT';
  initialPhase: number;
}> = [
  { slotNo: 1, initialName: '최창호', initialUnit: '4U', initialPhase: 3 },
  { slotNo: 2, initialName: '손정기', initialUnit: '4U', initialPhase: 6 },
  { slotNo: 3, initialName: '박경욱', initialUnit: '3U', initialPhase: 8 },
  { slotNo: 4, initialName: '임원택', initialUnit: '3U', initialPhase: 11 },
  { slotNo: 5, initialName: '나상흠', initialUnit: '3U', initialPhase: 2 },
  { slotNo: 6, initialName: '권재호', initialUnit: '3U', initialPhase: 5 },
  { slotNo: 7, initialName: '이근현', initialUnit: '4U', initialPhase: 9 },
  { slotNo: 8, initialName: '신욱제', initialUnit: '4U', initialPhase: 0 },
  { slotNo: 9, initialName: '송명관', initialUnit: 'FLOAT', initialPhase: 0 },
];

export function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getKstDateStr(offsetDays = 0): string {
  const now = new Date();
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000 + offsetDays * 86400000;
  return new Date(kstMs).toISOString().slice(0, 10);
}

export function addDays(dateStr: string, delta: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function getDaysBetween(startStr: string, targetStr: string): number {
  const start = new Date(startStr + 'T00:00:00Z');
  const target = new Date(targetStr + 'T00:00:00Z');
  return Math.round((target.getTime() - start.getTime()) / 86400000);
}

export function getDowKo(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  return DOW_KO[d.getUTCDay()] || '';
}

export function chunkTelegramMessage(text: string, maxLen = 4000): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  const lines = text.split('\n');
  let buf = '';
  for (const line of lines) {
    if ((buf + '\n' + line).length > maxLen) {
      if (buf) chunks.push(buf);
      buf = line;
    } else {
      buf = buf ? `${buf}\n${line}` : line;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export async function loadLiveRosterContext(supabase: any): Promise<LiveRosterContext> {
  const [slotsRes, overridesRes, recordsRes] = await Promise.all([
    supabase.from('rotation_slots').select('slot_no, member_name, work_start_date, work_end_date'),
    supabase.from('shift_overrides').select('cell_key, new_code'),
    supabase
      .from('work_records_history')
      .select('record_date, slot_no, worker_name, record_type, sub_type, relief_shift, matched_counterpart, unit_no, status')
      .neq('status', 'CANCELLED'),
  ]);

  const overrides: Record<string, string> = {};
  if (Array.isArray(overridesRes.data)) {
    for (const row of overridesRes.data) {
      overrides[row.cell_key] = row.new_code;
    }
  }

  return {
    slots: Array.isArray(slotsRes.data) ? slotsRes.data : [],
    overrides,
    workRecords: Array.isArray(recordsRes.data) ? recordsRes.data : [],
  };
}

function resolveMemberName(slots: SlotRow[], slotNo: number, dateStr: string, fallback: string): string {
  const candidates = slots.filter((s) => s.slot_no === slotNo);
  const matched = candidates.find((s) => {
    const start = s.work_start_date || '2026-01-01';
    const end = s.work_end_date || '9999-12-31';
    return dateStr >= start && dateStr <= end;
  });
  if (matched?.member_name) return matched.member_name;
  if (dateStr >= '2027-01-01') {
    if (slotNo === 1) return '정영철';
    if (slotNo === 5) return '박상현';
  }
  return fallback;
}

/**
 * Compute deterministic NORMAL_9 shifts for a range of dates
 */
export function computeShiftsForRange(
  startDateStr: string,
  endDateStr: string,
  ctx: LiveRosterContext
): Record<string, ComputedShiftCell[]> {
  const totalDays = Math.max(0, getDaysBetween(ANCHOR_DATE_STR, endDateStr)) + 1;
  const startIdx = getDaysBetween(ANCHOR_DATE_STR, startDateStr);

  const members = INITIAL_SLOTS.map((s) => ({
    slotNo: s.slotNo,
    name: s.initialName,
    unit: s.initialUnit,
    phase: s.initialPhase,
  }));

  const floatSlotOrder = [9, 1, 2, 3, 4, 5, 6, 7, 8];
  let floatOrderIdx = 0;
  let floatBlockDay = 0;

  const result: Record<string, ComputedShiftCell[]> = {};

  for (let d = 0; d < totalDays; d++) {
    const dateStr = addDays(ANCHOR_DATE_STR, d);
    const dayOfWeek = new Date(dateStr + 'T00:00:00Z').getUTCDay();

    let sundayType1IncomingSlot: number | null = null;
    let sundayType1OutgoingSlot: number | null = null;

    if (floatBlockDay === 20 && dayOfWeek === 0) {
      const nextFloatOrderIdx = (floatOrderIdx + 1) % floatSlotOrder.length;
      const nextFloatSlotNo = floatSlotOrder[nextFloatOrderIdx];
      const nextMember = members.find((m) => m.slotNo === nextFloatSlotNo)!;
      const currentFloatSlotNo = floatSlotOrder[floatOrderIdx];
      const nextDMod3 = (d + 1) % 3;
      if (nextMember.unit === '4U' && nextDMod3 === 0) {
        sundayType1IncomingSlot = nextFloatSlotNo;
        sundayType1OutgoingSlot = currentFloatSlotNo;
      }
    }

    if (d >= startIdx) {
      const dMod3 = d % 3;
      const cells: ComputedShiftCell[] = members.map((m) => {
        let baseCode: string;
        if (m.unit === 'FLOAT') {
          baseCode = dMod3 === 0 ? '3D' : dMod3 === 2 ? '4D' : 'X';
          if (sundayType1OutgoingSlot === m.slotNo) baseCode = 'X';
        } else {
          if (sundayType1IncomingSlot === m.slotNo) {
            baseCode = 'D';
          } else {
            baseCode = CYCLE_12[m.phase % 12];
          }
        }

        const memberName = resolveMemberName(ctx.slots, m.slotNo, dateStr, m.name);
        const key = `${dateStr}_${m.slotNo}`;
        const effectiveCode = ctx.overrides[key] || baseCode;
        const leave = ctx.workRecords.find(
          (r) => r.record_date === dateStr && r.slot_no === m.slotNo && r.record_type === 'LEAVE'
        );
        const relief = ctx.workRecords.find(
          (r) => r.record_date === dateStr && r.slot_no === m.slotNo && r.record_type === 'RELIEF'
        );

        return {
          slotNo: m.slotNo,
          memberName,
          unit: m.unit,
          baseCode,
          effectiveCode,
          leave,
          relief,
        };
      });
      result[dateStr] = cells;
    }

    for (const m of members) {
      m.phase = (m.phase + 1) % 12;
    }
    floatBlockDay++;
    if (floatBlockDay >= 21) {
      floatBlockDay = 0;
      const currentFloatSlotNo = floatSlotOrder[floatOrderIdx];
      const nextOrderIdx = (floatOrderIdx + 1) % floatSlotOrder.length;
      const nextFloatSlotNo = floatSlotOrder[nextOrderIdx];
      const currentFloat = members.find((m) => m.slotNo === currentFloatSlotNo)!;
      const nextFloat = members.find((m) => m.slotNo === nextFloatSlotNo)!;
      currentFloat.unit = nextFloat.unit;
      currentFloat.phase = nextFloat.phase;
      nextFloat.unit = 'FLOAT';
      floatOrderIdx = nextOrderIdx;
    }
  }

  return result;
}

function shiftEmoji(code: string): string {
  switch (code) {
    case 'D':
      return '☀️ D (주간 08~16)';
    case 'A':
      return '🌇 A (오후 16~24)';
    case 'N':
    case '3N':
      return '🌙 N (야간 00~08)';
    case '3D':
      return '🟠 3D (3호기 통상Day)';
    case '4D':
      return '🟠 4D (4호기 통상Day)';
    case 'X':
      return '⬜ X (휴무)';
    case '연차':
      return '🌴 휴가';
    default:
      return code;
  }
}

export function formatDayRosterMessage(dateStr: string, ctx: LiveRosterContext, headerPrefix = '📢'): string {
  const scheduleMap = computeShiftsForRange(dateStr, dateStr, ctx);
  const cells = scheduleMap[dateStr] || [];
  const dow = getDowKo(dateStr);

  const findShift = (unit: '3U' | '4U', shift: 'D' | 'A' | 'N') => {
    const unitNum = unit === '3U' ? 3 : 4;
    const direct = cells.find(
      (c) =>
        (c.unit === unit && c.baseCode === shift) ||
        (shift === 'D' && c.unit === 'FLOAT' && c.baseCode === `${unitNum}D`)
    );
    const relief = cells.find(
      (c) => c.relief && c.relief.relief_shift === shift && (c.relief.unit_no === unitNum || (!c.relief.unit_no && c.unit === unit))
    );

    if (direct && (direct.leave || direct.effectiveCode === '연차')) {
      const reason = direct.leave?.sub_type || '연차';
      const cover = relief ? ` → <b>${escapeHtml(relief.memberName)} 대근</b>` : ' <i>(대근 미배정)</i>';
      return `<s>${escapeHtml(direct.memberName)}</s> [${escapeHtml(reason)}]${cover}`;
    }
    if (direct) {
      const tag = direct.unit === 'FLOAT' ? ` (${direct.baseCode})` : '';
      return `<b>${escapeHtml(direct.memberName)}</b>${tag}`;
    }
    if (relief) {
      return `<b>${escapeHtml(relief.memberName)}</b> (대근)`;
    }
    return '-';
  };

  const offWorkers = cells
    .filter((c) => c.baseCode === 'X' && !c.relief)
    .map((c) => escapeHtml(c.memberName));

  const leavesToday = cells.filter((c) => c.leave || c.effectiveCode === '연차');
  const reliefsToday = cells.filter((c) => c.relief);

  const lines: string[] = [
    `${headerPrefix} <b>[${dateStr} (${dow}) 고리 3,4호기 HP 교대근무]</b>`,
    '',
    '🔹 <b>고리 3호기</b>',
    `• ☀️ 주간(D): ${findShift('3U', 'D')}`,
    `• 🌇 오후(A): ${findShift('3U', 'A')}`,
    `• 🌙 야간(N): ${findShift('3U', 'N')}`,
    '',
    '🔹 <b>고리 4호기</b>',
    `• ☀️ 주간(D): ${findShift('4U', 'D')}`,
    `• 🌇 오후(A): ${findShift('4U', 'A')}`,
    `• 🌙 야간(N): ${findShift('4U', 'N')}`,
    '',
    `⬜ <b>휴무(X)</b>: ${offWorkers.length > 0 ? offWorkers.join(', ') : '없음'}`,
  ];

  if (leavesToday.length > 0 || reliefsToday.length > 0) {
    lines.push('');
    lines.push('📌 <b>당일 휴가 · 대근 변동</b>');
    for (const c of leavesToday) {
      lines.push(`• 🌴 ${escapeHtml(c.memberName)} (S${c.slotNo}): ${escapeHtml(c.leave?.sub_type || '연차')} (원근무 ${c.baseCode})`);
    }
    for (const c of reliefsToday) {
      lines.push(`• ⚡ ${escapeHtml(c.memberName)} (S${c.slotNo}): ${c.relief?.unit_no || ''}호기 ${c.relief?.relief_shift || ''}대근`);
    }
  }

  return lines.join('\n');
}

export function formatPersonalScheduleMessage(
  slotNo: number,
  displayName: string,
  startDateStr: string,
  daysCount: number,
  ctx: LiveRosterContext
): string {
  const endDateStr = addDays(startDateStr, daysCount - 1);
  const scheduleMap = computeShiftsForRange(startDateStr, endDateStr, ctx);

  const lines: string[] = [
    `📆 <b>[${escapeHtml(displayName)} (Slot ${slotNo}) 향후 ${daysCount}일 근무표]</b>`,
    `<i>${startDateStr} ~ ${endDateStr}</i>`,
    '',
  ];

  for (let i = 0; i < daysCount; i++) {
    const dStr = addDays(startDateStr, i);
    const dow = getDowKo(dStr);
    const cell = (scheduleMap[dStr] || []).find((c) => c.slotNo === slotNo);
    const shortDate = `${dStr.slice(5, 7)}/${dStr.slice(8, 10)}(${dow})`;
    const todayMark = i === 0 ? ' 👈 오늘' : '';

    if (!cell) {
      lines.push(`<code>${shortDate}</code>  -`);
      continue;
    }

    let desc = shiftEmoji(cell.baseCode);
    if (cell.leave || cell.effectiveCode === '연차') {
      desc = `<s>${cell.baseCode}</s> → 🌴 <b>${escapeHtml(cell.leave?.sub_type || '연차')}</b>`;
    }
    if (cell.relief) {
      desc += ` + ⚡ <b>${cell.relief.relief_shift}대근</b>`;
    }
    lines.push(`<code>${shortDate}</code>  ${desc}${todayMark}`);
  }

  return lines.join('\n');
}

export function formatMonthLeaveSummaryMessage(yearMonth: string, ctx: LiveRosterContext): string {
  const monthRecords = ctx.workRecords
    .filter((r) => r.record_date.startsWith(`${yearMonth}-`))
    .sort((a, b) => a.record_date.localeCompare(b.record_date) || a.slot_no - b.slot_no);

  if (monthRecords.length === 0) {
    return `🌴 <b>[${yearMonth} 휴가 · 대근 현황]</b>\n\n등록된 휴가·대근 내역이 없습니다.`;
  }

  const lines: string[] = [`🌴 <b>[${yearMonth} 휴가 · 대근 현황 (${monthRecords.length}건)]</b>`, ''];
  for (const r of monthRecords.slice(0, 30)) {
    const icon = r.record_type === 'LEAVE' ? '🌴' : '⚡';
    const detail =
      r.record_type === 'LEAVE'
        ? `${escapeHtml(r.sub_type)}${r.matched_counterpart ? ` (대근: ${escapeHtml(r.matched_counterpart)})` : ' (대근 대기)'}`
        : `${r.unit_no || ''}호기 ${r.relief_shift || ''}대근`;
    lines.push(`• <code>${r.record_date.slice(5)}</code> ${icon} <b>${escapeHtml(r.worker_name)}</b> — ${detail}`);
  }
  if (monthRecords.length > 30) {
    lines.push(`\n… 외 ${monthRecords.length - 30}건 (웹앱에서 전체 확인)`);
  }
  return lines.join('\n');
}
