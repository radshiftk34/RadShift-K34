// Supabase Edge Function: daily-briefing-cron
// Executes every day at 07:00 KST (22:00 UTC previous day)
// Sends real live 3U/4U HP roster + leaves/reliefs to Telegram Group Chat and keeps Supabase active.
import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  WEB_APP_URL,
  formatDayRosterMessage,
  getKstDateStr,
  loadLiveRosterContext,
} from '../_shared/shiftCalc.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const GROUP_CHAT_ID = Deno.env.get('TELEGRAM_GROUP_CHAT_ID') || '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

serve(async () => {
  try {
    const todayKst = getKstDateStr(0);

    // DB heartbeat touch to prevent project inactivity pause
    await supabase.from('audit_logs').insert({
      action_type: 'DAILY_CRON_HEARTBEAT',
      reason: `Daily 07:00 KST cron briefing executed for ${todayKst}`,
    });

    if (!BOT_TOKEN || !GROUP_CHAT_ID) {
      return new Response(
        JSON.stringify({ message: 'Telegram secrets not set, heartbeat logged.', date: todayKst }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    const ctx = await loadLiveRosterContext(supabase);
    const rosterText = formatDayRosterMessage(todayKst, ctx, '🌅');
    const messageText =
      `${rosterText}\n\n` +
      `✅ <b>인수인계 15분 전 현장 도착 및 안전보호구 착용을 준수해 주시기 바랍니다.</b>`;

    const url = `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: GROUP_CHAT_ID,
        text: messageText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[{ text: '🌐 RadShift_K34 웹앱 열기', url: WEB_APP_URL }]],
        },
      }),
    });

    const result = await res.json();
    return new Response(JSON.stringify({ success: true, date: todayKst, result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
});
