/**
 * Bilingual layer: English is the default locale and Arabic is served under /ar/.
 * Shared navigation and UI strings live here so the header, footer and forms stay consistent.
 */
export type Lang = 'en' | 'ar';

export const LANGS: Lang[] = ['en', 'ar'];

/**
 * The Arabic page set is still being written. Keep the switch hidden (and skip the
 * hreflang alternates) until every page has an Arabic counterpart, then flip to true.
 */
export const SHOW_LANGUAGE_SWITCHER = false;

export const NAV: Record<Lang, { label: string; href: string }[]> = {
  en: [
    { label: 'Lots for sale', href: '/lots/' },
    { label: 'Consign your lot', href: '/consign-a-lot/' },
    { label: 'Request a lot', href: '/request-a-lot/' },
    { label: 'How it works', href: '/how-it-works/' },
    { label: 'Journal', href: '/blog/' },
  ],
  ar: [
    { label: 'قطع للبيع', href: '/ar/lots/' },
    { label: 'اعرض قطعتك', href: '/ar/consign-a-lot/' },
    { label: 'اطلب قطعة', href: '/ar/request-a-lot/' },
    { label: 'كيف نعمل', href: '/ar/how-it-works/' },
    { label: 'المجلة', href: '/ar/blog/' },
  ],
};

export const LEGAL_NAV: Record<Lang, { label: string; href: string }[]> = {
  en: [
    { label: 'About', href: '/about/' },
    { label: 'Contact', href: '/contact/' },
    { label: 'Privacy policy', href: '/privacy/' },
    { label: 'Terms of use', href: '/terms/' },
    { label: 'Disclaimer', href: '/disclaimer/' },
    { label: 'Image credits', href: '/credits/' },
  ],
  ar: [
    { label: 'من نحن', href: '/ar/about/' },
    { label: 'اتصل بنا', href: '/ar/contact/' },
    { label: 'سياسة الخصوصية', href: '/ar/privacy/' },
    { label: 'شروط الاستخدام', href: '/ar/terms/' },
    { label: 'إخلاء المسؤولية', href: '/ar/disclaimer/' },
    { label: 'حقوق الصور', href: '/ar/credits/' },
  ],
};

export const UI = {
  en: {
    skip: 'Skip to content',
    menu: 'Toggle navigation',
    mainNav: 'Main',
    mobileNav: 'Mobile',
    language: 'العربية',
    languageAria: 'التبديل إلى العربية',
    home: 'Home',
    contact: 'Contact',
    consignCta: 'List a lot',
    sendBrief: 'Send your brief',
    priceOnRequest: 'Price on request',
    footerBlurb:
      'A vintage and industrial lot brokerage working with owners and buyers worldwide. We prepare each lot properly, approach the right buyers directly, and keep owners informed at every step.',
    footerPlatform: 'The platform',
    footerCompany: 'Company',
    footerFeedback: 'Send feedback',
    footerRights: 'All rights reserved.',
    footerDisclaimer:
      'AUCTIONS.LY acts as an intermediary. We do not own the lots listed and we do not provide legal, tax or investment advice.',
    enquiries: 'Enquiries',
    whatsapp: 'WhatsApp',
    telegram: 'Telegram',
  },
  ar: {
    skip: 'انتقل إلى المحتوى',
    menu: 'فتح القائمة',
    mainNav: 'الرئيسية',
    mobileNav: 'قائمة الجوال',
    language: 'EN',
    languageAria: 'Switch to English',
    home: 'الرئيسية',
    contact: 'اتصل بنا',
    consignCta: 'اعرض قطعتك',
    sendBrief: 'أرسل طلبك',
    priceOnRequest: 'السعر عند الطلب',
    footerBlurb:
      'وساطة في القطع العتيقة والصناعية، نعمل مع المالكين والمشترين حول العالم. نجهّز كل قطعة بإتقان، ونخاطب المشترين المناسبين مباشرة، ونُبقي المالك على اطلاع في كل خطوة.',
    footerPlatform: 'المنصة',
    footerCompany: 'الشركة',
    footerFeedback: 'أرسل ملاحظة',
    footerRights: 'جميع الحقوق محفوظة.',
    footerDisclaimer:
      'تعمل AUCTIONS.LY كوسيط. لا نملك القطع المعروضة ولا نقدّم استشارات قانونية أو ضريبية أو استثمارية.',
    enquiries: 'للاستفسار',
    whatsapp: 'واتساب',
    telegram: 'تيليجرام',
  },
} as const;

/** Add the locale prefix to an English path. */
export function localize(path: string, lang: Lang): string {
  if (lang === 'en') return path;
  return path === '/' ? '/ar/' : `/ar${path}`;
}

/** The same page in the other language. */
export function counterpart(path: string): { lang: Lang; href: string } {
  if (path === '/ar' || path.startsWith('/ar/')) {
    const stripped = path.replace(/^\/ar/, '') || '/';
    return { lang: 'en', href: stripped };
  }
  return { lang: 'ar', href: path === '/' ? '/ar/' : `/ar${path}` };
}
