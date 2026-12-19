// Story 4-3 AC-14 (MS-R3-3, SC7 — review · share · export/import): one flow over REAL modules — the practice client
// (session -> the dealer shell running in-process -> engine, rule bots) plays 3 hands and session's record sink stores
// them in the real storage (fake-indexeddb); then the screens: V-01 list -> V-02 review (numbers from a stub metrics
// function, coaching mocked — no LLM) -> Share (the real encoder) -> that link at /replay (the real decoder) -> S-02
// export -> delete everything -> import the exported file -> V-01 and V-02 again.
// Checked: every step ends without an error screen; the link replays to the original end stacks; after the import the
// list holds the same ids, each hand replays to the same last frame, and the import report says 3 added.
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BotSpec, RoomSettings, WorkerInbound } from '@checky/engine/protocol';
import { replayFrames, type HandRecordV1 } from '@checky/engine/record';
import { defaults } from '@/config';
import { createInProcessHostPort } from '@/host/testing';
import { createPracticeClient, type AppConfig, type PracticeTableClient } from '@/session';
import type { StorageApi } from '@/storage';
import HistoryRoute from '../history/HistoryRoute';
import { reviewId } from '../history/HistoryRoute';
import type { ReviewServices } from '../review/services';
import { DataSection } from '../settings/DataSection';
import { REPLAY_KEY } from '../shell/boot';
import ReplayScreen from '../share/ReplayScreen';
import { fakeAi } from '../testing/fake-ai';
import { realStorage, renderWithStorage } from '../testing/review-fixtures';
import { MC } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { formatChips } from '../table/format';

vi.mock('../review/load', () => ({
  loadReviewServices: (): Promise<ReviewServices> => Promise.resolve({ computeMetricsAt: () => Promise.resolve(MC), coach: vi.fn(() => Promise.resolve({ items: [], hiddenAll: false })), ai: fakeAi() }),
}));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  return { ...real, loadGameServices: () => Promise.resolve({ ai: { keys: { wipeAll: () => undefined } } }) };
});

installDomShims();

function xorshift(seed: number) {
  let x = seed >>> 0 || 1;
  return {
    nextUint32() {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      return x;
    },
  };
}
class InProcessWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  private readonly port = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: xorshift(20261218) });
  constructor() {
    this.port.onMessage((data) => this.onmessage?.({ data }));
  }
  postMessage(m: WorkerInbound): void {
    this.port.post(m);
  }
  terminate(): void {
    this.port.terminate();
  }
}

const SETTINGS: RoomSettings = { seatCount: 3, sb: 50, bb: 100, startStack: 10000, turnSeconds: 60, liveEquity: false, botChatter: false };
const BOTS: BotSpec[] = [
  { engine: 'rule', style: 'balanced', provider: null, model: null, label: 'Ada' },
  { engine: 'rule', style: 'aggressive', provider: null, model: null, label: 'Rex' },
];
const config: AppConfig = { defaults, APP_VERSION: 'test-sha', debugLog: vi.fn(), getE2EHooks: () => null };
// Node's setImmediate (fake-indexeddb schedules with it; it is not in the faked set). The frontend tsconfig has no Node
// types, hence the cast.
const realImmediate = (globalThis as unknown as { setImmediate: (cb: () => void) => void }).setImmediate;

/** Plays until `want` records are stored: check when I can, else call (so I make decisions every hand). */
async function playHands(storage: StorageApi, want: number): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const client: PracticeTableClient = createPracticeClient({ settings: SETTINGS, bots: BOTS, profile: { nickname: 'Mina', avatarSeed: 7, lang: 'en', updatedAt: '2026-12-18T00:00:00.000Z' }, deps: { hands: storage.hands, device: storage.device, config } });
  let acted = '';
  try {
    for (let i = 0; i < 6000; i += 1) {
      const v = client.getSnapshot().view;
      const key = `${v?.hand?.handId}:${v?.hand?.turnSeq}`;
      if (v?.me.legal && key !== acted) {
        acted = key;
        void client.act(v.me.legal.check ? { seat: v.me.seat!, type: 'check' } : { seat: v.me.seat!, type: 'call' });
      }
      await vi.advanceTimersByTimeAsync(250);
      if (i % 4 === 0) {
        await new Promise<void>((r) => realImmediate(r)); // let IndexedDB (not faked) finish the record writes
        if ((await storage.hands.count()) >= want) return;
      }
    }
    throw new Error('practice did not record enough hands');
  } finally {
    client.dispose();
    vi.useRealTimers();
  }
}

beforeAll(() => vi.stubGlobal('Worker', InProcessWorker));
afterAll(() => vi.unstubAllGlobals());
afterEach(cleanup);

const lastFrame = (r: HandRecordV1) => replayFrames(r).at(-1);

describe('SC7: review -> share -> replay -> export -> wipe -> import', () => {
  it('three practice hands make the whole trip unchanged', { timeout: 60_000 }, async () => {
    const { storage } = await realStorage();
    await playHands(storage, 3);
    const stored = (await storage.hands.list()).items.slice(0, 3);
    const ids = stored.map((i) => i.id);
    const records = (await Promise.all(ids.map((id) => storage.hands.get(id)))) as HandRecordV1[];
    expect(records.every((r) => r !== null && r.playedAt !== '' && r.mode === 'practice')).toBe(true);
    await waitFor(async () => expect(await storage.hands.count()).toBeGreaterThanOrEqual(3));
    const all = (await storage.hands.list()).items.map((i) => i.id);
    expect(all).toHaveLength(3); // the story's three practice hands

    // V-01 -> V-02
    window.matchMedia = ((q: string) => ({ matches: q.includes('1024'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => Promise.resolve()) } });
    const routes = [
      { path: '/history', element: <HistoryRoute /> },
      { path: '/replay', element: <ReplayScreen /> },
      { path: '/settings', element: <DataSection reload={vi.fn()} /> },
    ];
    const h = renderWithStorage(routes, '/history', storage);
    const rows = await screen.findAllByTestId(/^V-01\.row\d+$/);
    expect(rows.map((r) => r.getAttribute('data-hand-id'))).toEqual(all);
    const target = records[0]!;
    fireEvent.click(within(rows.find((r) => r.getAttribute('data-hand-id') === target.id)!).getByRole('link'));
    expect(reviewId(h.router.state.location.hash)).toBe(target.id);
    expect(await screen.findByTestId('V-02.calcGrid')).toBeTruthy();

    // Share (real encodeShare) -> the link at /replay (real decodeShare)
    fireEvent.click(screen.getByTestId('V-02.share'));
    const link = await screen.findByTestId('SH-01.link');
    await waitFor(() => expect((link as HTMLInputElement).value).toMatch(/\/replay#1\./));
    const url = (link as HTMLInputElement).value;
    expect(url.length).toBeLessThanOrEqual(defaults.DV15);
    sessionStorage.setItem(REPLAY_KEY, url.slice(url.indexOf('#') + 1));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await act(() => h.router.navigate('/replay'));
    expect(await screen.findByTestId('SH-02.badge')).toBeTruthy();
    const slider = screen.getByTestId('SH-02.progress') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: slider.max } });
    const labels = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label') ?? '');
    for (const { seat, stack } of target.endStacks) expect(labels.find((l) => l.startsWith(`Seat ${seat + 1},`))).toContain(`, ${formatChips(stack, 'en')} chip`);

    // S-02: export, delete everything, import the exported file
    let exported: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => ((exported = b), 'blob:sc7'));
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await act(() => h.router.navigate('/settings'));
    fireEvent.click(await screen.findByTestId('S-02.export'));
    await waitFor(() => expect(exported).not.toBeNull());
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    await act(async () => fireEvent.click(await screen.findByTestId('S-02.wipeConfirm')));
    await waitFor(async () => expect(await storage.hands.count()).toBe(0));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.change(screen.getByTestId('S-02.file'), { target: { files: [new File([exported!], 'checky-poker-export.json', { type: 'application/json' })] } });
    expect(await screen.findByText(`Hands imported: ${all.length}. Already in this browser and skipped: 0.`)).toBeTruthy();

    // V-01 and V-02 again: same ids, same last frames
    await act(() => h.router.navigate('/history'));
    await waitFor(() => expect(screen.getAllByTestId(/^V-01\.row\d+$/).map((r) => r.getAttribute('data-hand-id'))).toEqual(all));
    for (const r of records) expect(lastFrame((await storage.hands.get(r.id))!)).toEqual(lastFrame(r));
    await act(() => h.router.navigate(`/history#h=${encodeURIComponent(target.id)}`));
    expect(await screen.findByTestId('V-02.calcGrid')).toBeTruthy();
    expect(screen.queryByTestId('V-02.notFound')).toBeNull();
  });
});
