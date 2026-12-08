#!/usr/bin/env node
/**
 * AUCTIONS.LY — live site check.
 *
 * Run this after a deployment to confirm the published site is actually intact: pages,
 * stylesheet, images, feeds and the subpath handling. It is the online counterpart of
 * `npm run check:site`, which only inspects the local build.
 *
 * Usage:
 *   node scripts/check-live.mjs                              # github.io project URL
 *   node scripts/check-live.mjs https://auctions.ly            # custom domain
 */

const base = (process.argv[2] || 'https://gamingmonster2.github.io/lot').replace(/\/+$/, '');
const problems = [];
const notes = [];

/** Build an absolute URL from a link found in the HTML, honouring a project subpath. */
function resolve(path) {
  if (/^https?:\/\//.test(path)) return path;
  const url = new URL(base);
  const basePath = url.pathname.replace(/\/+$/, '');
  if (basePath && path.startsWith(`${basePath}/`)) return `${url.origin}${path}`;
  return `${base}${path}`;
}

async function head(url, readBody = true) {
  try {
    const response = await fetch(url, { redirect: 'follow' });
    const body = readBody ? await response.text() : '';
    return { status: response.status, type: response.headers.get('content-type') || '', body };
  } catch (error) {
    return { status: 0, type: '', body: '', error: String(error.message || error) };
  }
}

async function checkPage(path, label, expectText) {
  const url = `${base}${path}`;
  const result = await head(url);
  if (result.status !== 200) {
    problems.push(`${label} (${url}) returned ${result.status || result.error}`);
    return null;
  }
  if (result.type && !result.type.includes('text/html')) {
    problems.push(`${label} (${url}) served as ${result.type} instead of HTML`);
  }
  if (expectText && !result.body.includes(expectText)) {
    problems.push(`${label} (${url}) is missing expected content: "${expectText}"`);
  }
  notes.push(`${label}: 200`);
  return result.body;
}

async function main() {
  console.log(`[live] checking ${base}`);

  // 1) the important pages
  const home = await checkPage('/', 'home', 'AUCTIONS.LY');
  await checkPage('/lots/', 'lots index', 'Private lots for sale');
  await checkPage('/blog/', 'journal index');
  await checkPage('/sell-your-lot/', 'sell your lot');
  await checkPage('/contact/', 'contact');
  await checkPage('/privacy/', 'privacy');
  // 404 handling: the server must answer with the custom not-found page, so 404 is correct.
  const notFound = await head(`${base}/nonexistent-page-xyz/`);
  if (notFound.status !== 404 && notFound.status !== 200) {
    problems.push(`404 handling (${base}/nonexistent-page-xyz/) returned ${notFound.status || notFound.error}`);
  } else if (!notFound.body.includes('404')) {
    problems.push('the not-found response does not look like the custom 404 page');
  } else {
    notes.push(`404 handling: ${notFound.status} (custom page served)`);
  }

  // 2) feeds and crawler files
  for (const [path, label] of [
    ['/robots.txt', 'robots.txt'],
    ['/sitemap-index.xml', 'sitemap index'],
    ['/sitemap-0.xml', 'sitemap'],
    ['/rss.xml', 'RSS feed'],
    ['/favicon.svg', 'favicon'],
  ]) {
    const result = await head(`${base}${path}`);
    if (result.status !== 200) problems.push(`${label} (${path}) returned ${result.status || result.error}`);
    else notes.push(`${label}: 200`);
  }

  // 3) the stylesheet and first image must load — this is what breaks on a wrong subpath
  if (home) {
    const css = /href="([^"]*_astro[^"]*\.css)"/.exec(home);
    if (!css) {
      problems.push('the homepage has no stylesheet link at all');
    } else {
      const cssUrl = resolve(css[1]);
      const result = await head(cssUrl);
      if (result.status !== 200) problems.push(`stylesheet did not load: ${cssUrl} (${result.status})`);
      else if (result.type && !result.type.includes('css')) problems.push(`stylesheet served as ${result.type}`);
      else notes.push(`stylesheet: 200 (${css[1]})`);
    }

    const img = /src="([^"]*images\/[^"]*\.jpg)"/.exec(home);
    if (img) {
      const imgUrl = resolve(img[1]);
      const result = await head(imgUrl, false);
      if (result.status !== 200) problems.push(`image did not load: ${imgUrl} (${result.status})`);
      else notes.push(`image: 200`);
    }

    const canonical = /rel="canonical" href="([^"]+)"/.exec(home);
    if (!canonical) problems.push('the homepage has no canonical URL');
    else notes.push(`canonical: ${canonical[1]}`);

    // 4) article count from the RSS feed
    const rss = await head(`${base}/rss.xml`);
    if (rss.status === 200) {
      const items = (rss.body.match(/<item>/g) || []).length;
      notes.push(`${items} article(s) in the live feed`);
      if (items === 0) problems.push('the live RSS feed has no items');
    }
  }

  console.log('');
  for (const note of notes) console.log(`  ok   ${note}`);
  if (problems.length > 0) {
    console.error(`\n[live] FAILED with ${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log('\n[live] the published site looks intact.');
}

main().catch((error) => {
  console.error('[live] fatal:', error.message);
  process.exit(1);
});
