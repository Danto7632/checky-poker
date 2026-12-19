// Story 4-3 AC-7 (US41, SS26 rule 2, FS-RPL-2): what /replay shows when the link cannot be read — through the real
// decoder — in en and ja, with two ways out, and with no side effect: no hands.put, nothing new in storage.
//   E-SHR-CORRUPT      a damaged payload, or a fragment that is not a Checky Poker link
//   E-SHR-NEWER        a version this build does not know
//   E-SHR-UNSUPPORTED  this browser has no DecompressionStream('deflate-raw') (D-43-2: "update your browser")
// Plus: no fragment at all reads as damaged.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPLAY_KEY } from '../shell/boot';
import { realStorage, renderWithStorage } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import ReplayScreen from './ReplayScreen';

installDomShims();
const ROUTES = [{ path: '/replay', element: <ReplayScreen /> }];
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TEXT = {
  en: {
    'E-SHR-CORRUPT': ['This link is damaged', "Part of it may have been cut off when it was copied or sent, or it isn't a Checky Poker hand link. Ask for the link again."],
    'E-SHR-NEWER': ['This link was made with a newer version', 'Reload the page to update Checky Poker, then open the link again.'],
    'E-SHR-UNSUPPORTED': ["This browser can't open shared hands", "It's missing a feature Checky Poker needs to read the link. Update your browser, or open the link in another one."],
  },
  ja: {
    'E-SHR-CORRUPT': ['このリンクは壊れています', 'コピーや送信の途中で一部が切れたか、チェッキーポーカーのハンドリンクではない可能性があります。もう一度リンクをもらってください。'],
    'E-SHR-NEWER': ['新しいバージョンで作られたリンクです', 'ページを再読み込みしてチェッキーポーカーを更新し、もう一度開いてください。'],
    'E-SHR-UNSUPPORTED': ['このブラウザでは共有ハンドを開けません', 'リンクを読むための機能がこのブラウザにありません。ブラウザを更新するか、別のブラウザで開いてください。'],
  },
} as const;

const CASES = [
  ['E-SHR-CORRUPT', 'corrupt', '1.not-a-real-payload-at-all'],
  ['E-SHR-CORRUPT', 'corrupt', 'https://example.com/whatever'],
  ['E-SHR-NEWER', 'newer', '7.AAAA'],
  ['E-SHR-UNSUPPORTED', 'unsupported', '1.AAAA'],
] as const;

describe.each(['en', 'ja'] as const)('SH-03 (%s)', (lang) => {
  it.each(CASES)('%s from %s', async (code, id, fragment) => {
    if (code === 'E-SHR-UNSUPPORTED') vi.stubGlobal('DecompressionStream', undefined);
    sessionStorage.setItem(REPLAY_KEY, fragment);
    const { storage, local, session } = await realStorage();
    const put = vi.spyOn(storage.hands, 'put');
    const before = { count: await storage.hands.count(), local: local.length, session: session.length };
    renderWithStorage(ROUTES, '/replay', storage, lang);
    const shown = await screen.findByTestId(`SH-03.${id}`);
    expect(shown.querySelector('h1')?.textContent).toBe(TEXT[lang][code][0]);
    expect(shown.textContent).toContain(TEXT[lang][code][1]);
    expect(screen.getByTestId('SH-03.home').getAttribute('href')).toBe('/app');
    expect(screen.getByTestId('SH-03.practice').getAttribute('href')).toBe('/practice');
    expect(put).not.toHaveBeenCalled();
    expect({ count: await storage.hands.count(), local: local.length, session: session.length }).toEqual(before);
    expect(sessionStorage.getItem(REPLAY_KEY)).toBe(fragment); // nothing rewritten, no redirect
  });
});

it('no fragment captured at all: the damaged-link screen', async () => {
  const { storage } = await realStorage();
  renderWithStorage(ROUTES, '/replay', storage);
  expect(await screen.findByTestId('SH-03.corrupt')).toBeTruthy();
});
