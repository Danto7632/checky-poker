// Story 5-3 AC-3, AC-4, AC-12 and legal_rules ② (Lighthouse's SEO items measured locally — kickoff L7): every static
// page has its title, description, a self canonical, the reciprocal hreflang set en + ja + x-default (never ko — D31
// P10), Open Graph with the page language's image, and no robots meta; sitemap.xml lists the two landing URLs only.
import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { readRepoBytes } from '../../testing/node-fs';
import { legalEn, legalJa } from '../legal-copy';
import { firstSentence, ORIGIN, pairOf, sitemapXml, STATIC_PAGES } from '../pages';
import { built } from './facts';
import { imageSize } from './image-size';

const meta = (doc: Document, attr: 'name' | 'property', key: string) => doc.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content') ?? null;
const EXPECT = {
  '/': { title: 'Checky Poker — Free poker with friends and AI bots', description: `${en['land.sub']} ${en['land.meta']}` },
  '/ja/': { title: 'チェッキーポーカー — 友達とAIボットと遊べる無料ポーカー', description: `${ja['land.sub']}${ja['land.meta']}` },
  '/legal/terms': { title: 'Terms of use — Checky Poker', description: firstSentence(legalEn['terms.intro']) },
  '/ja/legal/terms': { title: '利用規約 — チェッキーポーカー', description: firstSentence(legalJa['terms.intro']) },
  '/legal/privacy': { title: 'Privacy notice — Checky Poker', description: firstSentence(legalEn['privacy.intro']) },
  '/ja/legal/privacy': { title: 'プライバシーに関するお知らせ — チェッキーポーカー', description: firstSentence(legalJa['privacy.intro']) },
} as const;

describe.each(STATIC_PAGES.map((p) => [p.path, p] as const))('head of %s', (path, page) => {
  const { doc, html } = built(page.file);

  it('title and description (ui-spec L-01 SEO, design-pre §1.7)', () => {
    expect(doc.title).toBe(EXPECT[path as keyof typeof EXPECT].title);
    expect(meta(doc, 'name', 'description')).toBe(EXPECT[path as keyof typeof EXPECT].description);
  });

  it('self canonical, reciprocal hreflang en / ja / x-default (= en), no ko, no robots meta', () => {
    const pair = pairOf(page);
    const enPath = page.lang === 'en' ? page.path : pair.path;
    const jaPath = page.lang === 'ja' ? page.path : pair.path;
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(ORIGIN + path);
    const alternates = Object.fromEntries([...doc.querySelectorAll('link[rel="alternate"]')].map((l) => [l.getAttribute('hreflang'), l.getAttribute('href')]));
    expect(alternates).toEqual({ en: ORIGIN + enPath, ja: ORIGIN + jaPath, 'x-default': ORIGIN + enPath });
    // The pair page lists this page back (reciprocal).
    const back = built(pair.file).doc;
    expect(back.querySelector(`link[hreflang="${page.lang}"]`)?.getAttribute('href')).toBe(ORIGIN + path);
    expect(doc.querySelectorAll('meta[name="robots"]')).toHaveLength(0);
    expect(html).not.toMatch(/hreflang="ko"|\/ko\//);
  });

  it('Open Graph / Twitter card with the image of the page language (AC-12: no per-hand preview)', () => {
    expect(meta(doc, 'property', 'og:title')).toBe(doc.title);
    expect(meta(doc, 'property', 'og:url')).toBe(ORIGIN + path);
    expect(meta(doc, 'property', 'og:image')).toBe(`${ORIGIN}/og/og-${page.lang}.png`);
    expect(meta(doc, 'property', 'og:locale')).toBe(page.lang === 'ja' ? 'ja_JP' : 'en_US');
    expect(meta(doc, 'name', 'twitter:card')).toBe('summary_large_image');
    expect([meta(doc, 'property', 'og:image:width'), meta(doc, 'property', 'og:image:height')]).toEqual(['1200', '630']);
  });

  it('viewport meta and every image with alt text (Lighthouse viewport / image-alt items)', () => {
    expect(meta(doc, 'name', 'viewport')).toContain('width=device-width');
    for (const img of doc.querySelectorAll('img')) expect(img.getAttribute('alt'), img.getAttribute('src') ?? '').toBeTruthy();
  });
});

describe('Open Graph images (AC-11, AC-12)', () => {
  it.each(['en', 'ja'])('og-%s.png is 1200 x 630', (lang) => {
    expect(imageSize(readRepoBytes(`frontend/public/og/og-${lang}.png`))).toEqual({ type: 'png', width: 1200, height: 630 });
  });
});

describe('sitemap.xml (AC-3, D31 P10)', () => {
  it('lists the two landing URLs, each with its hreflang alternates — no legal page, no app route, no ko', () => {
    const xml = sitemapXml();
    expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual([`${ORIGIN}/`, `${ORIGIN}/ja/`]);
    expect([...xml.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1])).toEqual(['en', 'ja', 'x-default', 'en', 'ja', 'x-default']);
    expect(xml).not.toMatch(/\/ko\/|hreflang="ko"|\/app|\/legal/);
  });
});
