#!/usr/bin/env node
/**
 * ISLAND.LY — photography for the front of the site.
 *
 * The homepage hero, the listing pages and the sample island cards were rendering generated CSS
 * seascapes rather than photographs, which reads as "no image". This downloads general
 * landscape photography (never a specific property, never a person) for:
 *
 *   - the hero of the homepage and of the islands, rentals and journal pages
 *   - each sample island card: one hero and one gallery photograph
 *
 * Every file records its photographer and source URL in content/photo-credits.json, and every
 * image is labelled as illustrative wherever it appears, because these are places, not listings.
 *
 * Usage:  node scripts/add-site-photos.mjs [--force]
 */

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const CREDITS_FILE = path.join(ROOT, 'content', 'photo-credits.json');
const force = process.argv.includes('--force');

const UNSAFE =
  /\b(nude|naked|nudity|topless|lingerie|underwear|bikini|swimsuit|swimwear|sensual|erotic|sexy|seductive|glamour|boudoir|breast|cleavage|buttocks|thong|model|models|fashion|posing|pose|portrait|selfie|woman|women|girl|girls|lady|ladies|female|man|men|male|boy|boys|people|person|couple|child|children|kid|tattoo|body|skin)\b/i;
const NATURE =
  /\b(island|islands|islet|sea|ocean|beach|beaches|coast|coastal|coastline|shore|shoreline|lagoon|reef|bay|cove|cliff|cliffs|water|aerial|drone|sunset|sunrise|sky|cloud|clouds|horizon|mountain|mountains|forest|jungle|palm|palms|tree|trees|sand|sandy|wave|waves|rock|rocks|rocky|landscape|nature|scenery|scenic|atoll|archipelago|peninsula|jetty|pier|harbour|harbor|boat|yacht|turquoise|mist|fog|volcanic|glacier|fjord|estuary|river|lake|mangrove|dune|valley|hill|hillside|pine|snow|ice|waterfall|creek|strait|channel|terrace|countryside|field|meadow|bridge|lighthouse|archipelago)\b/i;

/** Wide, general photography for the front of the site. */
const SECTIONS = [
  {
    name: 'home',
    width: 1920,
    queries: ['aerial uninhabited island lagoon turquoise', 'deserted tropical island from above', 'empty island beach aerial view'],
  },
  {
    name: 'islands',
    width: 1600,
    queries: ['wild island coastline from above', 'uninhabited island sea cliffs aerial'],
  },
  {
    name: 'rentals',
    width: 1600,
    queries: ['empty white sand beach turquoise aerial', 'palm trees shoreline from above'],
  },
  {
    name: 'journal',
    width: 1600,
    queries: ['calm sea horizon small island sunset', 'rocky island ocean wilderness'],
  },
];

/** General photography for the sample cards — never presented as a specific island. */
const ISLANDS = [
  { slug: 'bay-of-islands-new-zealand', queries: ['green island bay aerial', 'coastal inlet cliffs green'] },
  { slug: 'west-cork-ireland', queries: ['atlantic coastline cliffs ireland', 'rocky shore green hills sea'] },
  { slug: 'palawan-philippines', queries: ['limestone island lagoon aerial', 'tropical island karst sea'] },
  { slug: 'stockholm-archipelago-sweden', queries: ['archipelago islands pine forest sea', 'nordic island rocky shore'] },
  { slug: 'fiji-south-pacific', queries: ['south pacific island reef aerial', 'coral reef lagoon island'] },
];

function loadKey() {
  if (process.env.PEXELS_API_KEY) return process.env.PEXELS_API_KEY;
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) return '';
  const match = /^PEXELS_API_KEY\s*=\s*(.+)$/m.exec(readFileSync(file, 'utf8'));
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : '';
}

function score(photo) {
  const alt = String(photo.alt ?? '').trim();
  if (alt.length < 6) return -1;
  if (UNSAFE.test(alt)) return -1;
  let value = 0;
  if (NATURE.test(alt)) value += 3;
  if (/\b(aerial|drone|top view|from above|bird'?s eye)\b/i.test(alt)) value += 2;
  if (/\b(island|lagoon|atoll|cay|islet|archipelago)\b/i.test(alt)) value += 2;
  if (/\b(interior|room|bedroom|kitchen|building|buildings|house|houses|resort|resorts|hotel|hotels|bungalow|bungalows|overwater|villa|villas|hut|huts|lodge|restaurant|crowd|crowds|tourist|tourists|street|city|bridge|sign|text|boat|boats|ship)\b/i.test(alt))
    value -= 4;
  if (photo.width < 1400) value -= 2;
  return value;
}

async function search(apiKey, query) {
  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', '40');
  url.searchParams.set('orientation', 'landscape');
  url.searchParams.set('size', 'large');
  const response = await fetch(url, { headers: { authorization: apiKey } });
  if (!response.ok) return [];
  const payload = await response.json();
  return (payload.photos ?? [])
    .map((photo) => ({ photo, value: score(photo) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value)
    .map((entry) => entry.photo);
}

async function download(photo, target, width) {
  const base = (photo.src?.large2x || photo.src?.large || photo.src?.original || '').split('?')[0];
  const response = await fetch(`${base}?auto=compress&cs=tinysrgb&w=${width}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, buffer);
  return buffer.length;
}

async function pick(apiKey, queries, used) {
  for (const query of queries) {
    for (const photo of await search(apiKey, query)) {
      if (used.has(photo.id)) continue;
      used.add(photo.id);
      return { photo, query };
    }
  }
  return null;
}

async function main() {
  const apiKey = loadKey();
  if (!apiKey) {
    console.error('[photos] PEXELS_API_KEY is not set (environment or .env).');
    process.exit(1);
  }

  const credits = existsSync(CREDITS_FILE)
    ? JSON.parse(await readFile(CREDITS_FILE, 'utf8'))
    : { note: 'General illustrative photography. Not a photograph of any property offered for sale.', images: {} };

  const used = new Set();
  let downloaded = 0;

  // ── Section heroes ──────────────────────────────────────────────────────────
  for (const section of SECTIONS) {
    const relative = `/images/site/${section.name}.jpg`;
    const target = path.join(PUBLIC, relative);
    if (existsSync(target) && !force) {
      console.log(`[photos] ${relative} already present — skipped`);
      continue;
    }
    const chosen = await pick(apiKey, section.queries, used);
    if (!chosen) {
      console.warn(`[photos] ${section.name}: no suitable photograph found`);
      continue;
    }
    const bytes = await download(chosen.photo, target, section.width);
    credits.images[relative] = {
      kind: 'section hero',
      area: section.name,
      alt: chosen.photo.alt ?? '',
      credit: chosen.photo.photographer ?? 'Pexels contributor',
      creditUrl: chosen.photo.url ?? 'https://www.pexels.com',
    };
    downloaded += 1;
    console.log(`[photos] ${relative} (${Math.round(bytes / 1024)} KB) via "${chosen.query}"`);
  }

  // ── Sample island cards ─────────────────────────────────────────────────────
  for (const island of ISLANDS) {
    const hero = `/images/islands/${island.slug}/hero.jpg`;
    const second = `/images/islands/${island.slug}/img-2.jpg`;
    if (existsSync(path.join(PUBLIC, hero)) && !force) {
      console.log(`[photos] ${island.slug} already has a hero — skipped`);
      continue;
    }
    for (const [relative, label] of [
      [hero, 'hero'],
      [second, 'gallery'],
    ]) {
      const chosen = await pick(apiKey, island.queries, used);
      if (!chosen) {
        console.warn(`[photos] ${island.slug}/${label}: nothing suitable found`);
        continue;
      }
      const bytes = await download(chosen.photo, path.join(PUBLIC, relative), 1280);
      credits.images[relative] = {
        kind: `sample island ${label}`,
        area: island.slug,
        alt: chosen.photo.alt ?? '',
        credit: chosen.photo.photographer ?? 'Pexels contributor',
        creditUrl: chosen.photo.url ?? 'https://www.pexels.com',
      };
      downloaded += 1;
      console.log(`[photos] ${relative} (${Math.round(bytes / 1024)} KB) via "${chosen.query}"`);
    }
  }

  await writeFile(CREDITS_FILE, `${JSON.stringify(credits, null, 2)}\n`, 'utf8');
  console.log(`[photos] done — ${downloaded} photograph(s) downloaded, credits written to content/photo-credits.json`);
}

main().catch((error) => {
  console.error('[photos] fatal:', error.message);
  process.exit(1);
});
