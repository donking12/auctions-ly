#!/usr/bin/env node
/**
 * ISLAND.LY — image optimiser.
 *
 * Pexels serves very large originals (often 6000px wide, 400–600 KB). At web sizes that is
 * wasted bandwidth on exactly the mobile-first audience this site needs. This script resizes
 * every photograph under public/images to a sensible web width and re-encodes it as a
 * progressive JPEG, only ever writing back when the result is genuinely smaller.
 *
 * Usage:  npm run images:optimise [--dry-run]
 *
 * Safe by design: if sharp is unavailable (it ships with Astro) the script reports and exits 0,
 * so it can never break a build.
 */

import { readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IMAGES = path.join(ROOT, 'public', 'images');

const MAX_WIDTH = 1600;
const QUALITY = 78;
const SIZE_THRESHOLD = 200 * 1024; // skip anything already light
const dryRun = process.argv.includes('--dry-run');

let sharp;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.log('[images] sharp is not available in this environment — nothing to do.');
  process.exit(0);
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (/\.(jpe?g|png)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

async function main() {
  const files = await walk(IMAGES);
  let before = 0;
  let after = 0;
  let changed = 0;

  for (const file of files) {
    const original = await stat(file);
    before += original.size;

    if (original.size < SIZE_THRESHOLD) {
      after += original.size;
      continue;
    }

    try {
      const pipeline = sharp(file).rotate();
      const meta = await pipeline.metadata();
      const resized = meta.width && meta.width > MAX_WIDTH ? pipeline.resize({ width: MAX_WIDTH }) : pipeline;
      const output = await resized
        .jpeg({ quality: QUALITY, progressive: true, mozjpeg: true })
        .toBuffer();

      if (output.length >= original.size) {
        after += original.size;
        continue;
      }

      if (!dryRun) await writeFile(file, output);
      after += output.length;
      changed += 1;
      const relative = path.relative(ROOT, file).replace(/\\/g, '/');
      console.log(
        `[images] ${relative}: ${Math.round(original.size / 1024)} KB → ${Math.round(output.length / 1024)} KB` +
          (meta.width && meta.width > MAX_WIDTH ? ` (${meta.width}px → ${MAX_WIDTH}px)` : ''),
      );
    } catch (error) {
      after += original.size;
      console.warn(`[images] skipped ${path.basename(file)}: ${error.message}`);
    }
  }

  const saved = before - after;
  console.log(
    `[images] ${changed} of ${files.length} file(s) ${dryRun ? 'would be' : ''} rewritten — ` +
      `${(before / 1024 / 1024).toFixed(2)} MB → ${(after / 1024 / 1024).toFixed(2)} MB ` +
      `(saved ${(saved / 1024 / 1024).toFixed(2)} MB)`,
  );
}

main().catch((error) => {
  console.warn('[images] skipped:', error.message);
  process.exit(0);
});
