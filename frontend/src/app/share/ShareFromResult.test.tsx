// Story 4-3 AC-5 result-panel entry (T-012) + w5-r3-design-pre §3.2 (only hands this device recorded) and §7.2 (a
// table's SH-01 closes with the next hand; the arena's stays):
//   saved          -> SH-01 opens with the stored record
//   saved late     -> hands.get null, then the record 300 ms later -> SH-01 opens (two reads)
//   never saved    -> no sheet; the button goes aria-disabled, described by "This hand wasn't saved…"
//   not COMPLETE / sat out (no hole cards) -> no button
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import type { ShareEncodeResult } from '@/share';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { ArenaTable } from '../arena/ArenaTable';
import { TableScreen } from '../table/TableScreen';
import { renderRoutes, servicesWith } from '../testing/render';
import { recordSet } from '../testing/review-fixtures';
import { liveClient, patchView, type LiveClient } from '../testing/table-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { RETRY_MS } from './ShareFromResult';

const enc = vi.hoisted(() => ({ records: [] as unknown[] }));
vi.mock('@/share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/share')>()),
  encodeShare: (record: unknown): Promise<ShareEncodeResult> => {
    enc.records.push(record);
    return Promise.resolve({ url: 'https://x.test/replay#1.AA', length: 26, trimmed: 'none', overLimit: false, contents: { heroCards: true, botCount: 2, thoughts: 0, botChat: 0, anonymizedHumans: 2 } });
  },
}));

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
beforeEach(() => {
  enc.records = [];
  window.matchMedia = ((q: string) => ({ matches: q.includes('1024'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

async function friendTable(client: LiveClient, record: HandRecordV1 | null) {
  const made = servicesWith();
  if (record !== null) await made.storage.hands.put(record);
  const el = <TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;
  return { ...renderRoutes([{ path: '/t', element: el }], '/t', made), made };
}
const recordFor = (view: PlayerView): HandRecordV1 => ({ ...R.practice(0), id: view.result!.handId, handId: view.result!.handId });

describe('T-012: the record behind "Share this hand"', () => {
  it('saved: the sheet opens with that stored record', async () => {
    const client = liveClient('bot-reveal');
    const rec = recordFor(client.getSnapshot().view!);
    await friendTable(client, rec);
    fireEvent.click(await screen.findByTestId('T-02.share'));
    expect(await screen.findByTestId('SH-01.sheet')).toBeTruthy();
    await waitFor(() => expect(enc.records).toHaveLength(1));
    expect((enc.records[0] as HandRecordV1).id).toBe(rec.id);
  });

  it(`saved ${RETRY_MS} ms late (the record sink is asynchronous): read again once, then the sheet`, async () => {
    const client = liveClient('bot-reveal');
    const rec = recordFor(client.getSnapshot().view!);
    const { made } = await friendTable(client, rec);
    const get = vi.spyOn(made.storage.hands, 'get').mockResolvedValueOnce(null);
    fireEvent.click(await screen.findByTestId('T-02.share'));
    expect(await screen.findByTestId('SH-01.sheet', {}, { timeout: 2000 })).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('never saved (E-STO-QUOTA dropped it): no sheet; the button is aria-disabled and described by the reason', async () => {
    const client = liveClient('bot-reveal');
    const { made } = await friendTable(client, null);
    const get = vi.spyOn(made.storage.hands, 'get');
    const button = await screen.findByTestId('T-02.share');
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByTestId('T-02.shareNote').textContent).toBe("This hand wasn't saved, so it can't be shared."), { timeout: 2000 });
    expect(get).toHaveBeenCalledTimes(2);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-describedby')).toBe(screen.getByTestId('T-02.shareNote').id);
    expect(screen.getByTestId('T-02.shareNote').getAttribute('role')).toBe('status');
    expect(screen.queryByTestId('SH-01.sheet')).toBeNull();
    expect(document.activeElement).toBe(button); // no focus move
  });

  // Thomas 4-3 m-4 T1: "the hand moved on while we waited" — a read that ends after the next hand started must not
  // open the sheet over the new hand (it would cover my turn: the D-R3-2 path).
  it('the next hand starts while the record is still being read: no sheet when the read ends', async () => {
    const client = liveClient('bot-reveal');
    const v = client.getSnapshot().view!;
    const rec = recordFor(v);
    const { made } = await friendTable(client, rec);
    let finish: (r: HandRecordV1 | null) => void = () => undefined;
    vi.spyOn(made.storage.hands, 'get').mockImplementationOnce(() => new Promise((ok) => (finish = ok)));
    fireEvent.click(await screen.findByTestId('T-02.share'));
    act(() => client.push((s) => ({ ...s, view: patchView(v, { room: { phase: 'IN_HAND' }, hand: { ...v.hand!, handId: 'next-hand-000000000000', street: 'PREFLOP' }, result: null }) })));
    await act(async () => finish(rec));
    await act(async () => undefined);
    expect(screen.queryByTestId('SH-01.sheet')).toBeNull();
    expect(enc.records).toHaveLength(0);
  });

  it('not COMPLETE (a voided or running hand): no button', async () => {
    const client = liveClient('bot-reveal');
    const v = client.getSnapshot().view!;
    await friendTable(client, recordFor(v));
    await screen.findByTestId('T-02.share');
    act(() => client.push((s) => ({ ...s, view: patchView(v, { hand: { ...v.hand!, street: 'VOIDED' } }) })));
    expect(screen.queryByTestId('T-02.share')).toBeNull();
  });

  it('a hand I was not dealt (seated between hands — design-pre §3.2): no button', async () => {
    const client = liveClient('bot-reveal');
    const v = client.getSnapshot().view!;
    act(() => client.push((s) => ({ ...s, view: patchView(v, { me: { holeCards: null } }) })));
    await friendTable(client, recordFor(v));
    await screen.findByTestId('T-02.revealPanel');
    expect(screen.queryByTestId('T-02.share')).toBeNull();
  });
});

describe('the sheet a table opened closes with the next hand (design-pre §7.2); the arena keeps it', () => {
  it('friend room: next hand -> sheet gone, focus on the table <main>', async () => {
    const client = liveClient('bot-reveal');
    const v = client.getSnapshot().view!;
    await friendTable(client, recordFor(v));
    fireEvent.click(await screen.findByTestId('T-02.share'));
    await screen.findByTestId('SH-01.sheet');
    act(() => client.push((s) => ({ ...s, view: patchView(v, { room: { phase: 'IN_HAND' }, hand: { ...v.hand!, handId: 'next-hand-000000000000', street: 'PREFLOP' }, result: null }) })));
    await waitFor(() => expect(screen.queryByTestId('SH-01.sheet')).toBeNull());
    await waitFor(() => expect(document.activeElement?.tagName).toBe('MAIN'));
  });

  it('arena: "Share this hand" on the finished hand\'s divider; the next hand leaves the sheet open', async () => {
    const client = liveClient('arena');
    const v = client.getSnapshot().view!;
    const done = patchView(v, { hand: { ...v.hand!, street: 'COMPLETE' }, result: { handId: v.hand!.handId, pots: [{ kind: 'main', amount: 600, eligible: [0, 1], winners: [0], shares: [600] }], returned: [], showdown: [], endStacks: [], botReveals: [] } });
    act(() => client.push((s) => ({ ...s, view: done })));
    const made = servicesWith();
    await made.storage.hands.put({ ...R.arena(), id: v.hand!.handId, handId: v.hand!.handId });
    renderRoutes([{ path: '/a', element: <ArenaTable client={client} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} /> }], '/a', made);
    const feed = await screen.findByTestId('A-02.thoughtFeed');
    fireEvent.click(within(feed).getByTestId('A-02.share'));
    await screen.findByTestId('SH-01.sheet');
    act(() => client.push((s) => ({ ...s, view: patchView(done, { hand: { ...done.hand!, handId: 'next-arena-hand-0000000', street: 'PREFLOP' }, result: null }) })));
    await act(async () => undefined);
    expect(screen.getByTestId('SH-01.sheet')).toBeTruthy();
  });
});
