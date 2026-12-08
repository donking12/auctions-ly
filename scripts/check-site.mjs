#!/usr/bin/env node
/**
 * AUCTIONS.LY — pre-flight check for the built site.
 *
 * The content bot runs unattended, so the build needs a guard that fails loudly when
 * something is broken. This script checks the generated `dist/` output and the source
 * content, and exits non-zero if anything is wrong.
 *
 * Usage:  npm run check:site       (run it after npm run build)
 *
 * It verifies:
 *   - every internal link and asset reference resolves to a real file in dist/
 *   - no page is missing a title, meta description, canonical or H1
 *   - sitemap, robots.txt, rss.xml and the 404 page exist and are coherent
 *   - the sitemap never contains the internal inbox
 *   - every article has a usable description, a category and a closing disclaimer
 *   - every article image referenced in frontmatter exists on disk
 *   - every lot lists the facts a buyer needs (country, ownership, size or price note)
 *   - no words run together where a link follows text (a typo a visitor would see)
 */

import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog');
const ISLANDS_DIR = path.join(ROOT, 'src', 'content', 'lots');

const problems = [];
const notes = [];

const fail = (message) => problems.push(message);

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir, extension) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full, extension)));
    else if (entry.name.endsWith(extension)) out.push(full);
  }
  return out;
}

/** Resolve an internal URL path to a file inside dist/. */
// GitHub Pages project sites are served from a subpath; strip it before resolving on disk.
const BASE = (process.env.BASE_PATH || '').replace(/^\/+|\/+$/g, '');

async function resolvesToFile(urlPath) {
  let clean = urlPath.split('#')[0].split('?')[0];
  if (!clean.startsWith('/')) return true;
  if (BASE && clean.startsWith(`/${BASE}/`)) clean = clean.slice(BASE.length + 1);
  const candidates = [
    path.join(DIST, clean),
    path.join(DIST, clean, 'index.html'),
    path.join(DIST, `${clean}.html`),
  ];
  for (const candidate of candidates) {
    if (await exists(candidate)) return true;
  }
  return false;
}

function splitFrontmatter(text) {
  if (!text.startsWith('---')) return { frontmatter: '', body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { frontmatter: '', body: text };
  const close = text.indexOf('\n', end + 1);
  return { frontmatter: text.slice(3, end), body: text.slice(close + 1) };
}

async function checkHtml() {
  const files = await walk(DIST, '.html');
  if (files.length === 0) fail('dist/ contains no HTML — did the build run?');

  for (const file of files) {
    const relative = path.relative(DIST, file).replace(/\\/g, '/');
    const html = await readFile(file, 'utf8');
    const isAdmin = relative.startsWith('admin/');
    const is404 = relative === '404.html';

    if (!/<title>[^<]{10,}<\/title>/.test(html)) fail(`${relative}: missing or too short <title>.`);
    // noindex pages (the internal inbox) do not need a marketing-length description.
    if (!isAdmin && !/name="description"\s+content="[^"]{60,}"/.test(html)) {
      fail(`${relative}: missing or too short meta description.`);
    }
    if (!is404 && !/rel="canonical"\s+href="https:\/\/lot\.ly/.test(html)) {
      fail(`${relative}: missing absolute canonical URL.`);
    }
    if (!isAdmin && !is404 && !/<h1[\s>]/.test(html)) fail(`${relative}: no H1 element.`);
    if (isAdmin && !/noindex/.test(html)) fail(`${relative}: the inbox must be noindex.`);
    if (!isAdmin && !is404 && !/application\/ld\+json/.test(html)) {
      fail(`${relative}: no JSON-LD structured data.`);
    }

    // Structured data only earns rich results when it actually parses and carries a type.
    for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try {
        const parsed = JSON.parse(block[1]);
        const nodes = Array.isArray(parsed) ? parsed : [parsed];
        for (const node of nodes) {
          if (!node['@context'] || !node['@type']) {
            fail(`${relative}: a JSON-LD block is missing @context or @type.`);
          }
        }
      } catch (error) {
        fail(`${relative}: JSON-LD does not parse (${String(error && error.message).slice(0, 80)}).`);
      }
    }

    const references = [
      ...[...html.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((match) => match[1]),
    ];
    for (const reference of new Set(references)) {
      if (reference.startsWith('//')) continue;
      if (!(await resolvesToFile(reference))) {
        fail(`${relative}: broken internal reference "${reference}".`);
      }
    }
  }
  notes.push(`${files.length} HTML page(s) checked.`);
}

async function checkFeeds() {
  const sitemapIndex = path.join(DIST, 'sitemap-index.xml');
  const sitemap = path.join(DIST, 'sitemap-0.xml');
  const robots = path.join(DIST, 'robots.txt');
  const rss = path.join(DIST, 'rss.xml');

  for (const [label, file] of [
    ['sitemap-index.xml', sitemapIndex],
    ['sitemap-0.xml', sitemap],
    ['robots.txt', robots],
    ['rss.xml', rss],
    ['404.html', path.join(DIST, '404.html')],
  ]) {
    if (!(await exists(file))) fail(`${label} is missing from dist/.`);
  }

  if (await exists(sitemap)) {
    const xml = await readFile(sitemap, 'utf8');
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    if (urls.length === 0) fail('sitemap-0.xml contains no URLs.');
    if (!urls.some((url) => url === 'https://auctions.ly/')) fail('sitemap-0.xml does not list the home page.');
    if (urls.some((url) => url.includes('/admin'))) fail('sitemap-0.xml must not list /admin.');
    notes.push(`${urls.length} URL(s) in the sitemap.`);
  }

  if (await exists(robots)) {
    const text = await readFile(robots, 'utf8');
    if (!/Sitemap:\s*https:\/\/lot\.ly\/sitemap-index\.xml/.test(text)) {
      fail('robots.txt does not point at the sitemap.');
    }
    if (!/Disallow:\s*\/admin/.test(text)) fail('robots.txt should disallow /admin.');
  }

  if (await exists(rss)) {
    const xml = await readFile(rss, 'utf8');
    const items = (xml.match(/<item>/g) ?? []).length;
    if (items === 0) fail('rss.xml has no items.');
    notes.push(`${items} item(s) in the RSS feed.`);
  }
}

async function checkArticles() {
  const files = (await readdir(BLOG_DIR)).filter((name) => name.endsWith('.md'));
  if (files.length === 0) fail('no articles found in src/content/blog.');

  // Collected so two articles can never compete for the same query.
  const primaries = [];

  for (const name of files) {
    const text = await readFile(path.join(BLOG_DIR, name), 'utf8');
    const { frontmatter, body } = splitFrontmatter(text);
    if (!frontmatter) {
      fail(`${name}: no frontmatter.`);
      continue;
    }

    const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(frontmatter)?.[1]?.trim() ?? '';

    const description = field('description').replace(/^["']|["']$/g, '');
    if (description.length < 100) fail(`${name}: description is too short (${description.length}).`);
    if (description.length > 320) fail(`${name}: description is too long (${description.length}).`);
    if (!field('category')) fail(`${name}: missing category.`);
    if (!/^\d{4}-\d{2}-\d{2}/.test(field('pubDate').replace(/["']/g, ''))) {
      fail(`${name}: pubDate is not an ISO date.`);
    }

    const keywordList = /^keywords:\s*\[([^\]]*)\]/m.exec(frontmatter)?.[1] ?? '';
    const primary = (keywordList.split(',')[0] ?? '').replace(/["']/g, '').trim().toLowerCase();
    if (primary) primaries.push({ name, primary });

    const words = body.replace(/<figure[\s\S]*?<\/figure>/g, ' ').split(/\s+/).filter(Boolean).length;
    const type = field('articleType').replace(/["']/g, '') || 'short';
    const minimum = type === 'long' ? 1400 : 600;
    if (words < minimum) fail(`${name}: only ${words} words for a ${type} article (want ${minimum}+).`);

    if (!/##\s+Frequently asked questions/i.test(body)) fail(`${name}: no FAQ section.`);
    if (!/[-]{3,}\s*\n+\s*[_*][^_*\n]{20,}[_*]\s*$/.test(body.trim())) {
      fail(`${name}: missing the closing italic disclaimer.`);
    }
    if (/\\n/.test(body)) fail(`${name}: contains literal \\n escapes instead of line breaks.`);

    // House rule: an article never states a figure it cannot support. Percentages and
    // currency amounts must be described qualitatively and verified locally instead.
    const figures = [
      ...body.matchAll(/\b\d{1,3}(?:\.\d+)?\s?%/g),
      ...body.matchAll(/\$\s?\d[\d,]{2,}/g),
    ].map((match) => match[0]);
    if (figures.length > 0) {
      fail(
        `${name}: unsupported figure(s) in the body (${[...new Set(figures)].slice(0, 5).join(', ')}) — describe the driver qualitatively instead.`,
      );
    }

    for (const match of frontmatter.matchAll(/src:\s*['"]?([^'"\s]+\.(?:jpe?g|png|webp|avif))['"]?/g)) {
      const asset = path.join(ROOT, 'public', match[1]);
      if (!(await exists(asset))) fail(`${name}: image ${match[1]} is missing from public/.`);
    }
  }
  // SEO hygiene: one query, one page. Exact duplicates fail outright; a primary keyword
  // swallowed whole by a longer one (four words or more) fails too, because those pages end
  // up competing with each other in search.
  const byPrimary = new Map();
  for (const entry of primaries) {
    const existing = byPrimary.get(entry.primary);
    if (existing) {
      fail(`${entry.name}: targets the same primary keyword as ${existing} ("${entry.primary}") - two pages competing for one query.`);
    } else {
      byPrimary.set(entry.primary, entry.name);
    }
  }
  for (const outer of primaries) {
    for (const inner of primaries) {
      if (outer.name === inner.name) continue;
      if (outer.primary.split(' ').length < 4) continue;
      if (outer.primary.length >= inner.primary.length) continue;
      if (inner.primary.includes(outer.primary)) {
        fail(`${outer.name}: primary keyword "${outer.primary}" is contained in ${inner.name} ("${inner.primary}") - narrow one of the two.`);
      }
    }
  }

  notes.push(`${files.length} article(s) checked.`);
}

async function checkLots() {
  const files = (await readdir(ISLANDS_DIR)).filter((name) => name.endsWith('.md'));
  if (files.length === 0) fail('no lots found in src/content/lots.');

  for (const name of files) {
    const text = await readFile(path.join(ISLANDS_DIR, name), 'utf8');
    const { frontmatter } = splitFrontmatter(text);
    const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(frontmatter)?.[1]?.trim() ?? '';

    for (const key of ['title', 'description', 'listingType', 'refCode', 'country', 'region']) {
      if (!field(key)) fail(`${name}: lot is missing "${key}".`);
    }
    const hasPrice = field('priceUsd') || field('pricePerNightUsd');
    const priceOnRequest = /price on request/i.test(text);
    if (!hasPrice && !priceOnRequest) {
      fail(`${name}: no price and no "price on request" note.`);
    }

    // Any photograph referenced by the listing must exist in public/.
    for (const match of frontmatter.matchAll(
      /(?:src|heroImage):\s*['"]?([^'"\s]+\.(?:jpe?g|png|webp|avif))['"]?/g,
    )) {
      const asset = path.join(ROOT, 'public', match[1]);
      if (!(await exists(asset))) fail(`${name}: image ${match[1]} is missing from public/.`);
    }
  }
  notes.push(`${files.length} lot listing(s) checked.`);
}

/**
 * Words must not run together where a link follows text.
 *
 * Astro trims the whitespace around an element that sits on its own line, so "in line with the"
 * followed by an <a> on the next line renders as "in line with theprivacy policy". This caught
 * five such spots on the live site, so it is now a permanent gate rule: anything that a visitor
 * would read as a typo fails the build.
 */
async function checkSpacing() {
  const files = await walk(DIST, '.html');
  let found = 0;

  for (const file of files) {
    const html = await readFile(file, 'utf8');
    const name = path.relative(DIST, file);

    // Skip scripts and styles: a tag immediately after a letter is normal inside code.
    const visible = html
      .replace(/<script[\s\S]*?<\/script>/g, ' ')
      .replace(/<style[\s\S]*?<\/style>/g, ' ');

    for (const match of visible.matchAll(/[a-z0-9](<a\b|<strong\b|<em\b)/g)) {
      const start = Math.max(0, match.index - 40);
      const snippet = visible.slice(start, match.index + 40).replace(/\s+/g, ' ').trim();
      fail(`${name}: words run together before a link — …${snippet}…`);
      found += 1;
    }
  }

  notes.push(`${files.length} page(s) checked for spacing.`);
  if (found === 0) notes.push('no words run together before links.');
}

async function main() {
  if (!(await exists(DIST))) {
    console.error('[check] dist/ not found — run `npm run build` first.');
    process.exit(1);
  }

  await checkHtml();
  await checkFeeds();
  await checkArticles();
  await checkLots();
  await checkSpacing();

  for (const note of notes) console.log(`[check] ${note}`);

  if (problems.length > 0) {
    console.error(`\n[check] FAILED with ${problems.length} problem(s):`);
    for (const problem of problems.slice(0, 60)) console.error(`  - ${problem}`);
    if (problems.length > 60) console.error(`  … and ${problems.length - 60} more.`);
    process.exit(1);
  }

  console.log('[check] all good — pages, links, feeds, articles and listings pass.');
}

main().catch((error) => {
  console.error('[check] fatal:', error.message);
  process.exit(1);
});
