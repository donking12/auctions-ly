import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// AUCTIONS.LY — static output (works on Cloudflare Pages or GitHub Pages).
// No adapter is required: every page is pre-rendered to real HTML for SEO.
export default defineConfig({
  site: 'https://auctions.ly',
  trailingSlash: 'ignore',
  build: {
    // Clean, crawlable URLs: /lots/faber-castell-thermochrom-2815/
    format: 'directory',
  },
  integrations: [
    sitemap({
      // The internal inbox and the feed itself do not belong in the sitemap.
      filter: (page) =>
        !page.includes('/admin') &&
        !page.includes('/feedback') &&
        !page.endsWith('/rss.xml'),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
