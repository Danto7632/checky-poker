// Story 4-3 AC-6 (US39, SS26 rules 1·5, MS-R3-2 the screen's part) and AC-8 (US40, SS26 rules 3·4, D-43-7·8):
// a REAL link (encodeShare of an engine-made record, then the real decodeShare) opened at /replay —
//   requests    none while watching: fetch / WebSocket / RTCPeerConnection / EventSource / XHR / sendBeacon all 0, and
//               the review services (the @/ai half) are not even loaded until "Get an AI verdict"
//   replay      badge "Shared hand · seen by Hero", the stage, controls, the bots' reveal panel; autoplay (reduced motion:
//               paused); a reload shows the same hand (cp.replay.v1 stays)
//   verdict     shown with or without a key when Hero decided; press -> Hero's first decision + its numbers; a key ->
//               one coach request with focus = Hero's decisions; no key -> the key link, numbers still there; an arena
//               link (no Hero) -> no verdict anywhere
//   save        hands.put of the decoder's record as is -> one "Shared with me" row, still one after saving again
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayFrames, type HandRecordV1 } from '@checky/engine/record';
import { decodeShare, encodeShare } from '@/share';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { frameOfAction, myDecisions } from '../review/record';
import type { ReviewServices } from '../review/services';
import { REPLAY_KEY } from '../shell/boot';
import { fakeAi } from '../testing/fake-ai';
import { networkSpies, realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { MC } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { Toaster } from '../ui/Toast';
import ReplayScreen from './ReplayScreen';

const review = vi.hoisted(() => ({ current: null as unknown, loads: 0 }));
vi.mock('../review/load', () => ({
  loadReviewServices: () => {
    review.loads += 1;
    return Promise.resolve(review.current);
  },
}));

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const ROUTES = [{ path: '/replay', element: <ReplayScreen /> }, { path: '/app', element: <p>home</p> }];

let reduce = true;
beforeEach(() => {
  review.loads = 0;
  reduce = true; // tests drive the frames themselves; one test turns autoplay on
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') ? reduce : false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  sessionStorage.clear();
});
afterEach(cleanup);

async function linkOf(record: HandRecordV1): Promise<string> {
  const { url } = await encodeShare(record, { origin: 'https://checkypoker.pages.dev' });
  return url.slice(url.indexOf('#') + 1);
}

function svc(keys: Record<string, string>): ReviewServices & { coach: ReturnType<typeof vi.fn>; computeMetricsAt: ReturnType<typeof vi.fn> } {
  return { computeMetricsAt: vi.fn(() => Promise.resolve(MC)), coach: vi.fn(() => Promise.resolve({ items: [], hiddenAll: false })), ai: fakeAi(keys) };
}

describe('watching a shared hand', () => {
  it('no request of any kind, no ai code loaded; badge, stage, controls, reveal panel; a reload shows it again', async () => {
    const record = R.botTalk();
    sessionStorage.setItem(REPLAY_KEY, await linkOf(record));
    const { storage } = await realStorage();
    const net = networkSpies(vi);
    try {
      const first = renderWithStorage(ROUTES, '/replay', storage);
      expect((await screen.findByTestId('SH-02.badge')).textContent).toBe('Shared hand · seen by Hero');
      expect(screen.getByTestId('V-02.stage')).toBeTruthy();
      expect(screen.getByTestId('SH-02.controls')).toBeTruthy();
      expect(screen.getByTestId('T-02.revealPanel')).toBeTruthy();
      expect(screen.queryByText(/Hand #/)).toBeNull(); // a shared record has no number (M43-04)
      fireEvent.click(screen.getByTestId('SH-02.next'));
      fireEvent.click(screen.getByTestId('SH-02.nextStreet'));
      expect(net.calls()).toBe(0);
      expect(review.loads).toBe(0);
      first.unmount();
      renderWithStorage(ROUTES, '/replay', storage);
      expect(await screen.findByTestId('SH-02.badge')).toBeTruthy();
      expect(sessionStorage.getItem(REPLAY_KEY)).not.toBeNull();
      expect(net.calls()).toBe(0);
    } finally {
      net.restore();
    }
  });

  it('autoplays from the start; with reduced motion it waits for Play', async () => {
    const record = R.practice(0);
    sessionStorage.setItem(REPLAY_KEY, await linkOf(record));
    const { storage } = await realStorage();
    reduce = false;
    const h = renderWithStorage(ROUTES, '/replay', storage);
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeTruthy();
    h.unmount();
    reduce = true;
    renderWithStorage(ROUTES, '/replay', storage);
    expect(await screen.findByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByTestId('V-02.stage').getAttribute('data-frame')).toBe('0');
  });

  it('ReplayEndCta: Play with friends -> /app, Practice -> /practice', async () => {
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.practice(0)));
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    await screen.findByTestId('SH-02.endCta');
    expect(screen.getByTestId('SH-02.friends').getAttribute('href')).toBe('/app');
    expect(screen.getByTestId('SH-02.practice').getAttribute('href')).toBe('/practice');
  });

  // w5-r3-design-pre §12.1 ⑥: the TopBar "Play with friends" goes to H-01 (FS-RPL-6) and is >= 44 px to press — 36 px
  // drawn (min-h-9) plus a positioned ::before 6 px above and below. The ::before starts inside the 1 px border, so
  // 4 px (Button sm's) made 42 in Chrome; 6 px makes 46 (real-Chrome elementFromPoint in frontend.md §28.5).
  it('TopBar "Play with friends" -> /app, with a >= 44 px hit extension', async () => {
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.practice(0)));
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    const top = await screen.findByTestId('SH-02.topFriends');
    expect(top.getAttribute('href')).toBe('/app');
    expect(top.textContent).toBe('Play with friends');
    expect(top.className.split(/\s+/)).toEqual(expect.arrayContaining(['relative', 'min-h-9', 'border', 'before:absolute', 'before:inset-x-0', 'before:-inset-y-1.5']));
  });
});

describe('Get an AI verdict (D-43-8, US40)', () => {
  it('no key: shown anyway; press -> Hero\'s first decision, the numbers, and the key link', async () => {
    const record = R.practice(1);
    const link = await linkOf(record);
    const decoded = await decodeShare(link);
    if (!decoded.ok) throw new Error('decode');
    const frames = replayFrames(decoded.record);
    const hero = myDecisions(decoded.record);
    sessionStorage.setItem(REPLAY_KEY, link);
    review.current = svc({});
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    fireEvent.click(await screen.findByTestId('SH-02.verdict'));
    await waitFor(() => expect(screen.getByTestId('V-02.stage').getAttribute('data-frame')).toBe(String(frameOfAction(frames, hero[0]!.i))));
    expect(review.loads).toBe(1);
    expect(screen.getByRole('heading', { name: /^Hero's decision: / })).toBeTruthy();
    expect(await screen.findByTestId('SH-02.calcGrid')).toBeTruthy();
    expect(screen.getByTestId('SH-02.coachNoKey').textContent).toBe('Add an AI key to get explanations.');
    expect((review.current as ReturnType<typeof svc>).coach).not.toHaveBeenCalled();
  });

  it('a key: one coach request for Hero\'s decisions only (the end CTA button does the same)', async () => {
    const record = R.practice(1);
    const link = await linkOf(record);
    const decoded = await decodeShare(link);
    if (!decoded.ok) throw new Error('decode');
    sessionStorage.setItem(REPLAY_KEY, link);
    const s = svc({ anthropic: 'sk-ant-TEST-bbbbbbbbbbbb' });
    review.current = s;
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    fireEvent.click(await screen.findByTestId('SH-02.verdictEnd'));
    await waitFor(() => expect(s.coach).toHaveBeenCalledTimes(1));
    expect(s.coach.mock.calls[0]![1]).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5', lang: 'en', focus: myDecisions(decoded.record).map((a) => a.i) });
    expect(s.computeMetricsAt).toHaveBeenCalled();
  });

  it('an arena hand (no Hero): no verdict button, no DecisionPanel', async () => {
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.arena()));
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    await screen.findByTestId('SH-02.endCta');
    expect(screen.queryByTestId('SH-02.verdict')).toBeNull();
    expect(screen.queryByTestId('SH-02.verdictEnd')).toBeNull();
    expect(screen.queryByTestId('SH-02.decisionPanel')).toBeNull();
  });
});

describe('Save to my history (D-43-7)', () => {
  it('puts the decoder record unchanged; one "Shared with me" row even after saving the same link twice', async () => {
    const link = await linkOf(R.practice(2));
    const decoded = await decodeShare(link);
    if (!decoded.ok) throw new Error('decode');
    sessionStorage.setItem(REPLAY_KEY, link);
    const { storage } = await realStorage();
    const put = vi.spyOn(storage.hands, 'put');
    const first = renderWithStorage(ROUTES, '/replay', storage);
    const save = await screen.findByTestId('SH-02.save');
    await act(async () => fireEvent.click(save));
    await waitFor(() => expect(screen.getByTestId('SH-02.save').textContent).toBe('Saved to your history'));
    expect(screen.getByTestId('SH-02.save').getAttribute('aria-disabled')).toBe('true');
    const saved = put.mock.calls[0]![0];
    expect({ ...saved, shared: { ...saved.shared!, importedAt: 'x' }, playedAt: 'x' }).toEqual({ ...decoded.record, shared: { ...decoded.record.shared!, importedAt: 'x' }, playedAt: 'x' });
    expect(saved.id.startsWith('shared:')).toBe(true);
    first.unmount();
    renderWithStorage(ROUTES, '/replay', storage);
    const again = await screen.findByTestId('SH-02.save');
    await act(async () => fireEvent.click(again));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    const list = await storage.hands.list({ mode: 'shared' });
    expect(list.items.map((i) => i.id)).toEqual([saved.id]);
  });

  // Thomas 4-3 m-4 N21: "a refused write says why in a toast"; the button stays to try again.
  it('storage refuses the write (E-STO-QUOTA): the toast with its sentence; "Save to my history" stays', async () => {
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.practice(2)));
    const { storage } = await realStorage();
    vi.spyOn(storage.hands, 'put').mockRejectedValueOnce(Object.assign(new Error('quota'), { code: 'E-STO-QUOTA' }));
    renderWithStorage(ROUTES, '/replay', storage, 'en', <Toaster />);
    const save = await screen.findByTestId('SH-02.save');
    await act(async () => fireEvent.click(save));
    await waitFor(() => expect([...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent)).toEqual(['Storage is full. Export your history, then free up browser storage.']));
    expect(screen.getByTestId('SH-02.save').textContent).toBe('Save to my history');
    expect(await storage.hands.count()).toBe(0);
  });
});

// Thomas 4-3 m-4 T6: "a new link pasted into this tab … replaces it" — boot.ts moves the new fragment into
// cp.replay.v1 on hashchange; the screen reads it again and shows that hand.
describe('a second link in the same tab', () => {
  it('hashchange with a new cp.replay.v1: the new hand replaces the old one', async () => {
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.arena()));
    const { storage } = await realStorage();
    renderWithStorage(ROUTES, '/replay', storage);
    await screen.findByTestId('SH-02.endCta');
    expect(screen.queryByTestId('SH-02.verdict')).toBeNull(); // an arena hand has no Hero
    sessionStorage.setItem(REPLAY_KEY, await linkOf(R.practice(0)));
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')));
    expect(await screen.findByTestId('SH-02.verdict')).toBeTruthy();
  });
});
