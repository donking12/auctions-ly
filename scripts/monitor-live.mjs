#!/usr/bin/env node
/**
 * AUCTIONS.LY — unattended monitor for the live site.
 *
 * Runs on a schedule (see .github/workflows/monitor.yml) and answers three questions without
 * anyone looking:
 *   1. Is the site up, and are the pages a visitor needs all still working?
 *   2. Did anything the brokerage cares about silently break — the price policy, the enquiry
 *      pages, the feeds that Google reads?
 *   3. Is the content engine still publishing, or has it stalled?
 *
 * It alerts through the same Telegram bot the site already uses, so a broken site reaches the
 * operator's phone instead of waiting to be noticed. Silence means everything is fine.
 *
 * Usage:
 *   node scripts/monitor-live.mjs [baseUrl] [--notify-ok]
 */

const base = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'https://auctions.ly').replace(/\/$/, '');
const notifyOk = process.argv.includes('--notify-ok');

const problems = [];
const facts = [];

async function get(pathname, options = {}) {
  const url = pathname.startsWith('http') ? pathname : base + pathname;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { redirect: options.redirect ?? 'follow', signal: controller.signal, cache: 'no-store' });
    const body = await response.text();
    return { ok: response.ok, status: response.status, body, url };
  } catch (error) {
    return { ok: false, status: 0, body: '', url, error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

function check(label, condition, detail = '') {
  if (!condition) problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
  return condition;
}

// ── 1. Every page a visitor or a crawler needs ────────────────────────────────
const pages = [
  ['/', 'home'],
  ['/lots/', 'lots'],
  ['/blog/', 'journal'],
  ['/rentals/', 'rentals'],
  ['/sell-your-lot/', 'sell your lot'],
  ['/request-an-lot/', 'buyer brief'],
  ['/contact/', 'contact'],
  ['/feedback/', 'feedback'],
  ['/robots.txt', 'robots.txt'],
  ['/sitemap-index.xml', 'sitemap'],
  ['/rss.xml', 'RSS feed'],
];

const bodies = new Map();
for (const [pathname, label] of pages) {
  const result = await get(pathname);
  bodies.set(pathname, result.body);
  check(`${label} (${pathname})`, result.ok && result.status === 200, result.error ?? `HTTP ${result.status}`);
}

// ── 2. The rules the brokerage depends on ────────────────────────────────────
const lots = bodies.get('/lots/') ?? '';
const home = bodies.get('/') ?? '';
const contact = bodies.get('/contact/') ?? '';

check('no price anywhere on the lots page', !/USD\s?[\d,]{4,}/.test(lots), 'a price figure appeared');
check('lots page still says Price on request', /Price on request/.test(lots));
check('home page carries no price', !/USD\s?[\d,]{4,}/.test(home));
check('WhatsApp launcher present', /data-wa-toggle/.test(home));
check('business email published', /lot@inbox\.com\.ly/.test(contact));
check('old placeholder email gone', !/hello@lot\.ly/.test(home));

// A page that is linked from the homepage must not 404: catches a broken deploy early.
const linked = [...home.matchAll(/href="(\/[^"#?]*\/)"/g)].map((m) => m[1]);
const unique = [...new Set(linked)].slice(0, 12);
for (const pathname of unique) {
  const result = await get(pathname);
  check(`linked page ${pathname}`, result.status === 200, `HTTP ${result.status}`);
}

// ── 3. Is the content engine still publishing? ───────────────────────────────
const rss = bodies.get('/rss.xml') ?? '';
const items = [...rss.matchAll(/<item>[\s\S]*?<\/item>/g)];
facts.push(`${items.length} article(s) in the feed`);

const dates = [...rss.matchAll(/<pubDate>([^<]+)<\/pubDate>/g)]
  .map((m) => new Date(m[1]))
  .filter((d) => !Number.isNaN(d.getTime()))
  .sort((a, b) => b - a);

if (dates.length > 0) {
  const newest = dates[0];
  const ageDays = Math.round((Date.now() - newest.getTime()) / 86_400_000);
  facts.push(`newest article is ${ageDays} day(s) old (${newest.toISOString().slice(0, 10)})`);
  if (ageDays > 4) {
    problems.push(`the content engine looks stalled — newest article is ${ageDays} days old`);
  }
} else {
  problems.push('the feed contains no readable publication dates');
}

// ── 4. Report ────────────────────────────────────────────────────────────────
function telegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) {
    console.log('   (no Telegram credentials in the environment — alert not sent)');
    return;
  }
  return fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: text.slice(0, 3900), disable_web_page_preview: true }),
  }).catch(() => {});
}

const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);

if (problems.length === 0) {
  console.log(`[monitor] ${base} is healthy — ${stamp}`);
  for (const fact of facts) console.log(`   · ${fact}`);
  if (notifyOk) await telegram(`AUCTIONS.LY is healthy (${stamp}).\n\n${facts.join('\n')}`);
  process.exit(0);
}

console.error(`[monitor] ${problems.length} problem(s) on ${base} — ${stamp}`);
for (const problem of problems) console.error(`   - ${problem}`);

await telegram(
  [
    'AUCTIONS.LY — SITE PROBLEM DETECTED',
    stamp,
    '',
    ...problems.map((p) => `- ${p}`),
    '',
    base,
  ].join('\n'),
);

process.exit(1);
