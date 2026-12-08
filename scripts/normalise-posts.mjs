#!/usr/bin/env node
/**
 * ISLAND.LY — repair tool for published articles.
 *
 * Fixes the two defects that earlier versions of the content bot could leave behind:
 *   1. literal "\n" escape sequences instead of real line breaks (the body arrives collapsed)
 *   2. more than one trailing disclaimer, or none at all
 *
 * Safe to run repeatedly: it only rewrites files that actually change.
 *
 * Usage:  npm run content:repair
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog');

const DISCLAIMER =
  '*This article is general information, not legal, tax or financial advice. Island ownership, taxation and planning rules differ by jurisdiction, so verify every point with a qualified local lawyer, notary, surveyor or tax adviser before you commit.*';

function splitFrontmatter(text) {
  if (!text.startsWith('---')) return { frontmatter: '', body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { frontmatter: '', body: text };
  const close = text.indexOf('\n', end + 1);
  return { frontmatter: text.slice(0, close + 1), body: text.slice(close + 1) };
}

function trimTrailingDisclaimers(body) {
  let out = body.trim();
  for (let guard = 0; guard < 6; guard += 1) {
    const match = out.match(/\n*-{3,}[ \t]*\n+[ \t]*[_*][^_*\n]{20,}[_*][ \t]*$/);
    if (!match) break;
    out = out.slice(0, match.index).trim();
  }
  return out;
}

async function main() {
  const files = (await readdir(BLOG_DIR)).filter((file) => file.endsWith('.md'));
  let repaired = 0;

  for (const file of files) {
    const full = path.join(BLOG_DIR, file);
    const original = await readFile(full, 'utf8');
    const { frontmatter, body } = splitFrontmatter(original);

    const notes = [];
    let fixed = body;
    if (/\\n/.test(fixed)) {
      fixed = fixed.replace(/\\r\\n|\\n/g, '\n');
      notes.push('unescaped literal line breaks');
    }

    fixed = trimTrailingDisclaimers(fixed);
    const hasDisclaimer = /[-]{3,}\s*\n+\s*[_*][^_*\n]{20,}[_*]\s*$/.test(fixed);
    if (!hasDisclaimer) {
      fixed = `${fixed}\n\n---\n\n${DISCLAIMER}`;
      notes.push('restored the closing disclaimer');
    }

    fixed = `${fixed.replace(/\n{3,}/g, '\n\n').trim()}\n`;
    const next = `${frontmatter}${fixed}`;

    if (next !== original) {
      await writeFile(full, next, 'utf8');
      repaired += 1;
      console.log(`repaired ${file}: ${notes.join(', ') || 'normalised formatting'}`);
    }
  }

  console.log(`done — ${repaired} of ${files.length} file(s) changed.`);
}

main().catch((error) => {
  console.error('[repair] fatal:', error.message);
  process.exitCode = 1;
});
