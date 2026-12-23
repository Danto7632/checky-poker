// Links from the app to the legal pages (legal_rules ⑤, w5-r4-design-pre §1.0 · §1.7): a document link (not the router)
// to the UI language's page and section, opened in a new tab with the hidden words that say so. K-01 -> privacy#ai,
// S-02 -> privacy#on-device; G-01 and S-03 have their own tests.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderI18n } from '../testing/render';
import { renderScreen, SCREENS } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { legalHref, LinkedText } from './LegalLink';

installDomShims();
afterEach(cleanup);

describe('legalHref', () => {
  it('ja -> /ja/legal/<page>, anything else (en, ko) -> /legal/<page>, with the anchor when given', () => {
    expect(legalHref('terms', 'en')).toBe('/legal/terms');
    expect(legalHref('privacy', 'ja', 'ai')).toBe('/ja/legal/privacy#ai');
    expect(legalHref('privacy', 'ko', 'on-device')).toBe('/legal/privacy#on-device');
  });

  it('the license texts are one file for every language', () => {
    for (const lang of ['en', 'ja', 'ko'] as const) expect(legalHref('licenses', lang)).toBe('/THIRD-PARTY-LICENSES.txt');
  });
});

describe('LinkedText', () => {
  it('cuts the sentence at its placeholders and keeps the words around them in the language\'s order', () => {
    renderI18n(<p data-testid="x"><LinkedText template={ja['gate.legal']} parts={{ terms: <b>T</b>, privacy: <i>P</i> }} /></p>, 'ja');
    expect(screen.getByTestId('x').textContent).toBe(ja['gate.legal'].replace('{terms}', 'T').replace('{privacy}', 'P'));
    expect(screen.getByTestId('x').querySelector('b')?.textContent).toBe('T');
  });
});

describe.each([
  ['en', en, ''],
  ['ja', ja, '/ja'],
] as const)('K-01 and S-02 privacy links (%s)', (lang, dict, prefix) => {
  it.each([
    ['K-01 AI keys (sheet)', 'K-01.privacy', '#ai'],
    ['S-02 your data', 'S-02.privacy', '#on-device'],
  ] as const)('%s', async (id, testId, anchor) => {
    await renderScreen(SCREENS.find((s) => s.id === id)!, lang);
    const a = screen.getByTestId(testId).querySelector('a')!;
    expect(a.getAttribute('href')).toBe(`${prefix}/legal/privacy${anchor}`);
    expect([a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['_blank', 'noopener']);
    expect(a.textContent).toBe(`${dict['legal.link.privacy']} ${dict['legal.newTab']}`);
  });
});
