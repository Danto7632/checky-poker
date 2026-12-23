// Story 4-3 AC-9 (SS26-AC1): every v1 share golden (Stephen's share/__golden__/v1 — read in place, no copy, AF-28)
// opens at /replay as a replay, never as a link error, and its last frame shows the decoded record's end stacks.
// A new version's goldens (v2…) get their own row here when they appear; old ones stay (decoders are kept forever).
// The landing demo files (public/demo/*.txt — read from disk in place, story 5-3 AC-6) are checked the same way: their
// expected record is the decoder's own output, so the check is "it replays to the end stacks it decodes to".
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { decodeShare } from '@/share';
import { REPLAY_KEY } from '../shell/boot';
import { formatChips } from '../table/format';
import { realStorage, renderWithStorage } from '../testing/review-fixtures';
import { readRepoFile } from '../testing/node-fs';
import { installDomShims } from '../testing/setup-dom';
import ReplayScreen from './ReplayScreen';

installDomShims();
const links = import.meta.glob<string>('../../share/__golden__/v1/*.txt', { eager: true, query: '?raw', import: 'default' });
const records = import.meta.glob<HandRecordV1>('../../share/__golden__/v1/*.expected.json', { eager: true, import: 'default' });
const CASES = Object.entries(links).map(([path, text]) => [path.split('/').at(-1)!, text.trim(), records[path.replace(/\.txt$/, '.expected.json')]] as const);
const DEMOS = ['en', 'ja'].map((lang) => [`public/demo/${lang}.txt`, readRepoFile(`frontend/public/demo/${lang}.txt`).trim()] as const);

beforeEach(() => {
  sessionStorage.clear();
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

describe('v1 share goldens replay', () => {
  it('the golden directory is there and every link has its decoded record', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(9);
    for (const [, , rec] of CASES) expect(rec).toBeDefined();
  });

  it.each(CASES)('%s', async (_, fragment, expected) => {
    sessionStorage.setItem(REPLAY_KEY, fragment);
    const { storage } = await realStorage();
    renderWithStorage([{ path: '/replay', element: <ReplayScreen /> }], '/replay', storage);
    expect(await screen.findByTestId('SH-02.badge')).toBeTruthy();
    expect(screen.queryByTestId('SH-03.corrupt')).toBeNull();
    const slider = screen.getByTestId('SH-02.progress') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: slider.max } });
    const labels = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label') ?? '');
    for (const { seat, stack } of expected!.endStacks) {
      const label = labels.find((l) => l.startsWith(`Seat ${seat + 1},`));
      expect(label, `seat ${seat}`).toContain(`, ${formatChips(stack, 'en')} chip`);
    }
  });
});

describe('landing demo files replay (story 5-3 AC-6, no copy — AF-28)', () => {
  it.each(DEMOS)('%s', async (_, fragment) => {
    const decoded = await decodeShare(fragment);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.record.me.seat).toBeNull(); // an arena hand: bots only, no person's name or hidden card (L10)
    sessionStorage.setItem(REPLAY_KEY, fragment);
    const { storage } = await realStorage();
    renderWithStorage([{ path: '/replay', element: <ReplayScreen /> }], '/replay', storage);
    expect(await screen.findByTestId('SH-02.badge')).toBeTruthy();
    expect(screen.queryByTestId('SH-03.corrupt')).toBeNull();
    const slider = screen.getByTestId('SH-02.progress') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: slider.max } });
    const labels = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label') ?? '');
    for (const { seat, stack } of decoded.record.endStacks) {
      const label = labels.find((l) => l.startsWith(`Seat ${seat + 1},`));
      expect(label, `seat ${seat}`).toContain(`, ${formatChips(stack, 'en')} chip`);
    }
  });
});
