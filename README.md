# AUCTIONS.LY

A static brokerage platform for **vintage and antique industrial goods** — bulk lots, tooling,
instruments and collectibles — built with Astro and deployed as plain HTML.

> *Lots are not listed. They are placed.*

## Stack

| Concern | Choice |
| --- | --- |
| Site generator | [Astro](https://astro.build/) — static output, no runtime framework |
| Styling | Tailwind CSS v4 (`src/styles/global.css` design tokens) |
| Content | Astro content collections: `src/content/lots/` and `src/content/blog/` |
| Forms | Cloudflare Pages Functions in `functions/api/` (contact, offers, requests, feedback) |
| Hosting | Cloudflare Pages (build `npm run build`, output `dist`) |
| Node | **22** (Astro 7 requires ≥ 22.12) |

## Commands

```bash
npm install
npm run dev        # local dev server on :4321
npm run build      # static build into dist/
npm run preview    # preview the build on :4322
npm run check      # astro check (types)
```

## Structure

```
src/
├─ consts.ts                 site identity, navigation, price policy
├─ content.config.ts         schemas for `lots` and `blog`
├─ content/lots/             one markdown file per lot (LOT-001 live)
├─ content/blog/             the journal / organic-traffic engine
├─ components/               Header, Footer, LotCard, LeadForm, …
├─ layouts/BaseLayout.astro
└─ pages/
   ├─ index.astro
   ├─ lots/index.astro       listing index + filters
   ├─ lots/[slug].astro      lot detail page
   ├─ blog/[slug].astro      article page
   ├─ consign-a-lot.astro    owner submission
   ├─ request-a-lot.astro    buyer brief
   └─ about / contact / how-it-works / legal pages
functions/api/               Cloudflare Pages Functions
public/                      static assets, robots.txt, images
```

## Content model

**Lot** (`src/content/lots/<slug>.md`): `title`, `description`, `listingType` (`sale` | `auction` | `both`),
`status`, `refCode`, `country`, `region`, `location`, `quantityLabel`, `condition`, `features`,
`heroImage`, `images`, `featured`, `sample`, `order`.

**Article** (`src/content/blog/<slug>.md`): `title`, `description`, `pubDate`, `category`,
`keywords`, `readingTime`, `articleType` (`short` | `long`), optional `heroImage`, `internalLinks`.

## Price policy

Prices are never published. `SHOW_PRICES = false` in `src/consts.ts` keeps every page on
"Price on request"; figures are discussed privately with qualified buyers.

## Deploy (Cloudflare Pages)

| Setting | Value |
| --- | --- |
| Framework preset | Astro |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION=22` |

The `/api/*` routes are served by Cloudflare Pages Functions; add the secrets listed in
`.env.example` (`RESEND_API_KEY`, `CONTACT_TO`, `TELEGRAM_BOT_TOKEN`, …) in the Pages dashboard.
On a purely static host without Functions, set `PUBLIC_FORM_ENDPOINT` instead.

## Current state (v0.1)

- LOT-001 — Faber-Castell Thermochrom 2815 bulk lot (1950s, Germany).
- Three journal articles (≈600 / 700 / 2000 words) dated across the previous month.
- Listing index, detail page, consignment and buyer-brief forms, legal pages.
- Remaining cleanup: Functions copy still carries a few legacy brokerage phrases; forms'
  field names (`islandName` etc.) are kept for compatibility and will be renamed with the API.
