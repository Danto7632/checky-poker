// Story 5-3 AC-20, AC-21, AC-22 (D31 P3·P4·P5) and the gate's legal links (design-pre §1.7, legal_rules ⑤): G-01 lists
// five statements — age with the local age of majority, the official regions, chips, real money, not gambling — then
// the terms / privacy sentence with two links to the static pages in the UI language (a new tab, said to screen
// readers), and the two age buttons. The Korean sentence appears only when the browser lists ko (no IP lookup, no
// request) and the UI stays English.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderRoutes } from '../testing/render';
import { DisclosureScreen } from './DisclosureScreen';
import { KO_NOTICE } from './ko-notice';
import { NOTICE_VERSION } from './notice';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function languages(list: string[]) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(list);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(list[0] ?? '');
}

const show = (lang: 'en' | 'ja' = 'en') => renderRoutes([{ path: '/', element: <DisclosureScreen destination="/practice" onAdult={vi.fn()} onUnderage={vi.fn()} /> }], '/', { lang, consented: false });

describe.each([
  ['en', en, '/legal'],
  ['ja', ja, '/ja/legal'],
] as const)('G-01 (%s)', (lang, dict, base) => {
  it('five statements in the design-pre §1.7 order, and the reworded age buttons (P5)', () => {
    languages(['en-US']);
    show(lang);
    const items = [...screen.getByTestId('G-01.items').querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual([dict['gate.item.age'], dict['gate.item.region'], dict['gate.item.chips'], dict['gate.item.noMoney'], dict['gate.item.notGambling']]);
    expect(screen.getByTestId('G-01.ctaAdult').textContent).toBe(dict['gate.cta.adult']);
    expect(screen.getByTestId('G-01.ctaMinor').textContent).toBe(dict['gate.cta.minor']);
  });

  it('the terms / privacy sentence: the words of gate.legal around two links to this language\'s pages, new tab', () => {
    languages(['en-US']);
    show(lang);
    const line = screen.getByTestId('G-01.legal');
    const terms = within(line).getByTestId('G-01.terms');
    const privacy = within(line).getByTestId('G-01.privacy');
    expect([terms.getAttribute('href'), privacy.getAttribute('href')]).toEqual([`${base}/terms`, `${base}/privacy`]);
    for (const a of [terms, privacy]) {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener');
      expect(a.querySelector('.sr-only')?.textContent).toBe(` ${dict['legal.newTab']}`);
    }
    const visible = (el: Element) => [...el.childNodes].map((n) => (n instanceof Element && n.classList.contains('sr-only') ? '' : n.textContent)).join('');
    const expected = dict['gate.legal'].replace('{terms}', dict['legal.link.terms']).replace('{privacy}', dict['legal.link.privacy']);
    const rendered = [...line.querySelectorAll(':scope > span')].map((s) => (s.querySelector('a') ? visible(s.querySelector('a')!) : s.textContent)).join('');
    expect(rendered).toBe(expected);
    // Tab order: the links come before the buttons (read, then press).
    const order = [...document.querySelectorAll('a, button')].map((el) => el.getAttribute('data-testid'));
    expect(order.indexOf('G-01.privacy')).toBeLessThan(order.indexOf('G-01.ctaAdult'));
  });
});

describe('P4 Korean sentence (AC-21)', () => {
  it.each([[['ko-KR', 'en-US']], [['en-US', 'KO']], [['ja', 'ko-kp']]])('browser languages %j: the sentence, lang="ko", UI still English', (list) => {
    languages(list);
    show('en');
    const p = screen.getByTestId('G-01.koNotice');
    expect(p.textContent).toBe(KO_NOTICE);
    expect(p.getAttribute('lang')).toBe('ko');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en['gate.title']);
  });

  it.each([[['en-US', 'ja']], [['kok']], [[]]])('browser languages %j: no Korean sentence', (list) => {
    languages(list);
    show('en');
    expect(screen.queryByTestId('G-01.koNotice')).toBeNull();
  });
});

describe('notice version', () => {
  it('went up with the R4 wording (A-APP-GATE notice_version: everyone confirms the new notice once)', () => {
    expect(NOTICE_VERSION).toBe(2);
  });
});
