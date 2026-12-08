#!/usr/bin/env node
/**
 * AUCTIONS.LY — base-path rewriter.
 *
 * A GitHub Pages project site is served from a subpath: https://<user>.github.io/<repo>/.
 * Every link in this site is written from the root ("/lots/"), which is correct for the
 * custom domain (auctions.ly) but would 404 while the site is still only reachable at the
 * subpath.
 *
 * When BASE_PATH is set to something other than "/", this script prefixes every root-relative
 * href and src in the built HTML with that path. It is a no-op for the custom domain, so the
 * same build works in both places.
 *
 * Usage:  BASE_PATH=/lot npm run build      (wired into both workflows)
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const raw = (process.env.BASE_PATH || '/').trim();
const base = raw === '/' || raw === '' ? '' : `/${raw.replace(/^\/+|\/+$/g, '')}`;

if (!base) {
  console.log('[base] root deployment (custom domain) — nothing to rewrite.');
  process.exit(0);
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

const files = await walk(DIST);
let changed = 0;
let rewrites = 0;

for (const file of files) {
  const original = await readFile(file, 'utf8');
  // Only root-relative URLs: skip "//host", http(s), mailto:, tel:, #anchors and data: URIs.
  const next = original.replace(/(\s(?:href|src)=")\/(?!\/)/g, (_match, prefix) => {
    rewrites += 1;
    return `${prefix}${base}/`;
  });
  if (next !== original) {
    await writeFile(file, next, 'utf8');
    changed += 1;
  }
}

console.log(`[base] ${changed} of ${files.length} page(s) rewritten for the ${base}/ subpath (${rewrites} links).`);
