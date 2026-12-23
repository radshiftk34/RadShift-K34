#!/usr/bin/env node
/**
 * RadShift_K34 Telegram Bot 1-Step Setup & Verification Utility
 * (Inspired by FreqTrade's test_telegram.py)
 *
 * Usage (PowerShell):
 *   $env:TELEGRAM_BOT_TOKEN="your_token"
 *   node scripts/setup-telegram-bot.mjs
 *
 * Optional:
 *   $env:TELEGRAM_TEST_CHAT_ID="123456789"  -> sends a test greeting message
 */

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TEST_CHAT_ID = process.env.TELEGRAM_TEST_CHAT_ID || '';
const WEBHOOK_URL =
  process.env.TELEGRAM_WEBHOOK_URL ||
  'https://wpqzpytpmlmuvgreqsuf.supabase.co/functions/v1/telegram-webhook';

if (!TOKEN) {
  console.error('❌ TELEGRAM_BOT_TOKEN 환경변수가 설정되지 않았습니다.');
  console.error('   예: $env:TELEGRAM_BOT_TOKEN="8623...:AAE..."; node scripts/setup-telegram-bot.mjs');
  process.exit(1);
}

const API = `https://api.telegram.org/bot${TOKEN}`;

async function tg(method, body) {
  const res = await fetch(`${API}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

(async () => {
  console.log('1) 봇 정보 확인 (getMe)...');
  const me = await tg('getMe');
  if (!me.ok) {
    console.error('❌ getMe 실패:', me);
    process.exit(1);
  }
  console.log(`✅ 봇 확인됨: @${me.result.username} (${me.result.first_name})`);

  console.log('\n2) 텔레그램 슬래시 명령어 자동완성 메뉴 등록 (setMyCommands)...');
  const cmdRes = await tg('setMyCommands', {
    commands: [
      { command: 'start', description: '봇 시작 및 하단 빠른 메뉴 열기' },
      { command: 'today', description: '오늘 고리 3·4호기 HP 교대근무 현황' },
      { command: 'tomorrow', description: '내일 교대근무 사전 브리핑' },
      { command: 'my', description: '내 향후 7일 / 14일 개인 근무표' },
      { command: 'leave', description: '이번 달 휴가·대근 현황 조회' },
      { command: 'auth', description: '본인 계정 자동 연동 (/인증 사번 이름)' },
      { command: 'relief', description: '대근 모집 공고 (/대근요청 날짜 사유)' },
      { command: 'help', description: '사용법 및 명령어 안내' },
    ],
  });
  console.log(cmdRes.ok ? '✅ 명령어 메뉴 등록 완료!' : '⚠️ 명령어 메뉴 등록 실패:', cmdRes);

  console.log(`\n3) Supabase Webhook 연결 (setWebhook -> ${WEBHOOK_URL})...`);
  const whRes = await tg('setWebhook', {
    url: WEBHOOK_URL,
    allowed_updates: ['message', 'callback_query'],
  });
  console.log(whRes.ok ? '✅ Webhook 연결 완료!' : '❌ Webhook 연결 실패:', whRes);

  const info = await tg('getWebhookInfo');
  console.log('📡 Webhook 상태:', {
    url: info.result?.url,
    pending_update_count: info.result?.pending_update_count,
    last_error_message: info.result?.last_error_message || '없음',
  });

  if (TEST_CHAT_ID) {
    console.log(`\n4) 테스트 메시지 발송 (chat_id=${TEST_CHAT_ID})...`);
    const sendRes = await tg('sendMessage', {
      chat_id: TEST_CHAT_ID,
      parse_mode: 'HTML',
      text: '✅ <b>RadShift_K34 텔레그램 봇 연동 테스트 성공!</b>\n<code>/start</code> 를 눌러 하단 빠른 메뉴를 열어보세요.',
    });
    console.log(sendRes.ok ? '✅ 테스트 메시지 발송 완료!' : '❌ 발송 실패:', sendRes);
  }
})();
