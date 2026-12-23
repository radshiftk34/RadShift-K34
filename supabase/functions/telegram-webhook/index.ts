// Supabase Edge Function: telegram-webhook (RadShift_K34 Optimized UX Bot)
// Inspired by FreqTrade RPC Telegram UX: persistent ReplyKeyboard, in-place Inline callbacks,
// live DB roster lookup, 1-step 사번+이름 auto-linking, and 4096-char safe message chunking.
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  WEB_APP_URL,
  addDays,
  chunkTelegramMessage,
  computeShiftsForRange,
  escapeHtml,
  formatDayRosterMessage,
  formatMonthLeaveSummaryMessage,
  formatPersonalScheduleMessage,
  getKstDateStr,
  loadLiveRosterContext,
} from '../_shared/shiftCalc.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// Persistent Bottom Menu Keyboard (FreqTrade-style 1-tap navigation)
const MAIN_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: '📅 오늘 근무' }, { text: '🗓 내일 근무' }, { text: '📆 내 7일 일정' }],
    [{ text: '🌴 휴가·대근 현황' }, { text: '🚨 대근 요청' }, { text: '🪪 내 인증 상태' }],
    [{ text: '🌐 웹앱 열기' }, { text: '❓ 도움말' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

function buildDayInlineKeyboard(dateStr: string) {
  const prev = addDays(dateStr, -1);
  const next = addDays(dateStr, 1);
  const today = getKstDateStr(0);
  return {
    inline_keyboard: [
      [
        { text: '◀ 전날', callback_data: `DAY:${prev}` },
        { text: '📅 오늘', callback_data: `DAY:${today}` },
        { text: '다음날 ▶', callback_data: `DAY:${next}` },
      ],
      [
        { text: '🔄 새로고침', callback_data: `DAY:${dateStr}` },
        { text: '🌐 웹앱 열기', url: WEB_APP_URL },
      ],
    ],
  };
}

async function callTelegram(method: string, payload: Record<string, unknown>) {
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({}));
}

async function sendTelegramMessage(chatId: number | string, text: string, replyMarkup?: unknown) {
  const parts = chunkTelegramMessage(text, 4000);
  for (let i = 0; i < parts.length; i++) {
    await callTelegram('sendMessage', {
      chat_id: chatId,
      text: parts[i],
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: i === parts.length - 1 ? replyMarkup : undefined,
    });
  }
}

async function editTelegramMessage(
  chatId: number | string,
  messageId: number,
  text: string,
  replyMarkup?: unknown
) {
  await callTelegram('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: text.slice(0, 4096),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: replyMarkup,
  });
}

async function answerCallbackQuery(callbackQueryId: string, text: string, showAlert = false) {
  await callTelegram('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text,
    show_alert: showAlert,
  });
}

async function findLinkedProfile(telegramUserId: number) {
  const { data } = await supabase
    .from('profiles')
    .select('*')
    .eq('telegram_user_id', telegramUserId)
    .maybeSingle();
  if (data) return data;

  // Fallback: check auth.users user_metadata in case profiles row wasn't migrated yet
  try {
    const { data: usersData } = await supabase.auth.admin.listUsers({ perPage: 200 });
    const matchedUser = (usersData?.users || []).find(
      (u: any) => Number(u.user_metadata?.telegram_user_id) === telegramUserId
    );
    if (matchedUser) {
      const lowerEmail = (matchedUser.email || '').toLowerCase();
      const isPrimaryAdmin = lowerEmail === 'sanghyunpark@khnp.co.kr';
      return {
        id: matchedUser.id,
        email: matchedUser.email || '',
        employee_id:
          matchedUser.user_metadata?.employee_id || (isPrimaryAdmin ? '14196374' : null),
        display_name:
          matchedUser.user_metadata?.display_name ||
          (isPrimaryAdmin ? '박상현' : lowerEmail.split('@')[0]),
        role: isPrimaryAdmin ? 'L3_ADMIN' : matchedUser.user_metadata?.requested_role || 'L1_VIEWER',
        status: isPrimaryAdmin ? 'approved' : 'pending',
        slot_no: matchedUser.user_metadata?.slot_no
          ? Number(matchedUser.user_metadata.slot_no)
          : isPrimaryAdmin
          ? 5
          : null,
        telegram_user_id: telegramUserId,
      };
    }
  } catch {
    // ignore admin listUsers fallback error
  }
  return null;
}

serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('RadShift_K34 Telegram Webhook OK', { status: 200 });
  }

  try {
    const update = await req.json();

    // =========================================================================
    // 1. Inline Callback Queries (in-place edit for fast, clutter-free UX)
    // =========================================================================
    if (update.callback_query) {
      const cb = update.callback_query;
      const data: string = cb.data || '';
      const fromUser = cb.from;
      const chatId = cb.message?.chat?.id;
      const messageId = cb.message?.message_id;

      if (data.startsWith('DAY:') && chatId && messageId) {
        const targetDate = data.slice(4);
        const ctx = await loadLiveRosterContext(supabase);
        const msg = formatDayRosterMessage(targetDate, ctx);
        await editTelegramMessage(chatId, messageId, msg, buildDayInlineKeyboard(targetDate));
        await answerCallbackQuery(cb.id, `${targetDate} 근무표 갱신`);
        return new Response('OK');
      }

      if (data.startsWith('MY:') && chatId && messageId) {
        const daysCount = Number(data.slice(3)) === 14 ? 14 : 7;
        const profile = await findLinkedProfile(fromUser.id);
        if (!profile) {
          await answerCallbackQuery(cb.id, '먼저 /인증 사번 이름 으로 계정을 연동해 주세요.', true);
          return new Response('OK');
        }
        const ctx = await loadLiveRosterContext(supabase);
        const today = getKstDateStr(0);
        const resolvedSlotNo =
          profile.slot_no ||
          ctx.slots.find((s) => s.member_name.trim() === String(profile.display_name || '').trim())?.slot_no ||
          null;
        if (!resolvedSlotNo) {
          await answerCallbackQuery(cb.id, '교대 슬롯(1~9)에 배정된 HP 근무자가 아닙니다.', true);
          return new Response('OK');
        }
        const msg = formatPersonalScheduleMessage(
          resolvedSlotNo,
          profile.display_name,
          today,
          daysCount,
          ctx
        );
        await editTelegramMessage(chatId, messageId, msg, {
          inline_keyboard: [
            [
              { text: daysCount === 7 ? '📆 14일 보기' : '📆 7일 보기', callback_data: `MY:${daysCount === 7 ? 14 : 7}` },
              { text: '🌐 웹앱 열기', url: WEB_APP_URL },
            ],
          ],
        });
        await answerCallbackQuery(cb.id, `${daysCount}일 일정 표시`);
        return new Response('OK');
      }

      if (data.startsWith('ACCEPT_RELIEF:')) {
        const requestId = data.split(':')[1];
        const operatorProfile = await findLinkedProfile(fromUser.id);

        if (!operatorProfile || operatorProfile.status !== 'approved') {
          await answerCallbackQuery(
            cb.id,
            '승인된 HP 근무자만 대근을 수락할 수 있습니다. 먼저 /인증 사번 이름 을 진행해 주세요.',
            true
          );
          return new Response('OK');
        }

        if (requestId && requestId !== 'quick') {
          const { data: request } = await supabase
            .from('leave_relief_requests')
            .select('*')
            .eq('id', requestId)
            .maybeSingle();

          if (!request) {
            await answerCallbackQuery(cb.id, '해당 대근 요청을 찾을 수 없습니다.', true);
            return new Response('OK');
          }
          if (request.status !== 'OPEN') {
            await answerCallbackQuery(cb.id, '이미 마감되었거나 처리된 대근 요청입니다.', true);
            return new Response('OK');
          }

          await supabase
            .from('leave_relief_requests')
            .update({ relief_id: operatorProfile.id, status: 'CANDIDATE_ACCEPTED' })
            .eq('id', requestId);
        }

        await answerCallbackQuery(cb.id, '대근 수락 신청이 접수되었습니다!');
        if (chatId) {
          await sendTelegramMessage(
            chatId,
            `✅ <b>[대근 수락 접수]</b>\n` +
              `• 수락자: <b>${escapeHtml(operatorProfile.display_name)}</b> (Slot ${operatorProfile.slot_no || '-'})\n` +
              `• 웹앱(휴가·대근 관리)에서 최종 확정 반영해 주세요.`,
            { inline_keyboard: [[{ text: '🌐 휴가·대근 관리 열기', url: `${WEB_APP_URL}#leave` }]] }
          );
        }
        return new Response('OK');
      }

      await answerCallbackQuery(cb.id, '확인되었습니다.');
      return new Response('OK');
    }

    // =========================================================================
    // 2. Text Commands & Persistent Keyboard Button Taps
    // =========================================================================
    const message = update.message;
    if (!message || !message.text) {
      return new Response('OK');
    }

    const rawText: string = message.text.trim();
    // Strip @bot_username suffix in group chats (e.g. /today@radshift_k34_bot -> /today)
    const text = rawText.replace(/^(\/\S+)@\S+/, '$1');
    const chatId = message.chat.id;
    const fromUser = message.from;
    const isPrivate = message.chat.type === 'private';

    // /start or /help or ❓ 도움말
    if (text === '/start' || text === '/help' || text === '/도움말' || text === '❓ 도움말') {
      const profile = await findLinkedProfile(fromUser.id);
      const linkLine = profile
        ? `✅ <b>연동 계정</b>: ${escapeHtml(profile.display_name)} (${escapeHtml(profile.employee_id || '-')} · ${profile.role})`
        : `🔓 <b>미연동</b> — <code>/인증 사번 이름</code> 으로 1초 연동`;

      await sendTelegramMessage(
        chatId,
        `👋 <b>고리 3,4호기 HP 교대근무 봇 (RadShift_K34)</b>\n\n` +
          `${linkLine}\n` +
          `🆔 채팅 ID: <code>${chatId}</code>\n\n` +
          `📌 <b>빠른 사용법 (아래 버튼 또는 명령어)</b>\n` +
          `• <code>/오늘</code> (<code>/today</code>) — 오늘 3·4호기 전체 근무조 & 전/다음날 탐색\n` +
          `• <code>/내일</code> (<code>/tomorrow</code>) — 내일 근무 사전 브리핑\n` +
          `• <code>/내일정</code> (<code>/my</code>) — 내 향후 7일 / 14일 개인 근무표\n` +
          `• <code>/휴가</code> (<code>/leave</code>) — 이번 달 휴가·대근 현황\n` +
          `• <code>/인증 사번 이름</code> — 본인 계정 자동 연동 (예: <code>/인증 14196374 박상현</code>)\n` +
          `• <code>/대근요청 YYYY-MM-DD 사유</code> — 휴무자 추천 & 대근 공고`,
        isPrivate ? MAIN_REPLY_KEYBOARD : { inline_keyboard: [[{ text: '🌐 웹앱 열기', url: WEB_APP_URL }]] }
      );
      return new Response('OK');
    }

    // 🌐 웹앱 열기
    if (text === '🌐 웹앱 열기') {
      await sendTelegramMessage(
        chatId,
        `🌐 <b>RadShift_K34 교대근무 관리 웹앱</b>\n아래 버튼을 눌러 바로 접속하세요.`,
        {
          inline_keyboard: [
            [{ text: '📅 월간 근무표 열기', url: `${WEB_APP_URL}#matrix` }],
            [{ text: '🌴 휴가·대근 관리 열기', url: `${WEB_APP_URL}#leave` }],
          ],
        }
      );
      return new Response('OK');
    }

    // 📅 오늘 근무 (/오늘, /today)
    if (text === '📅 오늘 근무' || text === '/오늘' || text === '/today') {
      const today = getKstDateStr(0);
      const ctx = await loadLiveRosterContext(supabase);
      const msg = formatDayRosterMessage(today, ctx, '📢');
      await sendTelegramMessage(chatId, msg, buildDayInlineKeyboard(today));
      return new Response('OK');
    }

    // 🗓 내일 근무 (/내일, /tomorrow)
    if (text === '🗓 내일 근무' || text === '/내일' || text === '/tomorrow') {
      const tomorrow = getKstDateStr(1);
      const ctx = await loadLiveRosterContext(supabase);
      const msg = formatDayRosterMessage(tomorrow, ctx, '🗓');
      await sendTelegramMessage(chatId, msg, buildDayInlineKeyboard(tomorrow));
      return new Response('OK');
    }

    // 📆 내 7일 일정 (/내일정, /my, /week)
    if (text === '📆 내 7일 일정' || text === '/내일정' || text === '/my' || text === '/week') {
      const profile = await findLinkedProfile(fromUser.id);
      if (!profile) {
        await sendTelegramMessage(
          chatId,
          `🔒 <b>계정 연동이 필요합니다.</b>\n아래처럼 사번과 이름을 입력하면 즉시 자동 연동됩니다:\n\n<code>/인증 14196374 박상현</code>`,
          isPrivate ? MAIN_REPLY_KEYBOARD : undefined
        );
        return new Response('OK');
      }
      const ctx = await loadLiveRosterContext(supabase);
      const resolvedSlotNo =
        profile.slot_no ||
        ctx.slots.find((s) => s.member_name.trim() === String(profile.display_name || '').trim())?.slot_no ||
        null;
      if (!resolvedSlotNo) {
        await sendTelegramMessage(
          chatId,
          `ℹ️ <b>${escapeHtml(profile.display_name)}</b> 계정은 교대 슬롯(1~9)이 미배정 상태입니다.\n전체 근무표는 <b>📅 오늘 근무</b> 또는 웹앱에서 확인해 주세요.`,
          { inline_keyboard: [[{ text: '🌐 웹앱 열기', url: WEB_APP_URL }]] }
        );
        return new Response('OK');
      }
      const today = getKstDateStr(0);
      const msg = formatPersonalScheduleMessage(resolvedSlotNo, profile.display_name, today, 7, ctx);
      await sendTelegramMessage(chatId, msg, {
        inline_keyboard: [
          [
            { text: '📆 14일 보기', callback_data: 'MY:14' },
            { text: '🌐 월간표 열기', url: `${WEB_APP_URL}#matrix` },
          ],
        ],
      });
      return new Response('OK');
    }

    // 🌴 휴가·대근 현황 (/휴가, /leave)
    if (text === '🌴 휴가·대근 현황' || text === '/휴가' || text === '/leave') {
      const yearMonth = getKstDateStr(0).slice(0, 7);
      const ctx = await loadLiveRosterContext(supabase);
      const msg = formatMonthLeaveSummaryMessage(yearMonth, ctx);
      await sendTelegramMessage(chatId, msg, {
        inline_keyboard: [[{ text: '🌴 휴가·대근 신청 / 관리', url: `${WEB_APP_URL}#leave` }]],
      });
      return new Response('OK');
    }

    // 🪪 내 인증 상태
    if (text === '🪪 내 인증 상태') {
      const profile = await findLinkedProfile(fromUser.id);
      if (profile) {
        await sendTelegramMessage(
          chatId,
          `✅ <b>텔레그램 계정 연동 완료</b>\n\n` +
            `• 성명: <b>${escapeHtml(profile.display_name)}</b>\n` +
            `• 사번: <code>${escapeHtml(profile.employee_id || '-')}</code>\n` +
            `• 권한: <b>${profile.role}</b> (${profile.status})\n` +
            `• 교대 슬롯: ${profile.slot_no ? `Slot ${profile.slot_no}` : '미지정'}\n` +
            `• 텔레그램 ID: <code>${fromUser.id}</code>`,
          isPrivate ? MAIN_REPLY_KEYBOARD : undefined
        );
      } else {
        await sendTelegramMessage(
          chatId,
          `🔓 <b>아직 연동된 계정이 없습니다.</b>\n\n` +
            `• 내 텔레그램 ID: <code>${fromUser.id}</code>\n` +
            `• 채팅창에 <code>/인증 사번 이름</code> 을 입력하면 자동 연동됩니다.\n` +
            `예: <code>/인증 14196374 박상현</code>`,
          isPrivate ? MAIN_REPLY_KEYBOARD : undefined
        );
      }
      return new Response('OK');
    }

    // /인증 [사번] [이름] 또는 /인증 [이름] -> 자동 DB 연동 (profiles + auth.users 폴백)
    if (text.startsWith('/인증') || text.startsWith('/auth')) {
      const parts = text.split(/\s+/).filter(Boolean);
      if (parts.length < 2) {
        await sendTelegramMessage(
          chatId,
          `🔑 <b>계정 자동 연동 방법</b>\n<code>/인증 사번 이름</code>\n예: <code>/인증 14196374 박상현</code>`
        );
        return new Response('OK');
      }

      const providedEmpId = parts.length >= 3 ? parts[1].trim() : null;
      const providedName = (parts.length >= 3 ? parts.slice(2).join(' ') : parts[1]).trim();
      const lowerEmp = (providedEmpId || '').toLowerCase();
      const lowerName = providedName.toLowerCase();

      // 1) Fetch all profiles safely (no column-specific filter that could fail on schema diff)
      const { data: allProfiles, error: profListErr } = await supabase
        .from('profiles')
        .select('*');
      const profileList = Array.isArray(allProfiles) ? allProfiles : [];

      let matchedProfile: any =
        profileList.find(
          (p: any) =>
            lowerEmp &&
            String(p.employee_id || '').trim().toLowerCase() === lowerEmp &&
            String(p.display_name || '').trim().toLowerCase() === lowerName
        ) ||
        profileList.find(
          (p: any) => String(p.display_name || '').trim().toLowerCase() === lowerName
        ) ||
        (lowerEmp
          ? profileList.find(
              (p: any) => String(p.employee_id || '').trim().toLowerCase() === lowerEmp
            )
          : null) ||
        (lowerEmp === '14196374' || lowerName === '박상현'
          ? profileList.find(
              (p: any) => String(p.email || '').trim().toLowerCase() === 'sanghyunpark@khnp.co.kr'
            )
          : null) ||
        profileList.find(
          (p: any) => String(p.email || '').trim().toLowerCase() === lowerName
        );

      // 2) Fallback: search auth.users directly via Admin API (handles users whose profiles row wasn't created yet)
      let matchedAuthUser: any = null;
      if (!matchedProfile) {
        try {
          const { data: usersData } = await supabase.auth.admin.listUsers({ perPage: 200 });
          const authUsers = usersData?.users || [];
          matchedAuthUser =
            authUsers.find((u: any) => {
              const uEmp = String(u.user_metadata?.employee_id || '').trim().toLowerCase();
              const uName = String(u.user_metadata?.display_name || '').trim().toLowerCase();
              const uEmail = String(u.email || '').trim().toLowerCase();
              if (lowerEmp && uEmp === lowerEmp && uName === lowerName) return true;
              if (uName && uName === lowerName) return true;
              if (lowerEmp && uEmp === lowerEmp) return true;
              if ((lowerEmp === '14196374' || lowerName === '박상현') && uEmail === 'sanghyunpark@khnp.co.kr') {
                return true;
              }
              if (uEmail === lowerName) return true;
              return false;
            }) || null;

          if (matchedAuthUser) {
            const lowerEmail = String(matchedAuthUser.email || '').toLowerCase();
            const isPrimaryAdmin = lowerEmail === 'sanghyunpark@khnp.co.kr';
            matchedProfile = {
              id: matchedAuthUser.id,
              email: lowerEmail,
              employee_id: providedEmpId || matchedAuthUser.user_metadata?.employee_id || (isPrimaryAdmin ? '14196374' : null),
              display_name:
                matchedAuthUser.user_metadata?.display_name ||
                (isPrimaryAdmin ? '박상현' : providedName),
              alias_code: matchedAuthUser.user_metadata?.alias_code || (isPrimaryAdmin ? 'HP-05' : 'HP-00'),
              role: isPrimaryAdmin ? 'L3_ADMIN' : matchedAuthUser.user_metadata?.requested_role || 'L1_VIEWER',
              status: isPrimaryAdmin ? 'approved' : 'pending',
              slot_no: matchedAuthUser.user_metadata?.slot_no
                ? Number(matchedAuthUser.user_metadata.slot_no)
                : isPrimaryAdmin
                ? 5
                : null,
            };
          }
        } catch {
          // ignore
        }
      }

      if (!matchedProfile) {
        const diagNote = profListErr
          ? `\n• 진단: <code>${escapeHtml(profListErr.message)}</code>`
          : `\n• 현재 DB 등록 프로필 수: ${profileList.length}건`;
        await sendTelegramMessage(
          chatId,
          `⚠️ <b>일치하는 등록 계정을 찾지 못했습니다.</b>\n\n` +
            `• 먼저 웹앱에서 계정을 등록한 뒤 <code>/인증 사번 이름</code> 형식으로 입력해 주세요.\n` +
            `• 내 텔레그램 ID: <code>${fromUser.id}</code>${diagNote}`,
          { inline_keyboard: [[{ text: '🌐 웹앱에서 계정 등록', url: WEB_APP_URL }]] }
        );
        return new Response('OK');
      }

      // Save telegram_user_id into profiles (upsert if coming from auth.users)
      await supabase
        .from('profiles')
        .upsert(
          {
            id: matchedProfile.id,
            email: matchedProfile.email,
            employee_id: providedEmpId || matchedProfile.employee_id || null,
            display_name: matchedProfile.display_name,
            alias_code: matchedProfile.alias_code || (matchedProfile.slot_no ? `HP-0${matchedProfile.slot_no}` : 'HP-00'),
            role: matchedProfile.role || 'L1_VIEWER',
            status: matchedProfile.status || 'pending',
            slot_no: matchedProfile.slot_no ?? null,
            telegram_user_id: fromUser.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );

      // Also persist telegram_user_id in auth.users metadata as resilient backup
      try {
        const existingMeta = matchedAuthUser?.user_metadata || {};
        await supabase.auth.admin.updateUserById(matchedProfile.id, {
          user_metadata: {
            ...existingMeta,
            employee_id: providedEmpId || matchedProfile.employee_id || existingMeta.employee_id,
            display_name: matchedProfile.display_name,
            slot_no: matchedProfile.slot_no ?? existingMeta.slot_no,
            telegram_user_id: fromUser.id,
          },
        });
      } catch {
        // non-blocking metadata backup
      }

      await sendTelegramMessage(
        chatId,
        `✅ <b>텔레그램 계정 자동 연동 완료!</b>\n\n` +
          `• 성명: <b>${escapeHtml(matchedProfile.display_name)}</b>\n` +
          `• 사번: <code>${escapeHtml(providedEmpId || matchedProfile.employee_id || '-')}</code>\n` +
          `• 권한: <b>${matchedProfile.role}</b> (${matchedProfile.status === 'approved' ? '승인됨' : '승인대기'})\n` +
          `• 슬롯: ${matchedProfile.slot_no ? `Slot ${matchedProfile.slot_no}` : '미지정'}\n\n` +
          `이제 하단 <b>📆 내 7일 일정</b> 버튼과 대근 수락 기능을 바로 사용하실 수 있습니다.`,
        isPrivate ? MAIN_REPLY_KEYBOARD : undefined
      );
      return new Response('OK');
    }

    // 🚨 대근 요청 (/대근요청 YYYY-MM-DD 사유)
    if (text === '🚨 대근 요청' || text.startsWith('/대근요청') || text.startsWith('/relief')) {
      const parts = text.startsWith('/') ? text.split(/\s+/) : [];
      const targetDate = parts[1] && /^\d{4}-\d{2}-\d{2}$/.test(parts[1]) ? parts[1] : null;
      if (!targetDate) {
        const sampleDate = getKstDateStr(3);
        await sendTelegramMessage(
          chatId,
          `🚨 <b>대근 요청 공고 사용법</b>\n\n` +
            `<code>/대근요청 YYYY-MM-DD 사유</code>\n` +
            `예: <code>/대근요청 ${sampleDate} 개인 연차</code>\n\n` +
            `또는 웹앱에서 100점 알고리즘 추천으로 바로 지정할 수 있습니다.`,
          { inline_keyboard: [[{ text: '🌐 웹앱에서 휴가·대근 신청', url: `${WEB_APP_URL}#leave` }]] }
        );
        return new Response('OK');
      }

      const reason = parts.slice(2).join(' ') || '개인 사유';
      const profile = await findLinkedProfile(fromUser.id);
      const requesterName = profile?.display_name || fromUser.first_name || '요청자';
      const ctx = await loadLiveRosterContext(supabase);
      const dayCells = computeShiftsForRange(targetDate, targetDate, ctx)[targetDate] || [];
      const offCandidates = dayCells.filter((c) => c.baseCode === 'X' && !c.relief && !c.leave);

      const candidateText =
        offCandidates.length > 0
          ? offCandidates.map((c, i) => `${i + 1}. <b>${escapeHtml(c.memberName)}</b> (Slot ${c.slotNo}, 휴무 X)`).join('\n')
          : '• 당일 휴무자 없음 (웹앱 16h 연근 후보 확인 필요)';

      await sendTelegramMessage(
        chatId,
        `🚨 <b>[대근자 모집 공고]</b>\n\n` +
          `• 일시: <b>${targetDate}</b>\n` +
          `• 요청자: <b>${escapeHtml(requesterName)}</b>\n` +
          `• 사유: ${escapeHtml(reason)}\n\n` +
          `⭐ <b>당일 휴무(X) 우선 대근 가능 인원:</b>\n${candidateText}`,
        {
          inline_keyboard: [
            [{ text: '✋ 제가 대근할게요', callback_data: 'ACCEPT_RELIEF:quick' }],
            [{ text: '🌐 웹앱에서 100점 추천 확인', url: `${WEB_APP_URL}#leave` }],
          ],
        }
      );
      return new Response('OK');
    }

    return new Response('OK');
  } catch (err: any) {
    console.error('Error handling telegram webhook:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
});
