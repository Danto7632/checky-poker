// Story 4-3 AC-3 (US33 AC4): the review, history, share and data screens never say "GTO", never show an EV number and
// never put a currency sign next to a number — in the rendered text of every 4-3 catalogue screen (testing/screens.tsx:
// V-01, V-02 with numbers and a stored coaching, SH-01, SH-02, SH-03, S-02), in en and ja, and in every i18n value.
// (Heat maps have no component to render at all.) The SC4 estimate rule on these screens runs in guardrails.test.tsx.
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderScreen, SCREENS } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';

installDomShims();
afterEach(cleanup);
const FORBIDDEN = /GTO|EV\b|[$₩¥€£]\s?\d/;
const MINE = SCREENS.filter((s) => /^(V-0[12]|SH-0[123]|S-02)\b/.test(s.id));

describe('no GTO / EV / currency on the 4-3 screens', () => {
  it('covers the story screens', () => {
    expect(MINE.length).toBeGreaterThanOrEqual(10);
  });

  it.each(MINE.flatMap((s) => (['en', 'ja'] as const).map((lang) => [`${s.id} (${lang})`, s, lang] as const)))('%s', async (_, c, lang) => {
    await renderScreen(c, lang);
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('no dictionary value says GTO or EV, or puts a currency sign before a number', () => {
    const hits = [...Object.entries(en), ...Object.entries(ja)].filter(([, v]) => FORBIDDEN.test(v)).map(([k]) => k);
    expect(hits).toEqual([]);
  });
});
