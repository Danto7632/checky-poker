// Story 5-3 AC-7 (SS3 G-2, accessibility.md §9): the "play money, no cash value, not gambling" disclosure is in all five
// places, in en and ja — G-01 (gate.item.chips), the table menu (menu.noCash), R-07 (closed.noCash), S-03
// (help.gambling.body) and the landing footer (land.footer.disclosure, the generated static page).
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { built } from '../landing/__tests__/facts';
import { renderScreen, SCREENS } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { renderI18n } from '../testing/render';
import { HelpSection } from '../settings/HelpSection';

installDomShims();
afterEach(cleanup);

describe.each([
  ['en', en],
  ['ja', ja],
] as const)('G-2 disclosure, five places (%s)', (lang, dict) => {
  it('G-01: gate.item.chips', async () => {
    await renderScreen(SCREENS.find((s) => s.id === 'G-01')!, lang);
    expect(document.body.textContent).toContain(dict['gate.item.chips']);
  });

  it('R-07 room closed: closed.noCash', async () => {
    await renderScreen(SCREENS.find((s) => s.id === 'R-07 closed')!, lang);
    expect(document.body.textContent).toContain(dict['closed.noCash']);
  });

  it('S-03 help: help.gambling.body', () => {
    renderI18n(<HelpSection />, lang);
    expect(document.body.textContent).toContain(dict['help.gambling.body']);
  });

  it('table menu: menu.noCash', async () => {
    await renderScreen(SCREENS.find((s) => s.id === 'T-01 my turn (exact odds)')!, lang);
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect((await screen.findByText(dict['menu.noCash'])).textContent).toBe(dict['menu.noCash']);
  });

  it('landing footer: land.footer.disclosure', () => {
    const { doc } = built(lang === 'ja' ? 'ja/index.html' : 'index.html');
    expect(doc.querySelector('[data-testid="L-01.disclosure"]')?.textContent).toBe(dict['land.footer.disclosure']);
  });
});
