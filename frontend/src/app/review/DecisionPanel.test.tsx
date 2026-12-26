// Story 4-3 AC-3 (US33, FS-HIS-3) and the V-02 screen around it (AC-2 opening point, AC-5 entry rule):
//   CalcGrid      exact -> value only, no badge · mc -> "≈" + "Estimate ±2.4%" (hw 0.0237 rounded up) + samples tooltip ·
//                 hw null -> "Estimate" · SPR null -> "Not shown before the flop" · "vs 1 random hand" (O-2)
//   VerdictTag    call_ok good · call_short critical · null -> "No verdict on bets or raises", no tag (w5-r4-design-pre §3.6)
//   numbers       computeMetricsAt once per decision, memoized when the user comes back; AbortError (superseded) is
//                 not an error; any other rejection hides the numbers (lead R0 S-m2)
//   V-02          opens paused on my first decision; arena record -> "You didn't act in this hand." + bot reveals;
//                 numbered / shared header (D-43-4); no Share on a shared record (M17S-19 ①); unknown id -> not found
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisionMetrics } from '@checky/analysis';
import { replayFrames, type HandRecordV1 } from '@checky/engine/record';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import HistoryRoute from '../history/HistoryRoute';
import { fakeAi } from '../testing/fake-ai';
import { renderI18n, renderRoutes, servicesWith } from '../testing/render';
import { asShared, recordSet } from '../testing/review-fixtures';
import { EXACT, MC } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';
import { CalcGrid } from './CalcGrid';
import { DecisionPanel } from './DecisionPanel';
import { frameOfAction, myDecisions } from './record';
import type { ReviewServices } from './services';

const review = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('./load', () => ({ loadReviewServices: () => Promise.resolve(review.current) }));

installDomShims();
afterEach(cleanup);
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));

const HW_NULL: DecisionMetrics = { ...MC, equity: { ...MC.equity, halfWidth95: null, samples: null } };

describe('CalcGrid (ui-spec §0.5, components.md 8)', () => {
  it('mc: "≈24.1%" + "Estimate ±2.4%" + samples tooltip trigger, read as one hidden sentence', () => {
    renderI18n(<CalcGrid metrics={MC} testId="V-02.calcGrid" />);
    expect(screen.getByTestId('V-02.calcGridWin').textContent).toBe('≈24.1%');
    expect(screen.getByTestId('V-02.calcGridWinBadge').textContent).toBe('Estimate ±2.4%');
    expect(screen.getByTestId('V-02.calcGridWinTip')).toBeTruthy();
    expect(screen.getByText('Win chance about 24.1 percent, estimate, usually within 2.4 points')).toBeTruthy();
    expect(screen.getByTestId('V-02.calcGridBasis').textContent).toBe('vs 3 random hands');
    expect(screen.getByText('2.5 : 1')).toBeTruthy();
    expect(screen.getByText('28.6%')).toBeTruthy();
    expect(screen.getByText('Not shown before the flop')).toBeTruthy();
    expect(screen.getByText('in position')).toBeTruthy();
  });

  it('exact: the value only — no badge, no tooltip, no "≈" (T2-005)', () => {
    renderI18n(<CalcGrid metrics={EXACT} testId="V-02.calcGrid" />);
    expect(screen.getByTestId('V-02.calcGridWin').textContent).toBe('41.2%');
    expect(screen.queryByTestId('V-02.calcGridWinBadge')).toBeNull();
    expect(screen.queryByTestId('V-02.calcGridWinTip')).toBeNull();
    expect(screen.getByTestId('V-02.calcGrid').textContent).not.toContain('≈');
  });

  it('hw null: "Estimate" without a margin and no tooltip; heads-up reads "vs 1 random hand" (en singular, O-2)', () => {
    renderI18n(<CalcGrid metrics={{ ...HW_NULL, equity: { ...HW_NULL.equity, opponents: 1 }, spr: 3.25, potOdds: null, requiredEquity: null }} testId="V-02.calcGrid" />);
    expect(screen.getByTestId('V-02.calcGridWinBadge').textContent).toBe('Estimate');
    expect(screen.queryByTestId('V-02.calcGridWinTip')).toBeNull();
    expect(screen.getByTestId('V-02.calcGridBasis').textContent).toBe('vs 1 random hand');
    expect(screen.queryByText('Pot odds')).toBeNull();
    expect(screen.getByText('3.3')).toBeTruthy();
  });

  it('ja: 「約」-free value with ≈, ja estimate badge, ja basis', () => {
    renderI18n(<CalcGrid metrics={MC} testId="V-02.calcGrid" />, 'ja');
    expect(screen.getByTestId('V-02.calcGridBasis').textContent).toBe('ランダムな3つの手札に対して');
    expect(screen.getByText('プリフロップでは表示しません')).toBeTruthy();
  });

  it('loading -> skeleton; hidden -> nothing', () => {
    const { rerender } = renderI18n(<CalcGrid metrics={null} testId="V-02.calcGrid" />);
    expect(screen.getByTestId('V-02.calcGridLoading')).toBeTruthy();
    rerender(<CalcGrid metrics="hidden" testId="V-02.calcGrid" />);
    expect(screen.queryByTestId('V-02.calcGridLoading')).toBeNull();
    expect(screen.queryByTestId('V-02.calcGrid')).toBeNull();
  });
});

describe('DecisionPanel', () => {
  const record = R.practice(0);
  const decision = myDecisions(record)[0]!;

  it.each([
    [{ ...MC, verdict: 'call_ok' as const }, 'Mathematically worth calling', 'good'],
    [{ ...MC, verdict: 'call_short' as const }, 'Mathematically short', 'critical'],
  ])('verdict tag %#', async (m, text, tone) => {
    // A fresh record object per case: the panel memoizes numbers per record (WeakMap).
    renderI18n(<DecisionPanel record={{ ...record }} decision={decision} heading="review.decision" compute={() => Promise.resolve(m)} screen="V-02" />);
    const tag = await screen.findByTestId('V-02.verdict');
    expect(tag.textContent).toBe(text);
    expect(tag.className).toContain(`text-${tone}`);
  });

  it('verdict null: "No verdict on bets or raises" as text, no tag; How is this calculated? names the opponents', async () => {
    const r = { ...record, id: `${record.id}-null` };
    renderI18n(<DecisionPanel record={r} decision={decision} heading="review.decision" compute={() => Promise.resolve(MC)} screen="V-02" />);
    expect((await screen.findByTestId('V-02.verdict')).tagName).toBe('P');
    expect(screen.getByText('No verdict on bets or raises')).toBeTruthy();
    fireEvent.click(screen.getByText('How is this calculated?'));
    expect(screen.getByTestId('V-02.calcHow').textContent).toContain('your cards against 3 random hands');
  });

  it('title: "Your decision: <action> on the <street>" (V-02) / "Hero\'s decision: …" (SH-02)', async () => {
    const r = { ...record, id: `${record.id}-title` };
    const { unmount } = renderI18n(<DecisionPanel record={r} decision={decision} heading="review.decision" compute={null} screen="V-02" />);
    expect(screen.getByRole('heading').textContent).toMatch(/^Your decision: .+ on the (preflop|flop|turn|river)$/);
    unmount();
    renderI18n(<DecisionPanel record={r} decision={decision} heading="replay.decision" compute={null} screen="SH-02" />);
    expect(screen.getByRole('heading').textContent).toMatch(/^Hero's decision: /);
  });

  it('AbortError (superseded) keeps the skeleton; Error("metrics reply malformed") hides the numbers', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const r1 = { ...record, id: `${record.id}-abort` };
    const { unmount } = renderI18n(<DecisionPanel record={r1} decision={decision} heading="review.decision" compute={() => Promise.reject(abort)} screen="V-02" />);
    await act(async () => undefined);
    expect(screen.getByTestId('V-02.calcGridLoading')).toBeTruthy();
    unmount();
    const r2 = { ...record, id: `${record.id}-bad` };
    renderI18n(<DecisionPanel record={r2} decision={decision} heading="review.decision" compute={() => Promise.reject(new Error('metrics reply malformed'))} screen="V-02" />);
    await waitFor(() => expect(screen.queryByTestId('V-02.calcGridLoading')).toBeNull());
    expect(screen.queryByTestId('V-02.calcGrid')).toBeNull();
    expect(screen.queryByTestId('V-02.verdict')).toBeNull();
  });
});

function services(compute: ReviewServices['computeMetricsAt']): ReviewServices {
  return { computeMetricsAt: compute, coach: vi.fn(() => Promise.resolve({ items: [], hiddenAll: false })), ai: fakeAi() };
}

async function openReview(record: HandRecordV1, lang: 'en' | 'ja' = 'en') {
  const made = servicesWith({ lang });
  await made.storage.hands.put(record);
  return renderRoutes([{ path: '/history', element: <HistoryRoute /> }], `/history#h=${encodeURIComponent(record.id)}`, { ...made, lang });
}

describe('V-02 screen', () => {
  beforeEach(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('1024'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  });

  it('opens on my first decision, asks computeMetricsAt once per decision and reuses it when I come back', async () => {
    const record = R.practice(1);
    const frames = replayFrames(record);
    const mine = myDecisions(record);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    const compute = vi.fn((_: HandRecordV1, i: number) => Promise.resolve({ ...MC, equity: { ...MC.equity, value: 0.1 + i / 100 } }));
    review.current = services(compute);
    await openReview(record);
    await waitFor(() => expect(Number(screen.getByTestId('V-02.stage').getAttribute('data-frame'))).toBe(frameOfAction(frames, mine[0]!.i)));
    await waitFor(() => expect(compute).toHaveBeenCalledTimes(1));
    expect(compute.mock.calls[0]![1]).toBe(mine[0]!.i);
    // To the second decision and back to the first through the timeline rows.
    fireEvent.click(screen.getByTestId(`V-02.row${mine[1]!.i}`));
    await waitFor(() => expect(compute).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTestId(`V-02.row${mine[0]!.i}`));
    fireEvent.click(screen.getByTestId(`V-02.row${mine[1]!.i}`));
    await act(async () => undefined);
    expect(compute.mock.calls.map((c) => c[1])).toEqual([mine[0]!.i, mine[1]!.i]);
    expect(screen.getByTestId('V-02.header').textContent).toMatch(/^Hand #\d+ · Practice · /);
    // Play comfort 6: the phone title is short (no date) and its row is full width.
    expect(screen.getByTestId('V-02.headerShort').textContent).toMatch(/^Hand #\d+ · Practice$/);
    expect(screen.getByTestId('V-02.header').className).toContain('max-md:basis-full');
    expect(screen.getByTestId('V-02.share')).toBeTruthy();
  });

  it('an arena record (no seat of mine): "You didn\'t act in this hand." + the bots\' reveal panel, no DecisionPanel', async () => {
    const record = R.arena();
    review.current = services(vi.fn());
    await openReview(record);
    expect(await screen.findByTestId('V-02.noDecision')).toBeTruthy();
    expect(screen.queryByTestId('V-02.decisionPanel')).toBeNull();
    expect(within(screen.getByTestId('T-02.revealPanel')).getAllByRole('listitem').length).toBe(record.botReveals.length);
  });

  it('a record shared to me: no number in the header, no Share button (M17S-19 ①)', async () => {
    const record = asShared(R.practice(2), '2026-12-18T05:00:00.000Z');
    review.current = services(() => Promise.resolve(MC));
    await openReview(record);
    expect((await screen.findByTestId('V-02.header')).textContent).toMatch(/^Shared with me · /);
    expect(screen.queryByTestId('V-02.share')).toBeNull();
  });

  it('an unknown id: "This hand isn\'t in this browser\'s history." with Back and Home (two exits)', async () => {
    review.current = services(vi.fn());
    renderRoutes([{ path: '/history', element: <HistoryRoute /> }], '/history#h=nope');
    expect(await screen.findByText("This hand isn't in this browser's history.")).toBeTruthy();
    expect(screen.getByTestId('V-02.notFoundBack').getAttribute('href')).toBe('/history');
    expect(screen.getByTestId('V-02.notFoundHome').getAttribute('href')).toBe('/app');
  });
});
