import type { APIRoute } from 'astro';
import { getLivePosts } from '../lib/posts';
import { SITE } from '../consts';

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * RSS 2.0 feed of the Journal. Generated at build time, so it always contains only
 * articles whose publication date has arrived.
 */
export const GET: APIRoute = async () => {
  const posts = await getLivePosts();
  const updated = posts[0]?.data.pubDate ?? new Date();

  const items = posts
    .map((post) => {
      const url = new URL(`/blog/${post.id}/`, SITE.url).href;
      const image = post.data.heroImage ? new URL(post.data.heroImage, SITE.url).href : '';
      return `    <item>
      <title>${escapeXml(post.data.title)}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <description>${escapeXml(post.data.description)}</description>
      <category>${escapeXml(post.data.category)}</category>
      <pubDate>${post.data.pubDate.toUTCString()}</pubDate>
${image ? `      <enclosure url="${image}" type="image/jpeg" />\n` : ''}    </item>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE.name)} — The Journal</title>
    <link>${SITE.url}/blog/</link>
    <description>${escapeXml(SITE.defaultDescription)}</description>
    <language>en</language>
    <lastBuildDate>${updated.toUTCString()}</lastBuildDate>
    <atom:link href="${SITE.url}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: { 'content-type': 'application/xml; charset=utf-8' },
  });
};
