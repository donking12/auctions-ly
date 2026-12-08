#!/usr/bin/env node
/**
 * ISLAND.LY — add the missing hero photograph to articles that have none.
 *
 * The six earliest articles were written before the image pipeline existed, so their cards
 * and pages show the CSS seascape instead of a photograph. This script gives each of them a
 * hero image and one inline figure, downloaded from Pexels with the same safety filter the
 * content bot uses: nature and coast only, never people, swimwear or fashion.
 *
 * Usage:  node scripts/add-hero-images.mjs [--dry-run]
 */

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog');
const IMAGES_ROOT = path.join(ROOT, 'public', 'images', 'blog');
const SERVED_WIDTH = 1280;
const dryRun = process.argv.includes('--dry-run');

// Same filter as scripts/generate-article.mjs
const UNSAFE =
  /\b(nude|naked|nudity|topless|lingerie|underwear|bikini|swimsuit|swimwear|sensual|erotic|sexy|seductive|glamour|boudoir|breast|cleavage|buttocks|thong|model|models|fashion|posing|pose|portrait|selfie|woman|women|girl|girls|lady|ladies|female|man|men|male|boy|boys|people|person|couple|child|children|kid|tattoo|body|skin)\b/i;
const NATURE =
  /\b(island|islands|islet|sea|ocean|beach|beaches|coast|coastal|coastline|shore|shoreline|lagoon|reef|bay|cove|cliff|cliffs|water|aerial|drone|sunset|sunrise|sky|cloud|clouds|horizon|mountain|mountains|forest|jungle|palm|palms|tree|trees|sand|sandy|wave|waves|rock|rocks|rocky|landscape|nature|scenery|scenic|atoll|archipelago|peninsula|jetty|pier|harbour|harbor|seaplane|boat|yacht|turquoise|mist|fog|volcanic|glacier|fjord|estuary|river|lake|mangrove|dune|valley|hill|hillside|pine|snow|ice|waterfall|creek|strait|channel|terrace|olive|vineyard|countryside|field|meadow|bridge|lighthouse)\b/i;

/** Two queries per article, chosen so the photography genuinely fits the subject. */
const QUERIES = {
  'how-to-buy-a-private-island': ['aerial view tropical island', 'private island lagoon turquoise'],
  'cost-of-owning-a-private-island': ['island coastline aerial', 'rocky island sea cliffs'],
  'cheapest-private-islands-for-sale': ['remote island aerial view', 'small island lagoon'],
  'freehold-vs-leasehold-island-ownership': ['island land aerial view', 'coastal island cliffs'],
  'how-to-sell-a-private-island': ['island jetty sunrise', 'island dock calm sea'],
  'private-island-rentals-guide': ['island beach aerial', 'palm island shoreline'],
  'who-maintains-an-island-when-away': ['island coast aerial calm', 'island shoreline vegetation'],
  'island-lease-extension-and-renewal': ['island coastline aerial', 'coastal land sea view'],
  'hurricane-damage-on-a-private-island': ['storm clouds over sea', 'rough sea coast waves'],
  'adverse-possession-on-remote-island-land': ['remote island land aerial', 'island field coast'],
  'planning-permission-for-a-private-island': ['island land aerial view', 'coastal island hills'],
  'building-on-an-island-without-roads': ['island jungle aerial', 'island shore boat'],
  'island-property-held-in-a-trust': ['island coastline calm sea', 'island property aerial'],
  'native-and-customary-title-claims': ['island landscape aerial', 'tropical island coast'],
  'inspecting-an-island-before-buying': ['island survey aerial view', 'island beach rocks'],
};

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
  if (/\b(island|lagoon|atoll|cay|islet)\b/i.test(alt)) value += 2;
  if (/\b(interior|room|bedroom|kitchen|building|house|resort|hotel|restaurant|crowd|street|city|sign|text)\b/i.test(alt)) value -= 4;
  if (photo.width < 1200) value -= 2;
  return value;
}

async function search(apiKey, query) {
  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', '30');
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

function dimensions(photo) {
  const width = Number(photo.width) || SERVED_WIDTH;
  const height = Number(photo.height) || Math.round(SERVED_WIDTH * 0.667);
  const scale = width > SERVED_WIDTH ? SERVED_WIDTH / width : 1;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function download(photo, target) {
  const base = (photo.src?.large2x || photo.src?.large || photo.src?.original || '').split('?')[0];
  const response = await fetch(`${base}?auto=compress&cs=tinysrgb&w=${SERVED_WIDTH}`);
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, buffer);
  return buffer.length;
}

function figure(src, alt, caption, credit) {
  return [
    '<figure class="article-figure">',
    `  <img src="${src}" alt="${alt.replace(/"/g, "'")}" loading="lazy" decoding="async" />`,
    `  <figcaption>${caption} <span class="article-credit">Photo: ${credit} / Pexels</span></figcaption>`,
    '</figure>',
    '',
  ].join('\n');
}

async function main() {
  const apiKey = loadKey();
  if (!apiKey) {
    console.error('[heroes] PEXELS_API_KEY is not set (env or .env).');
    process.exit(1);
  }

  const files = (await readdir(BLOG_DIR)).filter((name) => name.endsWith('.md'));
  let fixed = 0;

  for (const name of files) {
    const slug = name.replace(/\.md$/, '');
    const full = path.join(BLOG_DIR, name);
    const text = await readFile(full, 'utf8');
    const split = text.split('---');
    if (split.length < 3) continue;
    const frontmatter = split[1];
    if (/^heroImage:/m.test(frontmatter)) continue; // already has a photograph

    const queries = QUERIES[slug] ?? ['private island aerial view', 'island coastline'];
    console.log(`[heroes] ${slug}: searching…`);

    const chosen = [];
    for (const query of queries) {
      if (chosen.length >= 2) break;
      for (const photo of await search(apiKey, query)) {
        if (chosen.some((entry) => entry.photo.id === photo.id)) continue;
        chosen.push({ photo, query });
        break;
      }
    }
    if (chosen.length === 0) {
      console.warn(`[heroes] ${slug}: no suitable photograph found — skipped.`);
      continue;
    }

    const images = [];
    for (const [index, entry] of chosen.entries()) {
      const fileName = index === 0 ? 'hero.jpg' : `img-${index + 1}.jpg`;
      const relative = `/images/blog/${slug}/${fileName}`;
      if (!dryRun) {
        const bytes = await download(entry.photo, path.join(IMAGES_ROOT, slug, fileName));
        console.log(`[heroes]   ${relative} (${Math.round(bytes / 1024)} KB) from "${entry.query}"`);
      }
      const { width, height } = dimensions(entry.photo);
      images.push({
        src: relative,
        alt: String(entry.photo.alt || 'Private island seascape').replace(/"/g, "'"),
        caption: '',
        credit: entry.photo.photographer || 'Pexels contributor',
        creditUrl: entry.photo.url || 'https://www.pexels.com',
        width,
        height,
      });
    }

    const hero = images[0];
    const inline = images[1];

    const fields = [
      `heroImage: ${JSON.stringify(hero.src)}`,
      `heroAlt: ${JSON.stringify(hero.alt)}`,
      'images:',
      ...images.map(
        (image) =>
          `  - src: ${JSON.stringify(image.src)}\n` +
          `    alt: ${JSON.stringify(image.alt)}\n` +
          `    credit: ${JSON.stringify(image.credit)}\n` +
          `    creditUrl: ${JSON.stringify(image.creditUrl)}\n` +
          `    width: ${image.width}\n` +
          `    height: ${image.height}`,
      ),
      '',
    ].join('\n');

    // put the new fields at the end of the frontmatter block
    const newFrontmatter = `${frontmatter.replace(/\s*$/, '')}\n${fields}`;

    let body = split.slice(2).join('---');
    if (inline && !/<figure/.test(body)) {
      const caption = 'Photography chosen to illustrate the setting, not a specific property.';
      const block = figure(inline.src, inline.alt, caption, inline.credit);
      if (/^##\s/m.test(body)) {
        body = body.replace(/^##\s/m, `${block}\n## `);
      } else {
        body = `${block}\n${body}`;
      }
    }

    if (!dryRun) {
      await writeFile(full, `---${newFrontmatter}---${body}`, 'utf8');
      fixed += 1;
    }
    console.log(`[heroes] ${slug}: ${images.length} image(s) added${dryRun ? ' (dry run)' : ''}`);
  }

  console.log(`[heroes] done — ${fixed} article(s) updated.`);
}

main().catch((error) => {
  console.error('[heroes] fatal:', error.message);
  process.exit(1);
});
