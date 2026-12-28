// The static pages, generated as whole HTML documents (ADR-0013 B, routes.v1 static_pages and legal_rules):
//   L-01 landing     /  ·  /ja/                          index.html · ja/index.html
//   LG-01 terms      /legal/terms  ·  /ja/legal/terms    legal/terms.html · ja/legal/terms.html
//   LG-02 privacy    /legal/privacy  ·  /ja/legal/privacy
//   X-01 not found   404.html (Pages serves it for every unknown path; en and ja side by side, D-53-9)
// plus sitemap.xml (landing URLs only, story 5-3 AC-3).
//
// vite.config.ts (checky-static-pages) replaces each of those entry files with renderEntry()'s output in `vite`,
// `vite preview`'s build and `vite build` alike, so dev and release show the same text. The tests call the same
// function on the same files (landing/__tests__). Every word comes from one table: app/i18n/{en,ja}.ts (the keys the app
// screens share — land.*, gate.item.region, legal.link.*, notFound.*) and landing/legal-copy.ts (the legal bodies, kept
// out of the app chunks). Nothing here is translated or assembled by hand; a missing key fails the build.
//
// Why generated documents and not hand-written HTML with placeholders: the en and ja pages share one structure, and the
// legal pages have conditional parts (no contact section while OPERATOR_CONTACT is null — kickoff L3; no "Last updated"
// line without a date — design-pre §1.0). One function per page keeps the two languages from drifting apart.
//
// Rules every page follows (story 5-3 AC-1..AC-3, AC-15, AC-18, AC-19, legal_rules ②③):
// - No inline script and no script at all except the landing's demo entry (CSP script-src 'self'); the demo is the only
//   JS, it loads late, and the page reads the same without it (AC-2). Pages' Web Analytics beacon is injected by
//   Cloudflare, not here.
// - <html lang> = the page language, a self canonical, hreflang en + ja + x-default (= the en page). No ko anywhere (D31).
// - No robots meta on the landing and legal pages: the pre-launch noindex is the one X-Robots-Tag line in _headers
//   (D-53-1), which the lead removes at launch. 404.html keeps its own noindex for good.
// - No absolute URL except the production origin (canonical, hreflang, Open Graph) and the GitHub repository (scan-dist
//   S3). Contact links are mailto: and appear only when the lead has set OPERATOR_CONTACT (never an invented address).
// - Images carry width and height (no layout shift) and alt text from the tables; the poster and the U3 shot are drawn
//   only when their files exist (the caller checks public/), so a missing file is a missing image, not a broken one.
import { en, type MessageKey } from '../i18n/en';
import { ja } from '../i18n/ja';
import { legalEn, legalJa, type LegalKey } from './legal-copy';

export type PageLang = 'en' | 'ja';
export type PageKind = 'landing' | 'terms' | 'privacy';

export const ORIGIN = 'https://checkypoker.pages.dev';
export const GITHUB = 'https://github.com/Danto7632/checky-poker';

export interface StaticPage {
  /** Contract path (routes.v1 static_pages) — the canonical address, also used for links. */
  readonly path: string;
  readonly lang: PageLang;
  readonly kind: PageKind;
  /** Vite entry file, relative to frontend/. */
  readonly file: string;
  /** Screen id for data-testid (1-3 convention). */
  readonly screen: 'L-01' | 'LG-01' | 'LG-02';
}

export const STATIC_PAGES: readonly StaticPage[] = [
  { path: '/', lang: 'en', kind: 'landing', file: 'index.html', screen: 'L-01' },
  { path: '/ja/', lang: 'ja', kind: 'landing', file: 'ja/index.html', screen: 'L-01' },
  { path: '/legal/terms', lang: 'en', kind: 'terms', file: 'legal/terms.html', screen: 'LG-01' },
  { path: '/ja/legal/terms', lang: 'ja', kind: 'terms', file: 'ja/legal/terms.html', screen: 'LG-01' },
  { path: '/legal/privacy', lang: 'en', kind: 'privacy', file: 'legal/privacy.html', screen: 'LG-02' },
  { path: '/ja/legal/privacy', lang: 'ja', kind: 'privacy', file: 'ja/legal/privacy.html', screen: 'LG-02' },
];

export const NOT_FOUND_FILE = '404.html';

/** The same page in the other language (contract `pair`). */
export function pairOf(page: StaticPage): StaticPage {
  return STATIC_PAGES.find((p) => p.kind === page.kind && p.lang !== page.lang)!;
}

/** Path of a page kind in a language. */
export function pathOf(kind: PageKind, lang: PageLang): string {
  return STATIC_PAGES.find((p) => p.kind === kind && p.lang === lang)!.path;
}

/** Everything the pages need from outside the copy tables, read once by vite.config.ts (and by the tests). */
export interface PageFacts {
  /** OPERATOR_CONTACT (config/operator.ts, lead). null fields = that line is not drawn. */
  readonly contact: { readonly handle: string | null; readonly email: string | null };
  /** Relay host names for privacy.p2p.relays, in relayOrigins() order (net/relays.ts — the CSP's source too). */
  readonly relayHosts: readonly string[];
  /** VITE_FEATURE_ARENA: the "Watch bots play" section. */
  readonly arena: boolean;
  /** VITE_FEATURE_LANDING_DEMO: the demo script. Off = poster and caption only, no JS on the page. */
  readonly demo: boolean;
  /** Which image files exist in public/ (poster-<lang>.webp, landing/u3-<lang>.webp). */
  readonly images: { readonly poster: Readonly<Record<PageLang, boolean>>; readonly u3: Readonly<Record<PageLang, boolean>> };
  /** ISO date (YYYY-MM-DD) the lead sets when the legal pages are published; null = no "Last updated" line. */
  readonly updated: string | null;
  /** tokens.css --ink-950 (theme-color meta; app.html carries the same value). */
  readonly themeColor: string;
}

// Intrinsic sizes of the images (width/height attributes reserve the box before the file arrives — CLS 0). The files
// are captured at exactly these sizes (frontend/README.md "Landing images"); app/__tests__/head-links.test.ts reads
// the real dimensions from each file.
export const POSTER_SIZE = { width: 1280, height: 800 } as const;
export const U3_SIZE = { width: 960, height: 600 } as const;

// ---- text helpers ------------------------------------------------------------------------------------------------

const APP: Record<PageLang, Record<MessageKey, string>> = { en, ja };
const LEGAL: Record<PageLang, Record<LegalKey, string>> = { en: legalEn, ja: legalJa };

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Escapes text for an HTML text node or a double-quoted attribute. */
export function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ESCAPES[c]!);
}

/**
 * Fills `{name}` placeholders of an escaped template with ready HTML (links, already escaped text). A placeholder left
 * unfilled throws: the build stops instead of shipping "{email}" (story AC-1: no unreplaced placeholder in dist).
 */
function fill(template: string, html: Readonly<Record<string, string>> = {}): string {
  return esc(template).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = html[name];
    if (value === undefined) throw new Error(`static page: no value for {${name}} in "${template}"`);
    return value;
  });
}

function makeT(lang: PageLang) {
  const app = APP[lang];
  const legal = LEGAL[lang];
  return {
    /** App dictionary text, escaped, placeholders filled with ready HTML. */
    t: (key: MessageKey, html?: Readonly<Record<string, string>>) => fill(app[key], html),
    /** Legal table text, escaped, placeholders filled with ready HTML. */
    l: (key: LegalKey, html?: Readonly<Record<string, string>>) => fill(legal[key], html),
    /** Raw (unescaped) values, for attributes that go through esc() once. */
    rawT: (key: MessageKey) => app[key],
    rawL: (key: LegalKey) => legal[key],
  };
}

/** First sentence of an intro (meta description of a legal page — design-pre §1.7 SEO). */
export function firstSentence(text: string): string {
  // A Latin full stop ends a sentence only before a space or the end ("checkypoker.pages.dev" does not); 。 always does.
  const m = /^.*?(?:\.(?=\s|$)|。)/.exec(text);
  return m ? m[0] : text;
}

// ---- shared pieces -------------------------------------------------------------------------------------------------

// Logo A lockup, the same path data as app/brand/Logo.tsx (07-design/brand/logo-a-lockup-dark.svg); strokes come from
// landing.css tokens. landing/__tests__/landing-html.test.ts compares the paths with the component's output.
export const LOGO_SYMBOL_PATHS = ['M36.23 20.19A17 17 0 1 0 36.23 43.81', 'M50 23L46 35M58.5 23L54.5 35'] as const;
export const LOGO_WORDMARK_PATHS = [
  'M24.43 21.93A11 11 0 1 0 24.43 36.07',
  'M35 6V40M35 29A9 9 0 0 1 53 29V40',
  'M63.5 29H85.5A11 11 0 1 0 82.93 36.07',
  'M115.43 21.93A11 11 0 1 0 115.43 36.07',
  'M126 6V40M141 18L127 30M133 24.86L143 40',
  'M149.5 18L161.31 39M170.5 18L156.5 50',
] as const;

function logo(label: string): string {
  const [c, marks] = LOGO_SYMBOL_PATHS;
  const words = LOGO_WORDMARK_PATHS.map((d) => `<path d="${d}"/>`).join('');
  return (
    `<svg class="lp-logo" viewBox="0 0 238 64" width="150" height="40" role="img" aria-label="${esc(label)}">` +
    `<svg x="0" y="0" width="64" height="64" viewBox="0 0 64 64"><path class="lp-logo-ink" d="${c}" stroke-width="9.5"/>` +
    `<path class="lp-logo-mark" d="${marks}" stroke-width="6.5"/></svg>` +
    `<svg x="80" y="8" width="156.4" height="48" viewBox="0 0 176 54"><g class="lp-logo-ink" stroke-width="5.5">${words}</g></svg></svg>`
  );
}

const LANG_LABEL: Record<PageLang, string> = { en: 'EN', ja: '日本語' };

/**
 * "EN · 日本語": links to this page in each language, the current one marked aria-current. No automatic language
 * redirect anywhere (story: language links only). The visible label is the accessible name — no aria-label: a name
 * "English" on a link that shows "EN" fails WCAG 2.5.3 label-in-name (a voice user says "click EN"; lead R4-L12,
 * Thomas 5-3 m-2). `lang` makes a screen reader say "日本語" in Japanese, and hreflang tells it the target's language.
 */
function langLinks(page: StaticPage, testId: string): string {
  const items = (['en', 'ja'] as const).map((lang) => {
    const target = lang === page.lang ? page : pairOf(page);
    const current = lang === page.lang ? ' aria-current="page"' : '';
    return `<li><a href="${target.path}" hreflang="${lang}" lang="${lang}"${current}>${esc(LANG_LABEL[lang])}</a></li>`;
  });
  return `<ul class="lp-langs" data-testid="${testId}">${items.join('<li aria-hidden="true">·</li>')}</ul>`;
}

function siteHeader(page: StaticPage): string {
  const { t, rawT } = makeT(page.lang);
  return (
    `<header class="lp-header"><div class="lp-header-inner">` +
    `<a class="lp-home" href="${pathOf('landing', page.lang)}" data-testid="${page.screen}.home">${logo(rawT('brand.name'))}</a>` +
    `<nav class="lp-nav">${langLinks(page, `${page.screen}.lang`)}` +
    `<a class="lp-github" href="${GITHUB}" data-testid="${page.screen}.github">${t('land.footer.github')}</a></nav>` +
    `</div></header>`
  );
}

/** legal.contact.email with its mailto link, or '' while OPERATOR_CONTACT.email is null (kickoff L3). */
function emailLine(lang: PageLang, facts: PageFacts, testId: string): string {
  const email = facts.contact.email;
  if (email === null) return '';
  const link = `<a href="mailto:${esc(email)}">${esc(email)}</a>`;
  return `<p data-testid="${testId}">${makeT(lang).t('legal.contact.email', { email: link })}</p>`;
}

/** Landing and legal footer (design-pre §1.7 L-01 order): disclosure, region, chat rules, contact, links. */
function siteFooter(page: StaticPage, facts: PageFacts): string {
  const { t } = makeT(page.lang);
  const s = page.screen;
  return (
    `<footer class="lp-footer"><div class="lp-footer-inner">` +
    `<p data-testid="${s}.disclosure">${t('land.footer.disclosure')}</p>` +
    `<p data-testid="${s}.region">${t('gate.item.region')}</p>` +
    `<p data-testid="${s}.chatRules">${t('legal.chatRules')}</p>` +
    emailLine(page.lang, facts, `${s}.contactEmail`) +
    `<ul class="lp-footer-links">` +
    `<li><a href="${pathOf('terms', page.lang)}" data-testid="${s}.terms">${t('legal.link.terms')}</a></li>` +
    `<li><a href="${pathOf('privacy', page.lang)}" data-testid="${s}.privacy">${t('legal.link.privacy')}</a></li>` +
    `<li><a href="${GITHUB}">${t('land.footer.github')}</a></li>` +
    `<li>${langLinks(page, `${s}.footerLang`)}</li>` +
    `</ul></div></footer>`
  );
}

const OG_LOCALE: Record<PageLang, string> = { en: 'en_US', ja: 'ja_JP' };

/** <head>: title, description, canonical, hreflang (en, ja, x-default = en), icons, Open Graph, stylesheet. */
function head(page: StaticPage, facts: PageFacts, title: string, description: string): string {
  const pair = pairOf(page);
  const enPath = page.lang === 'en' ? page.path : pair.path;
  const jaPath = page.lang === 'ja' ? page.path : pair.path;
  const url = ORIGIN + page.path;
  return [
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />',
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${ORIGIN}${enPath}" />`,
    `<link rel="alternate" hreflang="ja" href="${ORIGIN}${jaPath}" />`,
    `<link rel="alternate" hreflang="x-default" href="${ORIGIN}${enPath}" />`,
    ...iconLinks(facts),
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${esc(APP.en['brand.name'])}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${ORIGIN}/og/og-${page.lang}.png" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:locale" content="${OG_LOCALE[page.lang]}" />`,
    `<meta property="og:locale:alternate" content="${OG_LOCALE[pair.lang]}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    '<link rel="stylesheet" href="/src/styles/landing.css" />',
  ].join('\n    ');
}

/**
 * Home screen app metas, the same on every page and in app.html (head-links.test.ts holds them equal): a page added
 * to the Home Screen opens without the browser's bars, named "Checky Poker"; black-translucent lets the page draw
 * under the iOS status bar, so content has to stay inside env(safe-area-inset-*). Chrome reads mobile-web-app-capable,
 * iOS the apple-* ones; manifest.json says the same for browsers that read it.
 */
export const INSTALL_METAS: Readonly<Record<string, string>> = {
  'mobile-web-app-capable': 'yes',
  'apple-mobile-web-app-capable': 'yes',
  'apple-mobile-web-app-title': APP.en['brand.name'],
  'apple-mobile-web-app-status-bar-style': 'black-translucent',
};

/**
 * Icon links shared by every static page (story AC-11: SVG first, then the ICO for old browsers, then Apple), with the
 * manifest and the home screen app metas.
 */
function iconLinks(facts: PageFacts): string[] {
  return [
    `<meta name="theme-color" content="${esc(facts.themeColor)}" />`,
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="manifest" href="/manifest.json" />',
    ...Object.entries(INSTALL_METAS).map(([name, content]) => `<meta name="${name}" content="${esc(content)}" />`),
  ];
}

// The served document carries no comment (lead R4-L14, Michael I-R4-1): where a page comes from and how to edit it is
// the entry stubs' business (frontend/*.html), which nobody downloads.
function htmlDocument(lang: PageLang, headHtml: string, bodyHtml: string, bodyClass: string): string {
  return `<!doctype html>
<html lang="${lang}">
  <head>
    ${headHtml}
  </head>
  <body class="${bodyClass}">
${bodyHtml}
  </body>
</html>
`;
}

// ---- L-01 landing --------------------------------------------------------------------------------------------------

function landingBody(page: StaticPage, facts: PageFacts): string {
  const { t, rawT } = makeT(page.lang);
  const lang = page.lang;
  // alt = the scene (land.demo.alt), not the caption below it, so a screen reader hears each sentence once
  // (w5-r4-design-pre §10.6). DemoReplay hides the poster from the reader once the live stage covers it.
  const poster = facts.images.poster[lang]
    ? `<img class="lp-poster" src="/demo/poster-${lang}.webp" width="${POSTER_SIZE.width}" height="${POSTER_SIZE.height}" alt="${esc(rawT('land.demo.alt'))}" fetchpriority="high" data-testid="L-01.poster" />`
    : '';
  const u3 = facts.images.u3[lang]
    ? `<img class="lp-u3-shot" src="/landing/u3-${lang}.webp" width="${U3_SIZE.width}" height="${U3_SIZE.height}" alt="${esc(rawT('land.u3.alt'))}" loading="lazy" decoding="async" data-testid="L-01.u3Shot" />`
    : '';
  const faq = (['gambling', 'keys', 'fair', 'data'] as const)
    .map((id, i) => {
      const q = `land.faq.${id}.q` as MessageKey;
      const a = `land.faq.${id}` as MessageKey;
      return `<details${i === 0 ? ' open' : ''} data-testid="L-01.faq${id[0]!.toUpperCase()}${id.slice(1)}"><summary>${t(q)}</summary><p>${t(a)}</p></details>`;
    })
    .join('\n          ');
  const arena = facts.arena
    ? `<section class="lp-band" aria-labelledby="lp-arena" data-testid="L-01.arena">
        <h2 id="lp-arena"><a href="/arena">${t('home.arena.title')}</a></h2>
        <p>${t('home.arena.body')}</p>
      </section>`
    : '';
  // The demo slot: the poster (or nothing) and the caption are static; with the flag on, the late module script mounts
  // DemoReplay over the poster (data-demo) and adds the Pause / Play control. Without JS this is the whole demo (AC-2).
  const script = facts.demo ? '\n    <script type="module" src="/src/app/landing/entry.ts"></script>' : '';
  return `    ${siteHeader(page)}
    <main class="lp-main">
      <section class="lp-hero" data-testid="L-01.hero">
        <h1 class="lp-h1">${t('land.h1')}</h1>
        <p class="lp-sub">${t('land.sub')}</p>
        <figure class="lp-demo" data-testid="L-01.demo">
          <div class="lp-demo-stage" data-demo="${lang}">${poster}</div>
          <figcaption class="lp-demo-bar"><span class="lp-demo-caption">${t('land.demo.caption')}</span><span class="lp-demo-control" data-demo-control></span></figcaption>
        </figure>
        <p class="lp-ctas">
          <a class="lp-cta" href="/app" data-testid="L-01.ctaFriends">${t('land.cta.friends')}</a>
          <a class="lp-cta lp-cta-secondary" href="/practice" data-testid="L-01.ctaPractice">${t('land.cta.practice')}</a>
        </p>
        <p class="lp-meta" data-testid="L-01.meta">${t('land.meta')}</p>
        <p class="lp-age" data-testid="L-01.age">${t('land.age')}</p>
      </section>
      <section class="lp-band" aria-labelledby="lp-u1" data-testid="L-01.u1">
        <h2 id="lp-u1">${t('land.u1.title')}</h2>
        <ul class="lp-points">
          <li>${t('land.u1.p1')}</li>
          <li>${t('land.u1.p2')}</li>
          <li>${t('land.u1.p3')}</li>
        </ul>
      </section>
      <section class="lp-band" aria-labelledby="lp-u2" data-testid="L-01.u2">
        <h2 id="lp-u2">${t('land.u2.title')}</h2>
        <p>${t('land.u2.body')} <a class="lp-badge" href="${GITHUB}/blob/main/LICENSE" hreflang="en">MIT</a></p>
      </section>
      <section class="lp-band lp-u3" aria-labelledby="lp-u3" data-testid="L-01.u3">
        <h2 id="lp-u3">${t('land.u3.title')}</h2>
        <p>${t('land.u3.body')}</p>
        ${u3}
      </section>
      <section class="lp-band" aria-labelledby="lp-how" data-testid="L-01.how">
        <h2 id="lp-how">${t('land.how.title')}</h2>
        <ol class="lp-steps">
          <li>${t('land.how.1')}</li>
          <li>${t('land.how.2')}</li>
          <li>${t('land.how.3')}</li>
        </ol>
      </section>
      ${arena}
      <section class="lp-band lp-faq" aria-labelledby="lp-faq" data-testid="L-01.faq">
        <h2 id="lp-faq">${t('land.faq.title')}</h2>
          ${faq}
      </section>
    </main>
    ${siteFooter(page, facts)}${script}`;
}

// ---- LG-01 terms · LG-02 privacy -----------------------------------------------------------------------------------

/** "Last updated: <date>" in the page language (Intl, long month), or '' without a date (design-pre §1.0). */
function updatedLine(lang: PageLang, facts: PageFacts, screen: string): string {
  if (facts.updated === null) return '';
  const date = new Date(`${facts.updated}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(facts.updated)) throw new Error(`static page: updated must be YYYY-MM-DD, got ${facts.updated}`);
  const text = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date);
  return `<p class="lp-updated" data-testid="${screen}.updated">${makeT(lang).l('legal.updated', { date: esc(text) })}</p>`;
}

/** Contact section: drawn only with at least one OPERATOR_CONTACT value; each line only with its value (§1.0). */
function contactSection(lang: PageLang, facts: PageFacts, screen: string): string {
  const { handle, email } = facts.contact;
  if (handle === null && email === null) return '';
  const { l } = makeT(lang);
  const operator = handle === null ? '' : `<p>${l('legal.operator', { handle: esc(handle) })}</p>`;
  return `<section id="contact" aria-labelledby="lp-contact" data-testid="${screen}.contact"><h2 id="lp-contact">${l('legal.contact.title')}</h2>${operator}${emailLine(lang, facts, `${screen}.email`)}</section>`;
}

function section(id: string, title: string, paragraphs: readonly string[]): string {
  return `<section id="${id}" aria-labelledby="lp-${id}"><h2 id="lp-${id}">${title}</h2>${paragraphs.map((p) => `<p>${p}</p>`).join('')}</section>`;
}

function termsBody(page: StaticPage, facts: PageFacts): string {
  const { t, l } = makeT(page.lang);
  // Written by the build (scripts/third-party-licenses.mjs), in English only: the dev server has no such file.
  const licenses = `<a href="/THIRD-PARTY-LICENSES.txt" hreflang="en" data-testid="${page.screen}.licenses">${t('legal.link.licenses')}</a>`;
  const sections = [
    section('what', l('terms.what.title'), [l('terms.what.body')]),
    section('age', l('terms.age.title'), [l('terms.age.body')]),
    section('region', l('terms.region.title'), [l('terms.region.official'), l('terms.region.notOffered'), l('terms.region.elsewhere')]),
    // §4's first paragraph is the G-01 chip sentence itself (an allow-listed disclosure key, design-pre §1.0).
    section('chips', l('terms.chips.title'), [t('gate.item.chips'), l('terms.chips.body')]),
    section('conduct', l('terms.conduct.title'), [l('terms.conduct.body')]),
    section('ai', l('terms.ai.title'), [l('terms.ai.body')]),
    section('host', l('terms.host.title'), [l('terms.host.body')]),
    section('warranty', l('terms.warranty.title'), [l('terms.warranty.body')]),
    section('source', l('terms.source.title'), [l('terms.source.body'), l('terms.source.thirdParty', { licenses })]),
    section('changes', l('terms.changes.title'), [l('terms.changes.body')]),
  ];
  return legalShell(page, facts, l('terms.title'), l('terms.intro'), sections.join('\n        '));
}

// LG-02 "What's saved on your device" (design-pre §1.2.1): storage names are code, not translated (<code>).
const DEVICE_ROWS: readonly [string, LegalKey, LegalKey][] = [
  ['IndexedDB · checky', 'privacy.device.db', 'privacy.kept.deleted'],
  ['localStorage · cp.consent.v1', 'privacy.device.consent', 'privacy.kept.deleted'],
  ['localStorage · cp.lang.v1', 'privacy.device.lang', 'privacy.kept.deleted'],
  ['sessionStorage · cp.session.v1', 'privacy.device.session', 'privacy.kept.tab'],
  ['sessionStorage · cp.boot.v1 · cp.replay.v1', 'privacy.device.pending', 'privacy.kept.tab'],
  ['sessionStorage / localStorage · cp.byok.v1.*', 'privacy.device.keys', 'privacy.kept.keys'],
];

/** Relay host names joined the page language's way (en ", ", ja "、" — design-pre §1.2.1). */
export function relayList(lang: PageLang, hosts: readonly string[]): string {
  if (hosts.length === 0) throw new Error('static page: no relay hosts for privacy.p2p.relays');
  return hosts.map(esc).join(lang === 'ja' ? '、' : ', ');
}

function privacyBody(page: StaticPage, facts: PageFacts): string {
  const { l } = makeT(page.lang);
  const s = page.screen;
  const glance = [1, 2, 3, 4, 5].map((n) => `<li>${l(`privacy.glance.${n}` as LegalKey)}</li>`).join('');
  const rows = DEVICE_ROWS.map(([name, what, kept]) => `<tr><td><code>${esc(name)}</code></td><td>${l(what)}</td><td>${l(kept)}</td></tr>`).join('');
  const table =
    // The table alone scrolls sideways on a narrow screen (design-pre §1.7): the box takes keyboard focus and is a
    // region named by the table's caption, so arrow keys can scroll it where nothing inside is focusable (WCAG 2.1.1,
    // lead R4-L12, Thomas 5-3 m-3). The focus ring is the global :focus-visible one.
    `<div class="lp-table-wrap" tabindex="0" role="region" aria-labelledby="lp-device-caption"><table data-testid="${s}.storageTable"><caption id="lp-device-caption" class="sr-only">${l('privacy.device.title')}</caption>` +
    `<thead><tr><th scope="col">${l('privacy.device.col.name')}</th><th scope="col">${l('privacy.device.col.what')}</th><th scope="col">${l('privacy.device.col.kept')}</th></tr></thead>` +
    `<tbody>${rows}</tbody></table></div>`;
  const sections = [
    `<section id="glance" class="lp-glance" aria-labelledby="lp-glance" data-testid="${s}.glance"><h2 id="lp-glance">${l('privacy.glance.title')}</h2><ul>${glance}</ul></section>`,
    section('hosting', l('privacy.host.title'), [l('privacy.host.body'), l('privacy.host.analytics'), l('privacy.host.fragment')]),
    section('friend-rooms', l('privacy.p2p.title'), [
      l('privacy.p2p.relays', { relays: relayList(page.lang, facts.relayHosts) }),
      l('privacy.p2p.stun'),
      l('privacy.p2p.turn'),
      l('privacy.p2p.turnCode'),
      l('privacy.p2p.peers'),
      l('privacy.p2p.sent'),
      l('privacy.p2p.practice'),
    ]),
    section('ai', l('privacy.ai.title'), [l('privacy.ai.direct'), l('privacy.ai.bots'), l('privacy.ai.host'), l('privacy.ai.coach'), l('privacy.ai.keys')]),
    `<section id="on-device" aria-labelledby="lp-on-device"><h2 id="lp-on-device">${l('privacy.device.title')}</h2><p>${l('privacy.device.intro')}</p>${table}<p>${l('privacy.device.records')}</p><p>${l('privacy.device.cookies')}</p></section>`,
    section('export', l('privacy.export.title'), [l('privacy.export.file'), l('privacy.export.names'), l('privacy.export.link')]),
    section('delete', l('privacy.delete.title'), [l('privacy.delete.all'), l('privacy.delete.key'), l('privacy.delete.browser'), l('privacy.delete.us')]),
    `<p>${l('privacy.age')}</p>`,
    `<p id="changes">${l('privacy.changes')}</p>`,
  ];
  return legalShell(page, facts, l('privacy.title'), l('privacy.intro'), sections.join('\n        '));
}

function legalShell(page: StaticPage, facts: PageFacts, title: string, intro: string, sections: string): string {
  return `    ${siteHeader(page)}
    <main class="lp-main lp-legal" data-testid="${page.screen}.main">
      <h1 class="lp-legal-h1">${title}</h1>
      ${updatedLine(page.lang, facts, page.screen)}
      <p>${intro}</p>
        ${sections}
        ${contactSection(page.lang, facts, page.screen)}
    </main>
    ${siteFooter(page, facts)}`;
}

// ---- documents -----------------------------------------------------------------------------------------------------

/** The full HTML document of one static page. */
export function renderPage(page: StaticPage, facts: PageFacts): string {
  const { rawT, rawL } = makeT(page.lang);
  if (page.kind === 'landing') {
    // ui-spec L-01 SEO: description = land.sub + land.meta (ja sentences join without a space).
    const description = `${rawT('land.sub')}${page.lang === 'ja' ? '' : ' '}${rawT('land.meta')}`;
    return htmlDocument(page.lang, head(page, facts, rawT('land.seo.title'), description), landingBody(page, facts), 'lp lp-landing');
  }
  const kind = page.kind;
  const title = rawL(kind === 'terms' ? 'terms.seo.title' : 'privacy.seo.title');
  const description = firstSentence(rawL(kind === 'terms' ? 'terms.intro' : 'privacy.intro'));
  const body = kind === 'terms' ? termsBody(page, facts) : privacyBody(page, facts);
  return htmlDocument(page.lang, head(page, facts, title, description), body, 'lp lp-legal-page');
}

/**
 * X-01 404.html: the language is unknown, so en and ja side by side like app.html's boot notice (D-53-9, design-pre §4),
 * each with "Go home" to its own landing. noindex for good, no script.
 */
export function renderNotFound(facts: PageFacts): string {
  const block = (lang: PageLang) => {
    const { t } = makeT(lang);
    return `      <section lang="${lang}" data-testid="X-01.${lang}"><h1>${t('notFound.title')}</h1><p><a class="lp-cta" href="${pathOf('landing', lang)}">${t('notFound.cta')}</a></p></section>`;
  };
  const headHtml = ['<meta charset="UTF-8" />', '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />', '<meta name="robots" content="noindex" />', `<title>${esc(APP.en['notFound.title'])}</title>`, ...iconLinks(facts), '<link rel="stylesheet" href="/src/styles/landing.css" />'].join('\n    ');
  return htmlDocument('en', headHtml, `    <main class="lp-main lp-not-found" data-testid="X-01.main">\n${block('en')}\n${block('ja')}\n    </main>`, 'lp lp-404');
}

/** sitemap.xml: the landing pages only, each with its hreflang alternates (AC-3; legal pages and app routes stay out). */
export function sitemapXml(): string {
  const landing = STATIC_PAGES.filter((p) => p.kind === 'landing');
  const alternates = landing.map((p) => `<xhtml:link rel="alternate" hreflang="${p.lang}" href="${ORIGIN}${p.path}"/>`).concat(`<xhtml:link rel="alternate" hreflang="x-default" href="${ORIGIN}/"/>`);
  const urls = landing.map((p) => `  <url>\n    <loc>${ORIGIN}${p.path}</loc>\n    ${alternates.join('\n    ')}\n  </url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Marker every generated entry file carries; renderEntry() only replaces files that have it. */
export const ENTRY_MARKER = '<!-- checky:static-page -->';

/**
 * What vite.config.ts serves for an entry file: the generated document for a static page or the 404, `null` for any
 * other HTML (app.html) — then Vite keeps the file as it is.
 */
export function renderEntry(file: string, source: string, facts: PageFacts): string | null {
  if (!source.includes(ENTRY_MARKER)) return null;
  if (file === NOT_FOUND_FILE) return renderNotFound(facts);
  const page = STATIC_PAGES.find((p) => p.file === file);
  if (page === undefined) throw new Error(`static page: ${file} has the marker but is not in STATIC_PAGES`);
  return renderPage(page, facts);
}
