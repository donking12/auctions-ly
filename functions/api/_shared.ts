/**
 * Shared logic for the AUCTIONS.LY enquiry endpoints (Cloudflare Pages Functions).
 *
 * Two delivery paths, used together when both are configured:
 *   1. D1 database  — binding name: DB   (table: leads, see schema.sql)
 *   2. Email        — env RESEND_API_KEY + CONTACT_TO (+ optional CONTACT_FROM)
 *
 * If neither path is configured the endpoint answers honestly with ok:false, and the
 * browser form falls back to a prefilled email so that no enquiry is ever lost.
 */

export interface Env {
  DB?: D1Database;
  RESEND_API_KEY?: string;
  CONTACT_TO?: string;
  CONTACT_FROM?: string;
  TURNSTILE_SECRET?: string;
  /** Optional: instant notifications to a phone through a Telegram bot. */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

interface D1Database {
  prepare(query: string): {
    bind(...values: unknown[]): { run(): Promise<unknown> };
  };
}

export const LEAD_KINDS = ['offer', 'request', 'contact', 'feedback'] as const;

const REQUIRED: Record<string, string[]> = {
  offer: ['lotName', 'country', 'listingType', 'description', 'name', 'email', 'consent'],
  request: ['intent', 'regions', 'requirements', 'name', 'email', 'consent'],
  contact: ['subject', 'message', 'name', 'email', 'consent'],
  // Feedback is deliberately frictionless: a note and consent are enough, and an email is
  // optional so that a visitor who just spotted a problem actually reports it.
  feedback: ['message', 'consent'],
};

const LIMITS: Record<string, number> = {
  lotName: 200,
  country: 120,
  listingType: 40,
  description: 6000,
  name: 160,
  email: 200,
  phone: 60,
  subject: 240,
  message: 6000,
  regions: 400,
  requirements: 6000,
  budget: 120,
  timeline: 120,
  askingPrice: 60,
  size: 80,
  ownership: 120,
  lotRef: 60,
  intent: 40,
  category: 80,
  pageUrl: 500,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

export function badRequest(error: string, status = 400) {
  return json({ ok: false, error }, status);
}

/**
 * Every outbound call gets a deadline.
 *
 * A hanging request to Telegram or Resend is what made the live enquiry endpoints answer with a
 * Cloudflare "Bad gateway" page instead of our own honest error: the worker ran out of time
 * waiting. Eight seconds is far more than either API needs.
 */
async function fetchWithTimeout(url: string, init: RequestInit, ms = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function normalise(payload: Record<string, unknown>) {
  const clean: Record<string, string> = {};
  for (const [key, raw] of Object.entries(payload)) {
    if (typeof raw !== 'string') continue;
    const limit = LIMITS[key] ?? 400;
    clean[key] = raw.trim().slice(0, limit);
  }
  return clean;
}

export function validate(kind: string, data: Record<string, string>): string | null {
  if (!LEAD_KINDS.includes(kind as (typeof LEAD_KINDS)[number])) return 'Unknown enquiry type.';
  if (data.website) return 'Submission rejected.';

  for (const field of REQUIRED[kind] ?? []) {
    if (field === 'consent') {
      if (!data.consent) return 'Please confirm you agree to the privacy policy.';
      continue;
    }
    if (!data[field]) return `Missing required field: ${field}.`;
  }

  const emailRequired = (REQUIRED[kind] ?? []).includes('email');
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email ?? '');
  if (emailRequired && !emailLooksValid) return 'Please provide a valid email address.';
  if (!emailRequired && data.email && !emailLooksValid) {
    return 'That email address does not look right — correct it or leave it empty.';
  }

  const body = data.description ?? data.message ?? data.requirements ?? '';
  const minimum = kind === 'feedback' ? 10 : 20;
  if (body.length < minimum) {
    return kind === 'feedback'
      ? 'Please write a sentence or two so the note is useful.'
      : 'Please add a little more detail so we can respond usefully.';
  }
  return null;
}

async function storeInD1(env: Env, kind: string, data: Record<string, string>) {
  if (!env.DB) return { attempted: false, ok: false };
  try {
    await env.DB.prepare(
      `INSERT INTO leads (kind, name, email, phone, country, subject, reference, payload, user_agent, page_url, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
      .bind(
        kind,
        data.name ?? '',
        data.email ?? '',
        data.phone ?? '',
        data.country ?? '',
        data.subject ?? data.lotName ?? data.regions ?? '',
        data.lotRef ?? '',
        JSON.stringify(data),
        data.userAgent ?? '',
        data.pageUrl ?? '',
        new Date().toISOString(),
      )
      .run();
    return { attempted: true, ok: true };
  } catch {
    return { attempted: true, ok: false };
  }
}

async function sendByEmail(env: Env, kind: string, data: Record<string, string>) {
  if (!env.RESEND_API_KEY || !env.CONTACT_TO) return { attempted: false, ok: false };

  const lines = Object.entries(data)
    .filter(([key, value]) => value && !['website', 'userAgent'].includes(key))
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');

  const subject =
    kind === 'offer'
      ? `New lot submission — ${data.lotName ?? 'unnamed'} (${data.country ?? '—'})`
      : kind === 'request'
        ? `New lot brief — ${data.regions ?? 'region not stated'}`
        : kind === 'feedback'
        ? `Website feedback — ${data.category ?? 'general'}`
        : `Website enquiry — ${data.subject ?? 'no subject'}`;

  try {
    const response = await fetchWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: env.CONTACT_FROM ?? 'AUCTIONS.LY <noreply@auctions.ly>',
        to: [env.CONTACT_TO],
        reply_to: data.email,
        subject,
        text: `${subject}\n\n${lines}\n`,
      }),
    });
    return { attempted: true, ok: response.ok };
  } catch {
    return { attempted: true, ok: false };
  }
}

async function sendAutoReply(env: Env, kind: string, data: Record<string, string>) {
  if (!env.RESEND_API_KEY || !env.CONTACT_FROM || !data.email) return { attempted: false, ok: false };

  const firstName = (data.name ?? '').split(/\s+/)[0] || 'there';
  const reference =
    kind === 'offer'
      ? `your lot${data.lotName ? ` (${data.lotName})` : ''}`
      : kind === 'request'
        ? 'your lot brief'
        : 'your message';

  const copy: Record<string, { subject: string; heading: string; body: string }> = {
    offer: {
      subject: 'We have received your lot details — AUCTIONS.LY',
      heading: 'Thank you — your lot details are with us.',
      body: `We will read them properly, then come back with an honest view of the market, what a serious buyer will ask about first, and how we would approach the sale or let. Nothing is published, and no photograph, name or precise location is released, without your written approval.`,
    },
    request: {
      subject: 'We have received your lot brief — AUCTIONS.LY',
      heading: 'Thank you — your brief is with us.',
      body: `We will search both the open market and the confidential lots we are instructed on, and reply with anything that genuinely matches your region, budget and access requirements. If nothing matches yet, we keep your brief on file and come back when something does.`,
    },
    contact: {
      subject: 'We have received your message — AUCTIONS.LY',
      heading: 'Thank you — your message has arrived.',
      body: `A member of the team will reply. If your enquiry concerns a specific lot, quoting its reference speeds things up.`,
    },
    feedback: {
      subject: 'Thank you for the feedback — AUCTIONS.LY',
      heading: 'Thank you — your note has reached us.',
      body: `We read every note left on this site, including the critical ones. If it describes something broken we will fix it, and we will reply to this address only if you asked us to.`,
    },
  };

  const template = copy[kind] ?? copy.contact;

  const text = `Dear ${firstName},

${template.heading}

${template.body}

A copy of what you sent us:

${Object.entries(data)
  .filter(([key, value]) => value && !['website', 'userAgent', 'consent', 'kind', 'pageUrl', 'submittedAt'].includes(key))
  .map(([key, value]) => `  ${key}: ${value}`)
  .join('\n')}

If anything above is wrong, simply reply to this email and we will correct it.

AUCTIONS.LY — vintage & industrial brokerage
${env.CONTACT_TO ? `Enquiries: ${env.CONTACT_TO}` : ''}

This is an automated confirmation. It is general information, not legal, tax or financial advice.`;

  try {
    const response = await fetchWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        from: env.CONTACT_FROM,
        to: [data.email],
        reply_to: env.CONTACT_TO,
        subject: template.subject,
        text,
      }),
    });
    return { attempted: true, ok: response.ok };
  } catch {
    return { attempted: true, ok: false };
  }
}

/**
 * Optional instant notification to a phone via a Telegram bot. Configure
 * TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_CHAT_ID (your own chat id) and every
 * submission appears on your phone within seconds — useful when hosting on GitHub Pages,
 * where no database is available.
 */
async function sendTelegram(env: Env, kind: string, data: Record<string, string>) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return { attempted: false, ok: false };

  const heading =
    kind === 'offer'
      ? 'NEW ISLAND SUBMISSION'
      : kind === 'request'
        ? 'NEW BUYER / TENANT BRIEF'
        : kind === 'feedback'
          ? 'WEBSITE FEEDBACK'
          : 'NEW WEBSITE MESSAGE';

  const text = [
    heading,
    '',
    ...Object.entries(data)
      .filter(([key, value]) => value && !['website', 'userAgent', 'consent', 'kind'].includes(key))
      .map(([key, value]) => `${key}: ${value}`),
    '',
    data.pageUrl ? `Page: ${data.pageUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3800);

  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        disable_web_page_preview: true,
      }),
    });
    const detail = response.ok
      ? undefined
      : ((await response.json().catch(() => null)) as { description?: string } | null)?.description ??
        `HTTP ${response.status}`;
    return { attempted: true, ok: response.ok, detail };
  } catch {
    return { attempted: true, ok: false, detail: 'Could not reach api.telegram.org.' };
  }
}

export async function handleLead(request: Request, env: Env, expectedKind: string) {
  try {
    return await handleLeadSafely(request, env, expectedKind);
  } catch (error) {
    // Never let the visitor meet a Cloudflare error page: answer with something honest and
    // record what happened so the operator can act on it.
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return json(
      {
        ok: false,
        error: 'We could not record your submission just now.',
        detail: detail.slice(0, 200),
      },
      502,
    );
  }
}

async function handleLeadSafely(request: Request, env: Env, expectedKind: string) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return badRequest('Could not read the submitted data.');
  }

  const kind = typeof payload.kind === 'string' ? payload.kind : expectedKind;
  const data = normalise(payload);
  data.userAgent = request.headers.get('user-agent')?.slice(0, 200) ?? '';

  const problem = validate(kind, data);
  if (problem) return badRequest(problem);

  const [stored, mailed, notified] = await Promise.all([
    storeInD1(env, kind, data),
    sendByEmail(env, kind, data),
    sendTelegram(env, kind, data),
  ]);

  if (!stored.ok && !mailed.ok && !notified.ok) {
    const configured = stored.attempted || mailed.attempted || notified.attempted;
    return json(
      {
        ok: false,
        error: configured
          ? 'We could not record your submission just now.'
          : 'The submission service is not configured yet.',
        telegramDetail: notified.detail,
      },
      configured ? 502 : 503,
    );
  }

  // A courtesy confirmation to the person who wrote to us — only when it actually sent.
  const autoReply = mailed.ok ? await sendAutoReply(env, kind, data) : { attempted: false, ok: false };

  const base =
    kind === 'offer'
      ? 'Our team will review the lot details and reply within two business days. Nothing is published without your written approval.'
      : kind === 'request'
        ? 'We will search the open market and our off-market mandates and reply within two business days with anything that matches.'
        : kind === 'feedback'
          ? 'Thank you — your note has reached us. We read every one.'
          : 'Your message is with our team and we will reply within two business days.';

  const message = autoReply.ok
    ? `${base} A confirmation has also been emailed to you.`
    : base;

  return json({
    ok: true,
    message,
    stored: stored.ok,
    emailed: mailed.ok,
    telegram: notified.ok,
    // Present only when Telegram was configured but refused the message, so a broken setup is
    // obvious instead of silent. The form ignores it; the browser devtools or a curl call show it.
    telegramDetail: notified.detail,
    autoReply: autoReply.ok,
  });
}
