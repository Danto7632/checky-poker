// Story 5-3 AC-1, AC-2, AC-17, AC-20, AC-22, AC-23 (L-01 en/ja): the landing documents as the build makes them —
// renderEntry() on frontend/index.html and frontend/ja/index.html — carry every ui-spec string from the i18n table,
// the right links, the page language, the footer disclosures and no script besides the late demo entry. The dist
// copies are checked again after the build by scan-dist S11 (npm test runs before npm run build).
// R4 closing round: the language links are named by their visible text (lead R4-L12, WCAG 2.5.3), the FAQ is a
// titled band (w5-r4-design-pre §10.2), the poster's alt is the scene, not the caption (§10.6), and no served
// document carries a comment naming repository paths (lead R4-L14).
import { createElement } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LogoSymbolPaths } from '../../brand/Logo';
import { readRepoFile } from '../../testing/node-fs';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { GITHUB, LOGO_SYMBOL_PATHS, LOGO_WORDMARK_PATHS, NOT_FOUND_FILE, STATIC_PAGES } from '../pages';
import { built, factsFor, text } from './facts';

const PAGES = [
  ['en', 'index.html', en, '/'],
  ['ja', 'ja/index.html', ja, '/ja/'],
] as const;

describe.each(PAGES)('L-01 landing (%s)', (lang, file, dict, home) => {
  const { html, doc } = built(file);

  it('is in its language, with the hero copy of the table (AC-1)', () => {
    expect(doc.documentElement.lang).toBe(lang);
    expect(doc.querySelector('h1')?.textContent).toBe(dict['land.h1']);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('.lp-sub')?.textContent).toBe(dict['land.sub']);
    expect(text(doc, 'L-01.meta')).toBe(dict['land.meta']);
    expect(text(doc, 'L-01.age')).toBe(dict['land.age']); // AC-22: on the first screen (CSS order; measured in Chrome)
  });

  it('CTAs go to /app and /practice; GitHub and the language links are crawlable <a href> (AC-1, AC-3)', () => {
    const friends = doc.querySelector('[data-testid="L-01.ctaFriends"]');
    const practice = doc.querySelector('[data-testid="L-01.ctaPractice"]');
    expect([friends?.textContent, friends?.getAttribute('href')]).toEqual([dict['land.cta.friends'], '/app']);
    expect([practice?.textContent, practice?.getAttribute('href')]).toEqual([dict['land.cta.practice'], '/practice']);
    expect(doc.querySelector('[data-testid="L-01.github"]')?.getAttribute('href')).toBe(GITHUB);
    expect(GITHUB).toBe('https://github.com/Danto7632/checky-poker');
    const langs = [...doc.querySelectorAll('[data-testid="L-01.lang"] a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]);
    expect(langs).toEqual([
      ['EN', '/', lang === 'en' ? 'page' : null],
      ['日本語', '/ja/', lang === 'ja' ? 'page' : null],
    ]);
    // R4-L12: header and footer language links are named by what they show (no aria-label), with lang + hreflang.
    const langLinks = [...doc.querySelectorAll('[data-testid="L-01.lang"] a, [data-testid="L-01.footerLang"] a')];
    expect(langLinks.map((a) => [a.getAttribute('aria-label'), a.getAttribute('lang'), a.getAttribute('hreflang')])).toEqual([
      [null, 'en', 'en'],
      [null, 'ja', 'ja'],
      [null, 'en', 'en'],
      [null, 'ja', 'ja'],
    ]);
    // Every link has words (link-text audit) and a real href (crawlable-anchors).
    for (const a of doc.querySelectorAll('a')) {
      expect((a.textContent ?? '').trim() || a.querySelector('svg')?.getAttribute('aria-label'), a.getAttribute('href') ?? '').toBeTruthy();
      expect(a.getAttribute('href') ?? '', a.textContent ?? '').toMatch(/^(\/|https:\/\/github\.com\/Danto7632\/checky-poker)/);
    }
    expect(doc.querySelector('[data-testid="L-01.home"]')?.getAttribute('href')).toBe(home);
  });

  it('U1 · U2 (+ MIT) · U3 (capture + alt) · How it works · arena · FAQ, every string from the table', () => {
    expect(doc.querySelector('[data-testid="L-01.u1"] h2')?.textContent).toBe(dict['land.u1.title']);
    const u1 = [...doc.querySelectorAll('[data-testid="L-01.u1"] li')].map((li) => li.textContent);
    expect(u1).toEqual([dict['land.u1.p1'], dict['land.u1.p2'], dict['land.u1.p3']]);
    expect(doc.querySelector('[data-testid="L-01.u2"] h2')?.textContent).toBe(dict['land.u2.title']);
    expect(doc.querySelector('[data-testid="L-01.u2"] p')?.textContent).toBe(`${dict['land.u2.body']} MIT`);
    expect(doc.querySelector('[data-testid="L-01.u3"] h2')?.textContent).toBe(dict['land.u3.title']);
    const shot = doc.querySelector('[data-testid="L-01.u3Shot"]');
    expect([shot?.getAttribute('src'), shot?.getAttribute('alt'), shot?.getAttribute('width'), shot?.getAttribute('height')]).toEqual([`/landing/u3-${lang}.webp`, dict['land.u3.alt'], '960', '600']);
    expect([...doc.querySelectorAll('[data-testid="L-01.how"] li')].map((li) => li.textContent)).toEqual([dict['land.how.1'], dict['land.how.2'], dict['land.how.3']]);
    expect(doc.querySelector('[data-testid="L-01.arena"] a')?.getAttribute('href')).toBe('/arena');
    expect(doc.querySelector('[data-testid="L-01.arena"] a')?.textContent).toBe(dict['home.arena.title']);
    const faq = [...doc.querySelectorAll('[data-testid="L-01.faq"] details')].map((d) => [d.querySelector('summary')?.textContent, d.querySelector('p')?.textContent]);
    expect(faq).toEqual(
      (['gambling', 'keys', 'fair', 'data'] as const).map((k) => [dict[`land.faq.${k}.q`], dict[`land.faq.${k}`]]),
    );
  });

  it('the FAQ is a section titled by an h2 (land.faq.title); the outline is one h1, then h2s only (§10.2)', () => {
    const band = doc.querySelector('[data-testid="L-01.faq"]')!;
    expect(band.tagName).toBe('SECTION');
    const title = doc.getElementById(band.getAttribute('aria-labelledby') ?? '');
    expect([title?.tagName, title?.parentElement, title?.textContent]).toEqual(['H2', band, dict['land.faq.title']]);
    expect(band.querySelector('details')?.hasAttribute('open')).toBe(true);
    expect([...doc.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => h.tagName)).toEqual(['H1', 'H2', 'H2', 'H2', 'H2', 'H2', 'H2']);
  });

  it('footer: disclosure, region, chat rules, links to the terms and privacy pages in this language (AC-1, AC-20, AC-23)', () => {
    expect(text(doc, 'L-01.disclosure')).toBe(dict['land.footer.disclosure']);
    expect(text(doc, 'L-01.region')).toBe(dict['gate.item.region']);
    expect(text(doc, 'L-01.chatRules')).toBe(dict['legal.chatRules']);
    expect(doc.querySelector('[data-testid="L-01.terms"]')?.getAttribute('href')).toBe(lang === 'ja' ? '/ja/legal/terms' : '/legal/terms');
    expect(doc.querySelector('[data-testid="L-01.privacy"]')?.getAttribute('href')).toBe(lang === 'ja' ? '/ja/legal/privacy' : '/legal/privacy');
    // Static page to static page: the same tab (design-pre §1.0).
    expect(doc.querySelectorAll('footer a[target]')).toHaveLength(0);
  });

  it('no contact line while OPERATOR_CONTACT.email is null; with an address, one mailto link (kickoff L3)', () => {
    expect(doc.querySelector('[data-testid="L-01.contactEmail"]')).toBeNull();
    expect(html).not.toContain('mailto:');
    const withMail = built(file, factsFor({ contact: { handle: 'op', email: 'op@example.org' } })).doc;
    const line = withMail.querySelector('[data-testid="L-01.contactEmail"]');
    expect(line?.querySelector('a')?.getAttribute('href')).toBe('mailto:op@example.org');
    expect(line?.textContent).toBe(dict['legal.contact.email'].replace('{email}', 'op@example.org'));
  });

  it('JS-free reading (AC-2): no inline script, the demo slot is a poster with alt text and the caption', () => {
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts.map((s) => [s.getAttribute('type'), s.getAttribute('src'), s.textContent])).toEqual([['module', '/src/app/landing/entry.ts', '']]);
    const poster = doc.querySelector('[data-testid="L-01.poster"]');
    expect([poster?.getAttribute('src'), poster?.getAttribute('alt'), poster?.getAttribute('width'), poster?.getAttribute('height')]).toEqual([`/demo/poster-${lang}.webp`, dict['land.demo.alt'], '1280', '800']);
    expect(dict['land.demo.alt']).not.toBe(dict['land.demo.caption']); // the scene, then the caption: each read once (§10.6)
    expect(doc.querySelector('.lp-demo-caption')?.textContent).toBe(dict['land.demo.caption']);
    expect(doc.querySelector('[data-demo]')?.getAttribute('data-demo')).toBe(lang);
    expect(doc.querySelectorAll('meta[name="robots"]')).toHaveLength(0); // pre-launch noindex is _headers' (D-53-1)
    expect(html).not.toMatch(/\{\{|\{\w+\}/); // no unfilled placeholder
  });

  it('flags: demo off = no script at all (poster only); arena off = no arena section; no poster file = no <img>', () => {
    const off = built(file, factsFor({ demo: false, arena: false, images: { poster: { en: false, ja: false }, u3: { en: true, ja: true } } })).doc;
    expect(off.querySelectorAll('script')).toHaveLength(0);
    expect(off.querySelector('[data-testid="L-01.arena"]')).toBeNull();
    expect(off.querySelector('[data-testid="L-01.poster"]')).toBeNull();
    expect(off.querySelector('.lp-demo-caption')?.textContent).toBe(dict['land.demo.caption']);
  });

  it('landmarks: one header, one main, one footer (AC-17)', () => {
    expect([doc.querySelectorAll('header').length, doc.querySelectorAll('main').length, doc.querySelectorAll('footer').length]).toEqual([1, 1, 1]);
  });
});

describe('lead R4-L14: the served documents carry no comment', () => {
  it.each([...STATIC_PAGES.map((p) => p.file), NOT_FOUND_FILE])('%s', (file) => {
    expect(built(file).html).not.toContain('<!--');
  });
});

describe('the static logo is Logo A', () => {
  it('has the same path data as brand/Logo.tsx (symbol rendered, wordmark read from the source)', () => {
    const { container } = render(createElement('svg', null, createElement(LogoSymbolPaths, { tone: 'onDark' })));
    expect([...container.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual([...LOGO_SYMBOL_PATHS]);
    const source = readRepoFile('frontend/src/app/brand/Logo.tsx');
    for (const d of LOGO_WORDMARK_PATHS) expect(source).toContain(`d="${d}"`);
    const { html } = built('index.html');
    for (const d of [...LOGO_SYMBOL_PATHS, ...LOGO_WORDMARK_PATHS]) expect(html).toContain(`d="${d}"`);
  });
});
