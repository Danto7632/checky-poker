// Story 4-3 AC-1 (US31 AC1 carry-over · AC2 · AC3, FS-HIS-1·5): V-01 on the REAL storage (fake-indexeddb) with 120 real
// records — newest first in 50-row pages, the five filters + All mapped to hands.list queries, the star on one row,
// every empty state, the storage banners (F-JN-S1 (b) included) and no network request while the list is open.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { resetGateStorageWarnForTest, markGateStorageWarn } from '../home/StorageBanner';
import { renderRoutes } from '../testing/render';
import { asShared, networkSpies, realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import HistoryRoute from './HistoryRoute';

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const ROUTES = [{ path: '/history', element: <HistoryRoute /> }, { path: '/practice', element: <p>practice</p> }];

// The list's end comes into view on demand: a stand-in IntersectionObserver the test fires.
let observers: { cb: IntersectionObserverCallback; el: Element | null }[] = [];
class FakeIO {
  constructor(public cb: IntersectionObserverCallback) {
    observers.push({ cb, el: null });
  }
  observe(el: Element) {
    observers.at(-1)!.el = el;
  }
  disconnect() {
    observers = observers.filter((o) => o.cb !== this.cb);
  }
  unobserve() {}
  takeRecords() {
    return [];
  }
}
const scrollToEnd = () => act(() => observers.forEach((o) => o.cb([{ isIntersecting: true, target: o.el } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)));

const saved = globalThis.IntersectionObserver;
beforeEach(() => {
  observers = [];
  globalThis.IntersectionObserver = FakeIO as unknown as typeof IntersectionObserver;
  resetGateStorageWarnForTest();
});
afterEach(cleanup);
afterAll(() => {
  globalThis.IntersectionObserver = saved;
});

const rowIds = () => screen.queryAllByTestId(/^V-01\.row\d+$/).map((r) => r.getAttribute('data-hand-id'));

async function seeded(count: number) {
  const real = await realStorage();
  const recs = R.many(count, T0);
  // Shared hands are what the decoder makes (mode 'shared', no number) — five of them, newest of all.
  const shared = recs.slice(0, 5).map((r, k) => asShared(r, new Date(T0 + (count + k) * 60_000).toISOString()));
  for (const r of [...recs, ...shared]) await real.storage.hands.put(r);
  return { ...real, recs, shared };
}

describe('V-01 list on the real storage', () => {
  it('120 + 5 shared hands: newest first, 50 a page, the next page when the end shows, no request', async () => {
    const { storage, recs, shared } = await seeded(120);
    const net = networkSpies(vi);
    try {
      renderWithStorage(ROUTES, '/history', storage);
      await screen.findAllByTestId(/^V-01\.row\d+$/);
      const all = [...shared].reverse().concat([...recs].reverse()).map((r) => r.id);
      expect(rowIds()).toEqual(all.slice(0, 50));
      scrollToEnd();
      expect(screen.getByText('Loading more…')).toBeTruthy();
      await waitFor(() => expect(rowIds()).toHaveLength(100));
      scrollToEnd();
      await waitFor(() => expect(rowIds()).toHaveLength(125));
      expect(rowIds()).toEqual(all);
      expect(screen.queryByText('Loading more…')).toBeNull();
      expect(net.calls()).toBe(0);
    } finally {
      net.restore();
    }
  });

  it('filters map to hands.list queries and show only that mode; Favorites after a star', async () => {
    const { storage, recs } = await seeded(60);
    const list = vi.spyOn(storage.hands, 'list');
    renderWithStorage(ROUTES, '/history', storage);
    await screen.findAllByTestId(/^V-01\.row\d+$/);
    const modeOf = new Map([...recs.map((r) => [r.id, r.mode] as const)]);
    for (const [chip, query, mode] of [
      ['V-01.filterPractice', { mode: 'practice' }, 'practice'],
      ['V-01.filterFriend', { mode: 'friend' }, 'friend'],
      ['V-01.filterArena', { mode: 'arena' }, 'arena'],
      ['V-01.filterShared', { mode: 'shared' }, 'shared'],
    ] as const) {
      fireEvent.click(screen.getByTestId(chip));
      await waitFor(() => expect(list).toHaveBeenLastCalledWith({ ...query, limit: 50 }));
      await waitFor(() => expect(rowIds().length).toBeGreaterThan(0));
      for (const id of rowIds()) expect(id!.startsWith('shared:') ? 'shared' : modeOf.get(id!)).toBe(mode);
    }
    // Star the newest practice hand from the All list; only that row changes, storage gets one call.
    fireEvent.click(screen.getByTestId('V-01.filterAll'));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 50 }));
    const fav = vi.spyOn(storage.hands, 'setFavorite');
    const first = (await screen.findAllByTestId(/^V-01\.row\d+$/))[0]!;
    fireEvent.click(within(first.parentElement!).getByTestId(`${first.getAttribute('data-testid')!}Fav`));
    expect(fav).toHaveBeenCalledTimes(1);
    expect(fav).toHaveBeenCalledWith(first.getAttribute('data-hand-id'), true);
    // design-pre §12.1 ⑤: an action-named button — the name flips add <-> remove and there is no aria-pressed.
    const star = within(first.parentElement!).getByRole('button', { name: 'Remove from favorites' });
    expect(star.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(screen.getByTestId('V-01.filterFav'));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ favorite: true, limit: 50 }));
    await waitFor(() => expect(rowIds()).toEqual([first.getAttribute('data-hand-id')]));
  });

  // Thomas 4-3 m-4 T2: a page that arrives after the filter changed again is dropped (the request token).
  it('a slow first page that lands after another filter was chosen does not replace that filter\'s rows', async () => {
    const { storage, shared } = await seeded(8);
    const real = storage.hands.list.bind(storage.hands);
    // The held "All" page: release() reads it for real and hands it over, resolving once it has been delivered.
    let release: () => Promise<void> = () => Promise.resolve();
    const list = vi.spyOn(storage.hands, 'list').mockImplementationOnce(
      (q) =>
        new Promise((ok) => {
          release = async () => ok(await real(q));
        }),
    );
    renderWithStorage(ROUTES, '/history', storage);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1)); // "All", held
    fireEvent.click(screen.getByTestId('V-01.filterShared'));
    await waitFor(() => expect(rowIds().length).toBe(shared.length));
    await act(async () => {
      await release();
      await new Promise((ok) => setTimeout(ok, 0));
    });
    expect(rowIds().every((id) => id!.startsWith('shared:'))).toBe(true);
    expect(rowIds().length).toBe(shared.length);
  });

  // Thomas 4-3 m-4 T7: "rolls back if storage refuses".
  it('a star storage refuses goes back to "Add to favorites"', async () => {
    const { storage } = await seeded(2);
    vi.spyOn(storage.hands, 'setFavorite').mockRejectedValueOnce(new Error('refused'));
    renderWithStorage(ROUTES, '/history', storage);
    const first = (await screen.findAllByTestId(/^V-01\.row\d+$/))[0]!;
    fireEvent.click(within(first.parentElement!).getByRole('button', { name: 'Add to favorites' }));
    expect(within(first.parentElement!).getByRole('button', { name: 'Remove from favorites' })).toBeTruthy(); // at once
    expect(await within(first.parentElement!).findByRole('button', { name: 'Add to favorites' })).toBeTruthy();
  });

  it('a row opens V-02 at /history#h=<id>', async () => {
    const { storage, recs } = await seeded(3);
    const h = renderWithStorage(ROUTES, '/history', storage);
    const rows = await screen.findAllByTestId(/^V-01\.row\d+$/);
    const newestMine = recs.at(-1)!;
    fireEvent.click(within(rows.find((r) => r.getAttribute('data-hand-id') === newestMine.id)!).getByRole('link'));
    await waitFor(() => expect(h.router.state.location.hash).toBe(`#h=${encodeURIComponent(newestMine.id)}`));
    await screen.findByTestId('V-02.header');
  });
});

describe('V-01 empty states (D-43-6)', () => {
  it('nothing stored: "No hands yet" + Practice a hand -> /practice', async () => {
    const { storage } = await realStorage();
    const h = renderWithStorage(ROUTES, '/history', storage);
    expect(await screen.findByText('No hands yet')).toBeTruthy();
    expect(screen.getByText('Hands you play are saved here, in this browser only.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('V-01.emptyCta'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/practice'));
  });

  it.each([
    ['en', 'V-01.filterShared', 'No shared hands yet', 'Show all hands'],
    ['en', 'V-01.filterFav', 'No favorite hands yet', 'Show all hands'],
    ['ja', 'V-01.filterShared', '共有されたハンドはまだありません', 'すべてのハンドを見る'],
    ['ja', 'V-01.filterFav', 'お気に入りのハンドはまだありません', 'すべてのハンドを見る'],
  ] as const)('%s %s with no rows -> its own sentence + Show all hands', async (lang, chip, title, cta) => {
    const { storage } = await realStorage();
    for (const r of R.many(2, T0).filter((x) => x.mode !== 'shared')) await storage.hands.put(r);
    renderWithStorage(ROUTES, '/history', storage, lang);
    await screen.findAllByTestId(/^V-01\.row\d+$/);
    fireEvent.click(screen.getByTestId(chip));
    expect(await screen.findByText(title)).toBeTruthy();
    if (chip === 'V-01.filterFav') expect(screen.getByText(lang === 'en' ? 'Star a hand in Review to keep it here.' : 'ふり返り画面で★を付けるとここに表示されます。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: cta }));
    await waitFor(() => expect(rowIds()).toHaveLength(2));
  });
});

describe('V-01 storage banner (E-STO-* surface banner; F-JN-S1 (b))', () => {
  it.each(['E-STO-QUOTA', 'E-STO-BLOCKED'] as const)('%s -> the banner above the list', async (code) => {
    const h = renderRoutes(ROUTES, '/history');
    act(() => h.storage.setIssue(code));
    expect((await screen.findByTestId('V-01.storageBanner')).textContent).toContain(code === 'E-STO-QUOTA' ? 'Storage is full.' : 'An older Checky Poker tab is open.');
  });

  it('E-STO-UNAVAILABLE in a tab that did NOT show the G-01 warning -> one banner', async () => {
    const h = renderRoutes(ROUTES, '/history');
    act(() => h.storage.setIssue('E-STO-UNAVAILABLE'));
    expect((await screen.findByTestId('V-01.storageBanner')).textContent).toContain("hands won't be kept");
  });

  it('E-STO-UNAVAILABLE after G-01 showed gate.storageWarn in this tab -> no second banner (V-01 and H-01)', async () => {
    markGateStorageWarn();
    const h = renderRoutes(ROUTES, '/history');
    act(() => h.storage.setIssue('E-STO-UNAVAILABLE'));
    await screen.findByText('History', { selector: 'h1' });
    expect(screen.queryByTestId('V-01.storageBanner')).toBeNull();
    act(() => h.storage.setIssue('E-STO-QUOTA'));
    expect(await screen.findByTestId('V-01.storageBanner')).toBeTruthy(); // another cause still shows
  });
});
