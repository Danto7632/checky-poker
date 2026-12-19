// V-02 hand review — the R3 closing round (lead R3-L14 / R3-L15):
//   timeline   the folded summary is the fixed "All actions" (replay.timeline, en / ja) — not "Action i of n" — and it
//              does not change while the frame moves (w5-r3-design-pre §12.1 ②)
//   star       an action-named button: "Add to favorites" <-> "Remove from favorites", no aria-pressed (§12.1 ⑤)
//   1024       crossing the breakpoint (a tablet turned) keeps the decision column mounted: a coaching on screen stays,
//              one being asked stays "loading" and lands — no "Explain with …" again, no second paid call (Thomas m-1)
//   shared     a hand shared TO me names the decision as Hero's (replay.decision) and has no "You didn't act" line
//              (Thomas m-2); my own records keep "Your decision"
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { decodeShare, encodeShare } from '@/share';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import HistoryRoute from '../history/HistoryRoute';
import { fakeAi } from '../testing/fake-ai';
import { realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { MC } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { myDecisions } from './record';
import type { CoachResult, ReviewServices } from './services';

const review = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./load', () => ({ loadReviewServices: () => Promise.resolve(review.current) }));

installDomShims();
afterEach(cleanup);
const R = recordSet(() => practiceRecords(60, 'andrew-r3c'), () => regressionRecords('andrew-r3c'));
const ROUTES = [{ path: '/history', element: <HistoryRoute /> }];

// A matchMedia whose (min-width: 1024px) answer the test flips, telling the subscribers like a real rotation does.
let wide = true;
const listeners = new Set<() => void>();
beforeEach(() => {
  wide = true;
  listeners.clear();
  window.matchMedia = ((q: string) => ({
    get matches() {
      return q.includes('1024') ? wide : false;
    },
    media: q,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia;
});
const flip = async (to: boolean) => {
  wide = to;
  act(() => listeners.forEach((cb) => cb()));
  await act(async () => undefined);
};

function services(coach: (r: HandRecordV1) => Promise<CoachResult>): ReviewServices & { coach: ReturnType<typeof vi.fn> } {
  return { computeMetricsAt: () => Promise.resolve(MC), coach: vi.fn(coach), ai: fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' }) };
}

async function open(rec: HandRecordV1, lang: 'en' | 'ja' = 'en') {
  const { storage } = await realStorage();
  await storage.hands.put(rec);
  renderWithStorage(ROUTES, `/history#h=${encodeURIComponent(rec.id)}`, storage, lang);
  await screen.findByTestId('V-02.stage');
  return storage;
}

async function sharedCopy(rec: HandRecordV1): Promise<HandRecordV1> {
  const { url } = await encodeShare(rec, { origin: 'https://checkypoker.pages.dev' });
  const dec = await decodeShare(url.slice(url.indexOf('#') + 1));
  if (!dec.ok) throw new Error(`decode ${dec.code}`);
  return dec.record;
}

describe('timeline title (design-pre §12.1 ②)', () => {
  it.each([
    ['en', 'All actions'],
    ['ja', 'すべてのアクション'],
  ] as const)('%s: the summary is "%s" and stays so while the replay moves', async (lang, title) => {
    review.current = services(() => new Promise(() => undefined));
    await open(R.practice(0), lang);
    const summary = () => within(screen.getByTestId('V-02.timeline')).getByText(title);
    expect(summary().tagName).toBe('SUMMARY');
    fireEvent.click(screen.getByTestId('V-02.next'));
    fireEvent.click(screen.getByTestId('V-02.nextStreet'));
    expect(summary().textContent).toBe(title);
    expect(screen.getByTestId('V-02.timeline').querySelector('summary')!.textContent).toBe(title);
  });
});

describe('favourite star (design-pre §12.1 ⑤)', () => {
  it('no aria-pressed; the name says what a press does and flips with it', async () => {
    review.current = services(() => new Promise(() => undefined));
    const storage = await open(R.practice(0));
    const star = await screen.findByRole('button', { name: 'Add to favorites' });
    expect(star.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(star);
    const after = screen.getByRole('button', { name: 'Remove from favorites' });
    expect(after.hasAttribute('aria-pressed')).toBe(false);
    await waitFor(async () => expect((await storage.hands.list({ favorite: true })).items).toHaveLength(1));
  });

  // Thomas 4-3 m-4 T8: "rolls back if storage refuses".
  it('a star storage refuses goes back to "Add to favorites"', async () => {
    review.current = services(() => new Promise(() => undefined));
    const storage = await open(R.practice(0));
    vi.spyOn(storage.hands, 'setFavorite').mockRejectedValueOnce(new Error('refused'));
    fireEvent.click(await screen.findByRole('button', { name: 'Add to favorites' }));
    expect(screen.getByRole('button', { name: 'Remove from favorites' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Add to favorites' })).toBeTruthy();
  });
});

describe('crossing 1024 keeps the coaching (Thomas m-1, US34 AC5)', () => {
  it('a coaching on screen stays after the layout flips both ways; no "Explain with GPT", no second call', async () => {
    const rec = R.practice(0);
    const s = services(() => Promise.resolve({ items: [{ actionIndex: myDecisions(rec)[0]!.i, text: 'Calling was fine.', filtered: 0 }], hiddenAll: false }));
    review.current = s;
    const storage = await open(rec);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain with GPT' }));
    await screen.findByText('Calling was fine.');
    await waitFor(async () => expect((await storage.hands.get(rec.id))?.coaching?.items).toHaveLength(1));
    await flip(false);
    expect(screen.getByText('Calling was fine.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Explain with GPT' })).toBeNull();
    await flip(true);
    expect(screen.getByText('Calling was fine.')).toBeTruthy();
    expect(s.coach).toHaveBeenCalledTimes(1);
  });

  it('a request still running when the layout flips stays "loading" and lands; one call', async () => {
    const rec = R.practice(0);
    let answer: (r: CoachResult) => void = () => undefined;
    const s = services(() => new Promise<CoachResult>((ok) => (answer = ok)));
    review.current = s;
    await open(rec);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain with GPT' }));
    expect(screen.getByTestId('V-02.coachLoading')).toBeTruthy();
    await flip(false);
    expect(screen.getByTestId('V-02.coachLoading')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Explain with GPT' })).toBeNull();
    await act(async () => answer({ items: [{ actionIndex: myDecisions(rec)[0]!.i, text: 'Folding was fine.', filtered: 0 }], hiddenAll: false }));
    expect(await screen.findByText('Folding was fine.')).toBeTruthy();
    expect(s.coach).toHaveBeenCalledTimes(1);
  });

  it('below 1024 the order is still stage -> controls -> decision -> timeline (one column)', async () => {
    wide = false;
    review.current = services(() => new Promise(() => undefined));
    await open(R.practice(0));
    const order = ['V-02.stage', 'V-02.controls', 'V-02.decisionPanel', 'V-02.timeline'].map((id) => screen.getByTestId(id));
    for (let k = 1; k < order.length; k += 1) expect(order[k - 1]!.compareDocumentPosition(order[k]!) & Node.DOCUMENT_POSITION_FOLLOWING, `${k}`).toBeTruthy();
  });
});

describe('a hand shared to me (Thomas m-2)', () => {
  it('the decision is "Hero\'s decision: …", never "Your decision"', async () => {
    review.current = services(() => new Promise(() => undefined));
    const shared = await sharedCopy(R.practice(1));
    expect(shared.mode).toBe('shared');
    expect(myDecisions(shared).length).toBeGreaterThan(0);
    await open(shared);
    const heading = (await screen.findByTestId('V-02.decisionPanel')).querySelector('h2')!.textContent!;
    expect(heading).toMatch(/^Hero's decision: /);
    expect(document.body.textContent).not.toContain('Your decision');
  });

  it('a shared arena hand (no Hero): no "You didn\'t act" line; the bots\' panel only', async () => {
    review.current = services(() => new Promise(() => undefined));
    const shared = await sharedCopy(R.arena());
    await open(shared);
    expect(await screen.findByTestId('T-02.revealPanel')).toBeTruthy();
    expect(screen.queryByTestId('V-02.noDecision')).toBeNull();
    expect(document.body.textContent).not.toContain("You didn't act");
  });

  it('my own records keep "Your decision" and "You didn\'t act in this hand."', async () => {
    review.current = services(() => new Promise(() => undefined));
    await open(R.practice(0));
    expect((await screen.findByTestId('V-02.decisionPanel')).querySelector('h2')!.textContent).toMatch(/^Your decision: /);
    cleanup();
    await open(R.arena());
    expect((await screen.findByTestId('V-02.noDecision')).textContent).toBe("You didn't act in this hand.");
  });
});
