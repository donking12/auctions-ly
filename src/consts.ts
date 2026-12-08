/**
 * AUCTIONS.LY — central site configuration.
 * Edit this file to change contact details, navigation and default SEO values.
 */

export const SITE = {
  name: 'AUCTIONS.LY',
  legalName: 'AUCTIONS.LY', // replace with the registered company name once available
  tagline: 'Vintage & antique industrial brokerage',
  url: 'https://auctions.ly',
  locale: 'en',
  defaultDescription:
    'AUCTIONS.LY is a worldwide intermediary for the sale and brokerage of vintage and antique industrial goods — bulk lots, tooling, machines and collectibles — represented discreetly and matched to qualified buyers.',
  // Contact — replace with the real mailbox once available (e.g. auctions@inbox.com.ly,
  // or publish auctions@auctions.ly and forward with Cloudflare Email Routing).
  email: 'auctions@inbox.com.ly',
  whatsapp: '218913200855', // business line — confirm before going live
  whatsappDisplay: '+218 91 320 0855',

  telegramBotUsername: 'AuctionsLyBot',
  telegramBotName: 'Auctions Guide',
  phoneDisplay: '',
  addressLocality: 'Tripoli',
  addressCountry: 'LY',
  founded: '2026',
} as const;

export const NAV = [
  { label: 'Lots for sale', href: '/lots/' },
  { label: 'Consign your lot', href: '/consign-a-lot/' },
  { label: 'Request a lot', href: '/request-a-lot/' },
  { label: 'How it works', href: '/how-it-works/' },
  { label: 'Journal', href: '/blog/' },
] as const;

export const LEGAL_NAV = [
  { label: 'About', href: '/about/' },
  { label: 'Contact', href: '/contact/' },
  { label: 'Privacy policy', href: '/privacy/' },
  { label: 'Terms of use', href: '/terms/' },
  { label: 'Disclaimer', href: '/disclaimer/' },
  { label: 'Image credits', href: '/credits/' },
] as const;

/**
 * Business policy: AUCTIONS.LY never publishes a price.
 *
 * Lot transactions are private and negotiated after a buyer is qualified. Publishing a figure
 * attracts spectators rather than buyers, anchors the negotiation before due diligence and
 * misrepresents owners who never authorised a number. Prices are collected privately on
 * submission and discussed only with qualified parties.
 */
export const SHOW_PRICES = false;

export const SHOW_TELEGRAM_BOT = true;

export const PRICE_ON_REQUEST = 'Price on request';

export const PRICE_POLICY_NOTE =
  'Prices are not published. Figures are discussed directly with qualified buyers once provenance, condition and title have been established.';

/** The lots page filters on facts that are public, never on price. */
export const DEVELOPMENT_OPTIONS = [
  { label: 'Any condition', value: 'any' },
  { label: 'Complete / intact', value: 'developed' },
  { label: 'Partially complete', value: 'partially developed' },
  { label: 'Loose / incomplete', value: 'undeveloped' },
] as const;

/** True while the repository only contains illustrative sample listings. */
export const DEMO_MODE = false;

export const DEMO_NOTICE =
  'Sample listings are shown for demonstration only and are not real offers. Real listings submitted by owners appear here once verified.';
