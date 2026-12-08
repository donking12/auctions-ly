/**
 * Telegram intake webhook — the other half of the bot.
 *
 * Notifications to the operator only need TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID. But the moment
 * the bot is advertised to visitors, they will write to it, so this endpoint receives those
 * messages from Telegram, forwards each one to the operator's phone, and answers the visitor so
 * that nobody is left talking to silence.
 *
 * It is intentionally an intake channel, not a chat: the reply tells the visitor how to reach a
 * human (WhatsApp, email, or leaving an address here), because a broker must answer commercial
 * questions personally and in writing.
 *
 * Security: Telegram is told a secret when the webhook is registered and echoes it back in the
 * X-Telegram-Bot-Api-Secret-Token header; anything without that header is rejected, so the
 * endpoint cannot be used by anyone else to spam the operator.
 *
 * Register the webhook (once, replacing both placeholders):
 *   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://lot-ly.pages.dev/api/telegram-webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>
 */

import { askAgent, type AgentEnv } from './_agent';

interface Env extends AgentEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}

interface TelegramUpdate {
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
}

interface TelegramMessage {
  message_id?: number;
  chat?: { id?: number };
  from?: { first_name?: string; last_name?: string; username?: string; language_code?: string };
  text?: string;
  caption?: string;
  photo?: unknown[];
  document?: unknown;
  voice?: unknown;
}

const ACK = [
  'Thank you — your message has reached AUCTIONS.LY directly.',
  '',
  'A member of the team reads every message sent here. This bot is an intake channel rather than',
  'an instant chat, so for a full reply the fastest route is WhatsApp or email. If you would',
  'rather we wrote to you, simply send your email address or WhatsApp number here.',
  '',
  'Nothing you send is published, and nothing is shared with anyone.',
].join('\n');

const NOTED = [
  'Noted — this has reached our team.',
  '',
  'Leave your email address or WhatsApp number here and we will reply properly, or write to us on',
  'WhatsApp for a faster conversation.',
].join('\n');

const CAPTURED = [
  'Thank you — we have your contact details and our team will write to you.',
  '',
  'If you would rather talk now, WhatsApp is the fastest route.',
].join('\n');

async function send(env: Env, chatId: string | number, text: string) {
  if (!env.TELEGRAM_BOT_TOKEN) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3900), disable_web_page_preview: true }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const secret = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!env.TELEGRAM_WEBHOOK_SECRET || secret !== env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response('forbidden', { status: 403 });
  }
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('not configured', { status: 503 });
  }

  let update: TelegramUpdate | null = null;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return new Response('ok');
  }

  const message = update?.message ?? update?.edited_message;
  if (!message) return new Response('ok');

  const chatId = message.chat?.id;
  const text = String(message.text ?? message.caption ?? '').trim();
  const who = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || 'A visitor';
  const handle = message.from?.username ? `@${message.from.username}` : 'not set';
  const isStart = text === '/start' || text === '';

  // A photo or document cannot be read by the bot — say so instead of pretending it arrived.
  const attachment = Boolean(message.photo || message.document || message.voice);

  const lines = [
    isStart ? 'NEW VISITOR OPENED THE TELEGRAM BOT' : 'TELEGRAM MESSAGE FROM A VISITOR',
    '',
    `Name: ${who}`,
    `Telegram: ${handle}`,
    message.from?.language_code ? `Language: ${message.from.language_code}` : '',
    '',
    attachment ? 'Sent an attachment (photo, file or voice note) — ask them to send it by WhatsApp.' : '',
    text ? `Message:\n${text}` : '',
  ].filter((line) => line !== '');

  await send(env, env.TELEGRAM_CHAT_ID, lines.join('\n'));

  // Answer the visitor so nobody is left talking to silence: the full greeting on /start, then a
  // short line — or a confirmation once they have handed over an email address or phone number.
  const gaveContact = /[\w.+-]+@[\w-]+\.[\w.]{2,}|\+?\d[\d\s-]{7,}/.test(text);

  // The agent answers from a fixed set of facts; if it is unavailable (no key, quota spent, API
  // error) the fixed messages below take over, so the visitor always hears something sensible.
  const answer = attachment && !text
    ? null
    : await askAgent(env, { chatId: String(chatId ?? ''), name: who, text, isStart });

  const reply = answer ?? (isStart ? ACK : gaveContact ? CAPTURED : NOTED);
  await send(env, chatId ?? '', reply);

  // Telegram retries anything that is not a 2xx, which would duplicate the notification.
  return new Response('ok', { status: 200 });
};

export const onRequestGet = () =>
  new Response('Telegram webhook. Telegram posts updates here.', {
    status: 405,
    headers: { allow: 'POST' },
  });
