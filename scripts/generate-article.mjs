#!/usr/bin/env node
/**
 * ISLAND.LY - automated content writer.
 *
 * What it does, in order:
 *   1. reads the binding writing rules in `content/instructions.md`
 *   2. picks the next unused keyword topic from `content/keywords-*.json`
 *   3. asks Groq to write the article as strict JSON
 *   4. runs a fact-safety and structure audit, and asks for one repair pass if needed
 *   5. fetches topical landscape photography from Pexels, filtered for safety and relevance
 *   6. writes `src/content/blog/<slug>.md` with images, credits and a scheduled publication date
 *   7. records everything in `content/state.json`
 *
 * Usage:
 *   node scripts/generate-article.mjs --mode=auto
 *   node scripts/generate-article.mjs --mode=bootstrap      # 3 long + 3 short, dated -1/0/+1
 *   node scripts/generate-article.mjs --mode=daily           # 1 article, alternating type
 *   node scripts/generate-article.mjs --count=2 --type=long
 *   node scripts/generate-article.mjs --count=3 --offset=1   # publishes over the next 3 days
 *   node scripts/generate-article.mjs --dry-run              # no API calls, shows the plan
 *   node scripts/generate-article.mjs --list-models          # show models available on the key
 *
 * Environment (see .env.example):
 *   GROQ_API_KEY   required
 *   PEXELS_API_KEY required for images (the run continues without images if it is missing)
 *   GROQ_MODEL     optional, default openai/gpt-oss-120b
 *   GROQ_MODEL_LONG / GROQ_MODEL_SHORT  optional per-type overrides
 */

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'content');
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog');
const IMAGES_ROOT = path.join(ROOT, 'public', 'images', 'blog');
const STATE_FILE = path.join(CONTENT_DIR, 'state.json');
const INSTRUCTIONS_FILE = path.join(CONTENT_DIR, 'instructions.md');
// Keyword files are discovered automatically: content/keywords-*.json (add as many as you like).

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const PEXELS_URL = 'https://api.pexels.com/v1/search';

const ALLOWED_INTERNAL_LINKS = [
  '/islands/',
  '/rentals/',
  '/sell-your-island/',
  '/request-an-island/',
  '/how-it-works/',
  '/about/',
  '/contact/',
  '/blog/',
  '/privacy/',
  '/terms/',
];

/* ?? tiny helpers ??????????????????????????????????????????????????????????? */

const log = (...args) => console.log('[content-bot]', ...args);
const warn = (...args) => console.warn('[content-bot]', ...args);

function parseArgs(argv) {
  const args = {};
  for (const raw of argv.slice(2)) {
    const [key, value] = raw.replace(/^--/, '').split('=');
    args[key] = value === undefined ? true : value;
  }
  return args;
}

function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key]) continue;
    process.env[key] = rawValue.replace(/^["']|["']$/g, '').trim();
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const todayISO = (offsetDays = 0) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

function yamlValue(value) {
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (value === null || value === undefined) return 'null';
  return JSON.stringify(String(value));
}

/* ?? state and topics ??????????????????????????????????????????????????????? */

async function loadState() {
  if (!existsSync(STATE_FILE)) {
    return { version: 1, lastRun: null, lastType: null, published: [] };
  }
  try {
    const state = JSON.parse(await readFile(STATE_FILE, 'utf8'));
    return { version: 1, lastRun: null, lastType: null, published: [], ...state };
  } catch {
    warn('state.json was unreadable - starting a fresh state file.');
    return { version: 1, lastRun: null, lastType: null, published: [] };
  }
}

async function saveState(state) {
  state.lastRun = new Date().toISOString();
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

async function loadTopics() {
  const topics = [];
  const seen = new Set();
  const files = (await readdir(CONTENT_DIR))
    .filter((name) => /^keywords-.*\.json$/i.test(name))
    .sort();
  if (files.length === 0) warn('no content/keywords-*.json files found.');

  for (const file of files) {
    const full = path.join(CONTENT_DIR, file);
    if (!existsSync(full)) continue;
    const parsed = JSON.parse(await readFile(full, 'utf8'));
    for (const topic of parsed.topics ?? []) {
      if (!topic.slug || !topic.primary) continue;
      if (seen.has(topic.slug)) continue; // first definition wins
      seen.add(topic.slug);
      topics.push({ ...topic, type: topic.type || parsed.kind || 'short' });
    }
  }
  return topics;
}

function unusedTopics(topics, state) {
  const used = new Set(state.published.map((entry) => entry.slug));
  return topics.filter((topic) => !used.has(topic.slug));
}

/* ?? Groq ??????????????????????????????????????????????????????????????????? */

function resolveModel(type) {
  const fallback = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  if (type === 'long') return process.env.GROQ_MODEL_LONG || fallback;
  if (type === 'short') return process.env.GROQ_MODEL_SHORT || fallback;
  return fallback;
}

function withReasoning(body) {
  const model = String(body.model || '');
  const effort = process.env.GROQ_REASONING_EFFORT || (model.includes('gpt-oss') ? 'low' : '');
  if (!effort || body.reasoning_effort) return body;
  return { ...body, reasoning_effort: effort };
}

async function groqFetch(body, attempt = 0) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not set.');

  // Respect the account's tokens-per-minute ceiling: prompt + completion must fit.
  const tpmLimit = Number(process.env.GROQ_TPM_LIMIT || 8000);
  const estimatedInput = Math.ceil(JSON.stringify(body.messages ?? []).length / 4);
  const budget = tpmLimit - estimatedInput - 300;
  if (budget < 900) {
    throw new Error(`input needs about ${estimatedInput} tokens but the account allows ${tpmLimit} per minute`);
  }
  const request = { ...body, max_tokens: Math.min(Number(body.max_tokens) || 4000, budget) };

  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(withReasoning(request)),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    if (response.status === 400 && /reasoning_effort/i.test(detail) && body.reasoning_effort) {
      const retry = { ...body };
      delete retry.reasoning_effort;
      return groqFetch(retry, attempt);
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (retryable && attempt < 5) {
      const wait = 15000 * (attempt + 1);
      warn(`Groq ${response.status}; retrying in ${wait / 1000}s`);
      await sleep(wait);
      return groqFetch(body, attempt + 1);
    }
    throw new Error(`Groq request failed (${response.status}): ${detail.slice(0, 400)}`);
  }

  const payload = await response.json();
  return payload.choices?.[0]?.message?.content ?? '';
}

function parseArticleJson(raw) {
  let text = String(raw).trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Model did not return a JSON object.');
  return JSON.parse(text.slice(start, end + 1));
}

function buildUserPrompt(topic, type, date, imageCount) {
  const words = type === 'long' ? '1,800-2,300 (never below 1,650)' : '800-950';
  const faqCount = type === 'long' ? 5 : 4;
  const sections = type === 'long' ? '8-12' : '4-6';

  return `Write one ${type === 'long' ? 'long-form definitive guide' : 'short focused article'} for ISLAND.LY.

PRIMARY KEYWORD (must be targeted): ${topic.primary}
SECONDARY KEYWORDS: ${(topic.secondary ?? []).join(', ') || '-'}
CATEGORY (use exactly this string): ${topic.category ?? 'Buying Guide'}
INTENT: ${topic.intent ?? 'informational'}
EDITORIAL ANGLE: ${topic.angle ?? 'Be useful and honest.'}
REQUIRED SLUG: ${topic.slug}
PUBLICATION DATE: ${date}

HARD REQUIREMENTS
- Body length: ${words} words (count carefully).
- Number of "##" sections: ${sections}, each covering one self-contained idea.
- Images: exactly ${imageCount} marker(s), on their own line, numbered sequentially as [[IMAGE:1]] - [[IMAGE:${imageCount}]]. Each image needs a "query" of 2-4 plain English words describing a LANDSCAPE or SEASCAPE only (islands, coastlines, ocean, reefs, cliffs, forest, aerial water views). Never describe people, faces, crowds, interiors, cities or text.
- FAQ section titled "## Frequently asked questions" with ${faqCount} "###" questions.
- Exactly one markdown table.
- End with "---" then one italic sentence: general information, not legal, tax or financial advice, obtain local professional advice.
- No H1 in the body, no frontmatter, no HTML, no emojis, no invented statistics, prices, studies, sources, properties or people. Where a figure varies, say it varies and must be verified.
- Internal links allowed (maximum 3, descriptive anchor text): ${ALLOWED_INTERNAL_LINKS.join(', ')}

Reply with the single JSON object described in your instructions and nothing else.`;
}

/* ?? article audit ?????????????????????????????????????????????????????????? */

const FORBIDDEN_PHRASES = [
  /in today'?s fast[- ]paced world/i,
  /when it comes to/i,
  /delve into/i,
  /game[- ]changer/i,
  /it'?s important to note/i,
  /hidden gem/i,
  /nestled (?:in|among|between)/i,
  /\bwe\s+guarantee\b/i,
  /\bguarantee(?:s|d)?\s+(?:returns?|profits?|income|growth|sales?|a sale|results?|prices?|value|outcomes?)\b/i,
  /risk[- ]free/i,
  /once in a lifetime/i,
  /the world'?s (?:best|most exclusive|most beautiful)/i,
];

const CITATION_RISK = [
  /\b\d{1,3}(?:\.\d+)?\s?%/g,
  /\$\s?\d[\d,]{2,}/g,
  /\b(?:study|survey|research|report)s?\s+(?:show|shows|found|suggest|indicate)/i,
  /according to (?:a|the) (?:study|survey|report|recent)/i,
];

function auditArticle(article, type, imageCount) {
  const problems = [];
  const body = String(article.body ?? '');
  const words = body.replace(/\[\[IMAGE:\d+\]\]/g, ' ').split(/\s+/).filter(Boolean).length;

  if (!article.title || article.title.length < 25) problems.push('title is missing or too short.');
  if (!article.description || article.description.length < 120 || article.description.length > 200) {
    problems.push(`description length is ${article.description?.length ?? 0} (want 140-160).`);
  }
  const minWords = type === 'long' ? 1400 : 620;
  const maxWords = type === 'long' ? 2800 : 1150;
  if (words < minWords || words > maxWords) {
    problems.push(`body is ${words} words (want ${minWords}-${maxWords}).`);
  }
  if (/^#\s/m.test(body)) problems.push('body contains an H1 heading.');
  if (/\\\\n/.test(body)) problems.push('body contains literal escape sequences instead of line breaks.');
  if (!/##\s+Frequently asked questions/i.test(body)) problems.push('missing FAQ section.');
  if (!/[-]{3,}\s*\n+\s*[_*]/.test(body.trim())) problems.push('missing closing italic disclaimer after a rule.');

  const markers = [...body.matchAll(/\[\[IMAGE:(\d+)\]\]/g)].map((m) => Number(m[1]));
  if (markers.length !== imageCount) problems.push(`found ${markers.length} image markers, expected ${imageCount}.`);
  markers.forEach((marker, index) => {
    if (marker !== index + 1) problems.push(`image markers are not sequential (found ${marker} at position ${index + 1}).`);
  });
  if (Array.isArray(article.images) && article.images.length !== markers.length) {
    problems.push(`images array has ${article.images.length} entries for ${markers.length} markers.`);
  }

  for (const pattern of FORBIDDEN_PHRASES) {
    if (pattern.test(body)) problems.push(`forbidden phrasing: ${pattern}.`);
  }
  const citations = CITATION_RISK.flatMap((pattern) => [...body.matchAll(pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + 'g'))].map((m) => m[0]));
  if (citations.length > 0) {
    problems.push(`unsupported figures or citations to verify: ${[...new Set(citations)].slice(0, 8).join(', ')}`);
  }
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(body)) problems.push('body contains emoji.');

  return { problems, words, markerCount: markers.length, citations };
}

function insertSections(body, extra) {
  const faq = /^##\s+Frequently asked questions/im;
  if (faq.test(body)) return body.replace(faq, () => `${extra}

## Frequently asked questions`);
  return `${body}

${extra}`;
}

async function expandSections(topic, type, needWords) {
  const target = Math.max(250, Math.min(900, Math.round(needWords)));
  const prompt = `You are adding content to an existing article for ISLAND.LY.

SUBJECT: ${topic.primary}
SECONDARY KEYWORDS: ${(topic.secondary ?? []).join(', ') || '-'}

Write ONLY new markdown body sections — "##" level headings, each with 2-4 short paragraphs — totalling about ${target} words. Cover practical angles that are not obvious from the subject line: checks to perform, common mistakes, cost drivers, jurisdiction variables, questions to put to a lawyer or surveyor, or a short checklist.

Rules:
- Return markdown text only. No JSON, no frontmatter, no title, no images, no "Frequently asked questions" section, no closing disclaimer.
- Start directly with a "##" heading.
- Never invent statistics, percentages, prices, studies or sources. Where a figure varies by country or deal, say so.
- Calm expert tone, short sentences, British spelling, no emojis.`;

  const raw = await groqFetch({
    model: resolveModel(type),
    temperature: 0.7,
    messages: [
      {
        role: 'system',
        content:
          'You write precise, honest editorial content for a private island brokerage. Return markdown only.',
      },
      { role: 'user', content: prompt },
    ],
  });
  return String(raw)
    .replace(/\\n/g, '\n')
    .trim()
    .replace(/^```(?:markdown)?\s*/i, '')
    .replace(/```$/, '')
    .trim();
}

async function repairArticle(article, problems, topic, type, imageCount) {
  log(`asking the model to repair ${problems.length} issue(s)-`);
  const prompt = `${buildUserPrompt(topic, type, todayISO(), imageCount)}

YOUR PREVIOUS DRAFT HAD THESE PROBLEMS - fix every one of them and return the corrected JSON object:
${problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n')}

Pay special attention to removing every specific statistic, percentage, dollar figure, study or survey reference. Replace them with honest, categorical descriptions of what drives the number, followed by advice to verify locally.

Do not shorten the article: keep the full body length inside the range required above and keep every section.

PREVIOUS DRAFT (for reference only - rewrite it, do not comment on it):
${JSON.stringify({ title: article.title, description: article.description, body: article.body, images: article.images })}`;

  const raw = await groqFetch({
    model: resolveModel(type),
    temperature: 0.6,
    max_tokens: type === 'long' ? 8000 : 4000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: await readFile(INSTRUCTIONS_FILE, 'utf8') },
      { role: 'user', content: prompt },
    ],
  });
  return parseArticleJson(raw);
}

/* ?? Pexels images ?????????????????????????????????????????????????????????? */

const UNSAFE = /\b(nude|naked|nudity|topless|lingerie|underwear|bikini|swimsuit|swimwear|sensual|erotic|sexy|seductive|glamour|boudoir|breast|cleavage|buttocks|thong|model|models|fashion|posing|pose|portrait|selfie|woman|women|girl|girls|lady|ladies|female|man|men|male|boy|boys|people|person|couple|child|children|kid|tattoo|body|skin)\b/i;

// Photographs are delivered at this width: enough for a retina article hero, and roughly
// a third lighter than the 1600px render. Pexels compresses server-side, so no local tooling
// is needed (sharp is not available on every platform).
const SERVED_WIDTH = 1280;

const NATURE = /\b(island|islands|islet|sea|ocean|beach|beaches|coast|coastal|coastline|shore|shoreline|lagoon|reef|bay|cove|cliff|cliffs|water|aerial|drone|sunset|sunrise|sky|cloud|clouds|horizon|mountain|mountains|forest|jungle|palm|palms|tree|trees|sand|sandy|wave|waves|rock|rocks|rocky|landscape|nature|scenery|scenic|atoll|archipelago|peninsula|jetty|pier|harbour|harbor|seaplane|boat|yacht|turquoise|mist|fog|volcanic|glacier|fjord|estuary|river|lake|mangrove|dune|valley|hill|hillside|pine|snow|ice|waterfall|creek|strait|channel|terrace|olive|vineyard|countryside|field|meadow|bridge|lighthouse)\b/i;

/** Scale the original photo dimensions down to what we actually serve. */
function servedDimensions(photo) {
  const originalWidth = Number(photo.width) || SERVED_WIDTH;
  const originalHeight = Number(photo.height) || Math.round(SERVED_WIDTH * 0.667);
  const scale = originalWidth > SERVED_WIDTH ? SERVED_WIDTH / originalWidth : 1;
  return {
    width: Math.round(originalWidth * scale),
    height: Math.round(originalHeight * scale),
  };
}

function imageScore(photo) {
  const alt = `${photo.alt ?? ''}`.trim();
  if (alt.length < 6) return -1; // no description: cannot judge safety
  if (UNSAFE.test(alt)) return -1;
  let score = 0;
  if (NATURE.test(alt)) score += 3;
  if (/\b(aerial|drone|top view|from above|bird'?s eye)\b/i.test(alt)) score += 2;
  if (/\b(island|lagoon|atoll|cay|islet)\b/i.test(alt)) score += 2;
  if (/\b(interior|room|bedroom|kitchen|building|house|villa|resort|hotel|restaurant|crowd|street|city|sign|text)\b/i.test(alt)) score -= 4;
  if (photo.width < 1200) score -= 2;
  return score;
}

async function searchPexels(query, { perPage = 30 } = {}) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) return [];
  const url = new URL(PEXELS_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', String(perPage));
  url.searchParams.set('orientation', 'landscape');
  url.searchParams.set('size', 'large');

  const response = await fetch(url, { headers: { authorization: key } });
  if (!response.ok) {
    warn(`Pexels search failed for "${query}" (${response.status})`);
    return [];
  }
  const payload = await response.json();
  return (payload.photos ?? [])
    .map((photo) => ({ photo, score: imageScore(photo) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.photo);
}

async function downloadImage(photo, targetPath) {
  const base = (photo.src?.large2x || photo.src?.large || photo.src?.original || '').split('?')[0];
  if (!base) throw new Error('photo has no usable source');
  const url = `${base}?auto=compress&cs=tinysrgb&w=${SERVED_WIDTH}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed (${response.status})`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);
  return { bytes: buffer.length, url };
}

async function collectImages(article, slug, type) {
  const specs = Array.isArray(article.images) ? article.images : [];
  const wanted = type === 'long' ? 4 : 2;
  const results = [];

  for (let index = 0; index < wanted; index += 1) {
    const spec = specs[index] ?? {};
    const queries = [
      spec.query,
      `${spec.query ?? ''} island`,
      'tropical island aerial lagoon',
      'rocky coastline ocean cliffs',
      'remote island beach aerial',
    ].filter(Boolean);

    let chosen = null;
    let chosenIndex = -1;
    for (const query of queries) {
      if (chosen) break;
      const candidates = await searchPexels(query);
      for (const candidate of candidates) {
        if (results.some((entry) => entry.pexelsId === candidate.id)) continue;
        chosen = candidate;
        chosenIndex = index;
        break;
      }
    }

    if (!chosen) {
      warn(`no safe photo found for image ${index + 1} ("${spec.query ?? 'n/a'}") - marker will be dropped.`);
      continue;
    }

    const fileName = `img-${index + 1}.jpg`;
    const relative = `/images/blog/${slug}/${fileName}`;
    const target = path.join(IMAGES_ROOT, slug, fileName);
    try {
      const { bytes } = await downloadImage(chosen, target);
      log(`image ${index + 1}: "${spec.query ?? 'fallback'}" ? ${relative} (${Math.round(bytes / 1024)} KB)`);
    } catch (error) {
      warn(`download failed for image ${index + 1}: ${error.message}`);
      continue;
    }

    results.push({
      index: chosenIndex + 1,
      pexelsId: chosen.id,
      src: relative,
      alt: spec.alt || chosen.alt || 'Private island seascape',
      caption: spec.caption || '',
      credit: chosen.photographer || 'Pexels contributor',
      creditUrl: chosen.url || 'https://www.pexels.com',
      ...servedDimensions(chosen),
    });
  }

  return results;
}

function insertFigures(body, images) {
  let output = body;
  for (const image of images) {
    const figure = [
      '',
      '<figure class="article-figure">',
      `  <img src="${image.src}" alt=${JSON.stringify(image.alt)} width="${image.width}" height="${image.height}" loading="lazy" decoding="async" />`,
      `  <figcaption>${image.caption ? `${image.caption} ` : ''}<span class="article-credit">Photo: ${image.credit} / Pexels</span></figcaption>`,
      '</figure>',
      '',
    ].join('\n');
    output = output.replace(new RegExp(`\\[\\[IMAGE:${image.index}\\]\\]`, 'g'), figure);
    output = output.replace(new RegExp(`^\\s*\\[\\[IMAGE:${image.index}\\]\\]\\s*$`, 'gm'), figure);
  }
  // Drop any marker whose image could not be sourced.
  output = output.replace(/^\s*\[\[IMAGE:\d+\]\]\s*$/gm, '');
  return output.replace(/\n{3,}/g, '\n\n').trim();
}

/* ?? writing the markdown file ?????????????????????????????????????????????? */

function frontmatter(fields) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      if (typeof value[0] === 'object') {
        lines.push(`${key}:`);
        for (const item of value) {
          const entries = Object.entries(item).filter(([, v]) => v !== undefined && v !== null && v !== '');
          entries.forEach(([k, v], index) => {
            lines.push(`  ${index === 0 ? '- ' : '  '}${k}: ${yamlValue(v)}`);
          });
        }
      } else {
        lines.push(`${key}: [${value.map((item) => yamlValue(item)).join(', ')}]`);
      }
      continue;
    }
    lines.push(`${key}: ${yamlValue(value)}`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

function sanitiseFigures(body) {
  return String(body)
    .split('\n')
    .map((line) => {
      let out = line;
      if (!/^\s*[|>]/.test(line)) {
        out = out
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) => !/\$\s?\d[\d,]{2,}/.test(sentence))
          .filter((sentence) => !/\b(?:study|survey|research|report)s?\s+(?:show|shows|found|suggest|indicate)/i.test(sentence))
          .join(' ');
      }
      out = out.replace(/(\d{1,3}(?:\.\d+)?)\s?%/g, (_full, number) =>
        Number(number) >= 20 ? 'a substantial share' : 'a small share',
      );
      return out;
    })
    .join('\n')
    // Table cells are not sentence-split above, so sweep any remaining currency figure here.
    .replace(/\$\s?\d[\d,]{2,}/g, 'varies');
}

function fixMarkers(body, expected) {
  let out = String(body);
  const found = [...out.matchAll(/\[\[IMAGE:(\d+)\]\]/g)].map((match) => Number(match[1]));
  if (found.length > expected) {
    const extras = found.slice(expected);
    for (const index of extras) {
      out = out.replace(new RegExp(`^\\s*\\[\\[IMAGE:${index}\\]\\]\\s*$\\n?`, 'gm'), '');
    }
  }
  const present = [...out.matchAll(/\[\[IMAGE:(\d+)\]\]/g)].map((match) => Number(match[1]));
  if (present.length < expected) {
    const anchors = out.split(/\n(?=##\s)/);
    const insertAt = Math.max(1, anchors.length - 2);
    const missing = [];
    for (let index = present.length + 1; index <= expected; index += 1) missing.push(`[[IMAGE:${index}]]`);
    anchors.splice(insertAt, 0, missing.join('\n\n'));
    out = anchors.join('\n');
  }
  return out;
}
function normaliseText(text) {
  return String(text)
    .replace(/\\r\\n|\\n/g, '\n')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+$/gm, '');
}

function trimTrailingDisclaimer(body) {
  let out = String(body).trim();
  for (let guard = 0; guard < 5; guard += 1) {
    const match = out.match(/\n*-{3,}[ \t]*\n+[ \t]*[_*][^_*\n]{20,}[_*][ \t]*$/);
    if (!match) break;
    out = out.slice(0, match.index).trim();
  }
  return out;
}

function ensureDisclaimer(body) {
  const trimmed = trimTrailingDisclaimer(body);
  return `${trimmed}

---

*This article is general information, not legal, tax or financial advice. Island ownership, taxation and planning rules differ by jurisdiction, so verify every point with a qualified local lawyer, notary, surveyor or tax adviser before you commit.*`;
}

async function writeArticle({ topic, article, type, date, images }) {
  const slug = topic.slug;
  const body = ensureDisclaimer(normaliseText(insertFigures(String(article.body).trim(), images)));
  const hero = images[0];

  const fields = {
    title: article.title,
    description: article.description,
    pubDate: date,
    category: article.category || topic.category || 'Buying Guide',
    keywords: (article.keywords ?? [topic.primary]).slice(0, 8),
    readingTime: Number(article.readingTime) || Math.max(4, Math.round(body.split(/\s+/).length / 220)),
    featured: false,
    draft: false,
    articleType: type,
    answer: article.excerptAnswer || undefined,
    heroImage: hero?.src,
    heroAlt: hero?.alt,
    images: images.map((image) => ({
      src: image.src,
      alt: image.alt,
      caption: image.caption || undefined,
      credit: image.credit,
      creditUrl: image.creditUrl,
      width: image.width,
      height: image.height,
    })),
    internalLinks: (article.internalLinks ?? []).filter((link) => ALLOWED_INTERNAL_LINKS.includes(link)),
    generatedBy: 'island-ly-content-bot',
    generatedAt: new Date().toISOString(),
  };

  const file = path.join(BLOG_DIR, `${slug}.md`);
  await mkdir(BLOG_DIR, { recursive: true });
  await writeFile(file, `${frontmatter(fields)}${body}\n`, 'utf8');
  return file;
}

/* ?? planning ??????????????????????????????????????????????????????????????? */

function planBootstrap(unused) {
  const longs = unused.filter((topic) => topic.type === 'long').slice(0, 3);
  const shorts = unused.filter((topic) => topic.type === 'short').slice(0, 3);
  const plan = [];
  const offsets = [-1, 0, 1];
  longs.forEach((topic, index) => plan.push({ topic, type: 'long', date: todayISO(offsets[index]) }));
  shorts.forEach((topic, index) => plan.push({ topic, type: 'short', date: todayISO(offsets[index]) }));
  return plan.sort((a, b) => a.date.localeCompare(b.date));
}

function planDaily(unused, args, state) {
  const count = Number(args.count ?? 1);
  // --offset=N dates the batch from N days ahead (consecutive days), which builds a buffer of
  // articles that publish themselves over the coming days.
  const offset = Number.isFinite(Number(args.offset)) ? Math.max(0, Number(args.offset)) : 0;
  const forced = args.type && args.type !== 'auto' ? args.type : null;
  const plan = [];
  let lastType = state.lastType;

  for (let i = 0; i < count; i += 1) {
    const nextType = forced ?? (lastType === 'short' ? 'long' : 'short');
    let pool = unused.filter((topic) => topic.type === nextType && !plan.some((entry) => entry.topic.slug === topic.slug));
    if (pool.length === 0) pool = unused.filter((topic) => !plan.some((entry) => entry.topic.slug === topic.slug));
    if (pool.length === 0) break;
    plan.push({ topic: pool[0], type: pool[0].type, date: todayISO(offset + i) });
    lastType = pool[0].type;
  }
  return plan;
}

/* ?? main ??????????????????????????????????????????????????????????????????? */

async function listModels() {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not set.');
  const response = await fetch(GROQ_MODELS_URL, { headers: { authorization: `Bearer ${key}` } });
  if (!response.ok) throw new Error(`model list failed (${response.status})`);
  const payload = await response.json();
  for (const model of payload.data ?? []) {
    console.log(`${model.id}${model.context_window ? `  (context ${model.context_window})` : ''}`);
  }
}

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv);

  if (args['list-models']) {
    await listModels();
    return;
  }

  if (!existsSync(INSTRUCTIONS_FILE)) throw new Error('content/instructions.md is missing.');
  const systemPrompt = await readFile(INSTRUCTIONS_FILE, 'utf8');

  const topics = await loadTopics();
  const state = await loadState();
  const unused = unusedTopics(topics, state);

  const mode = args.mode && args.mode !== 'auto'
    ? args.mode
    : state.published.length === 0
      ? 'bootstrap'
      : 'daily';

  const plan = mode === 'bootstrap'
    ? planBootstrap(unused)
    : planDaily(unused, args, state);

  if (plan.length === 0) {
    log('keyword queue is empty for this mode - nothing to do. Add topics to content/keywords-*.json.');
    return;
  }

  log(`topics available: ${topics.length} | already published: ${state.published.length} | mode: ${mode}`);
  for (const entry of plan) {
    log(`plan: ${entry.date}  ${entry.type.padEnd(5)}  ${entry.topic.slug}`);
  }
  if (args['dry-run']) {
    log('dry run - stopping before any API call.');
    return;
  }
  const results = [];

  for (const entry of plan) {
    const { topic, type, date } = entry;
    const imageCount = type === 'long' ? 4 : 2;
    const model = resolveModel(type);
    if (results.length > 0) await sleep(6000);
    log(`writing ${type}: ${topic.primary} (${model})`);

    let article;
    try {
      const raw = await groqFetch({
        model,
        temperature: 0.75,
        max_tokens: type === 'long' ? 8000 : 4000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: buildUserPrompt(topic, type, date, imageCount) },
        ],
      });
      article = parseArticleJson(raw);
    } catch (error) {
      warn(`generation failed for ${topic.slug}: ${error.message}`);
      continue;
    }

    article.body = fixMarkers(ensureDisclaimer(normaliseText(sanitiseFigures(article.body ?? ''))), imageCount);
    let audit = auditArticle(article, type, imageCount);
    log(`draft: ${audit.words} words, ${audit.markerCount} image markers, ${audit.problems.length} issue(s)`);

    const draftTokens = Math.ceil(JSON.stringify(article).length / 4);
    const repairBudget = Number(process.env.GROQ_TPM_LIMIT || 8000) - draftTokens - 300;
    if (audit.problems.length > 0 && repairBudget < 2500) {
      warn(`skipping the repair pass: only about ${repairBudget} tokens of headroom on this account.`);
    } else if (audit.problems.length > 0) {
      try {
        const repaired = await repairArticle(article, audit.problems, topic, type, imageCount);
        const repairedAudit = auditArticle(repaired, type, imageCount);
        if (repairedAudit.problems.length <= audit.problems.length) {
          article = repaired;
          audit = repairedAudit;
          log(`after repair: ${audit.words} words, ${audit.problems.length} issue(s)`);
        } else {
          warn('repair made things worse - keeping the first draft.');
        }
      } catch (error) {
        warn(`repair pass failed: ${error.message}`);
      }
    }
    if (audit.problems.length > 0) {
      warn(`publishing with outstanding notes: ${audit.problems.join(' | ')}`);
    }

    const minWords = type === 'long' ? 1650 : 800;
    if (audit.words < minWords) {
      try {
        const extra = await expandSections(topic, type, minWords - audit.words + 250);
        if (extra) {
          const candidate = { ...article, body: insertSections(article.body, extra) };
          const candidateAudit = auditArticle(candidate, type, imageCount);
          if (candidateAudit.words > audit.words) {
            article = candidate;
            audit = candidateAudit;
            log(`after expansion: ${audit.words} words, ${audit.problems.length} issue(s)`);
          }
        }
      } catch (error) {
        warn(`expansion pass failed: ${error.message}`);
      }
    }

    const images = process.env.PEXELS_API_KEY ? await collectImages(article, topic.slug, type) : [];
    if (!process.env.PEXELS_API_KEY) warn('PEXELS_API_KEY is not set - publishing without photography.');

    const file = await writeArticle({ topic, article, type, date, images });
    const relative = path.relative(ROOT, file).replace(/\\/g, '/');
    log(`saved ${relative} (${images.length} image(s), scheduled ${date})`);

    state.published.push({
      slug: topic.slug,
      type,
      date,
      title: article.title,
      words: audit.words,
      images: images.length,
      category: article.category || topic.category,
      generatedAt: new Date().toISOString(),
    });
    state.lastType = type;
    await saveState(state);

    results.push({ slug: topic.slug, type, date, images: images.length, words: audit.words });
  }

  log(`done - ${results.length} article(s) written.`);
  if (results.length > 0) console.log(JSON.stringify({ generated: results }, null, 2));
}

main().catch((error) => {
  console.error('[content-bot] fatal:', error.message);
  process.exitCode = 1;
});
