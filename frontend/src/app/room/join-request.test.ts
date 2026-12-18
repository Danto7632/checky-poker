// w5-r2-design-pre 4.2 — the decision table for "another room while this tab holds a client", every row (pure).
import { describe, expect, it } from 'vitest';
import { createFakeClient, type ClientSnapshot } from '@/session';
import { editedClient } from '../testing/table-fixtures';
import { decideJoin, liveGuest } from './join-request';

const HERE = 'K7M2Q9XRT4';
const OTHER = 'MU9YTB22JY';
const snap = (scenario: string): ClientSnapshot => createFakeClient(scenario).getSnapshot();
const betweenHands = () =>
  editedClient('showdown', (s) => ({ ...s, view: s.view === null ? null : { ...s.view, room: { ...s.view.room, phase: 'BETWEEN_HANDS' as const } } })).getSnapshot();

describe('decideJoin (w5-r2-design-pre 4.2)', () => {
  it.each([
    ['none + valid -> join (first-load rule)', null, OTHER, 'join'],
    ['none + invalid -> missing (/app + joinIncomplete)', null, null, 'missing'],
    ['seated + same room -> ignore', { code: HERE, snap: snap('my-turn') }, HERE, 'ignore'],
    ['queued + same room -> ignore', { code: HERE, snap: snap('waiting-next') }, HERE, 'ignore'],
    ['host_lost + same room -> ignore', { code: HERE, snap: snap('host-lost') }, HERE, 'ignore'],
    ['failed + same room -> join (= Try again)', { code: HERE, snap: snap('join-failed:E-NET-ICE-FAILED') }, HERE, 'join'],
    ['closed + other -> join', { code: HERE, snap: snap('closed') }, OTHER, 'join'],
    ['joining (no view) + other -> join now, no question', { code: HERE, snap: snap('stage:connecting_host') }, OTHER, 'join'],
    ['T-01 between hands + other -> leave()', { code: HERE, snap: betweenHands() }, OTHER, 'leave:leave'],
    ['T-01 queued + other -> cancelWait()', { code: HERE, snap: snap('waiting-next') }, OTHER, 'leave:cancelWait'],
    ['T-01 live hand + other -> confirm (leave.*)', { code: HERE, snap: snap('my-turn') }, OTHER, 'confirm'],
    ['R-06 + other -> leave() at once (no dialog over R-06)', { code: HERE, snap: snap('host-lost') }, OTHER, 'leave:leave'],
    ['live + invalid -> toast, stay', { code: HERE, snap: snap('my-turn') }, null, 'invalid'],
    ['ended + invalid -> toast, stay', { code: HERE, snap: snap('closed') }, null, 'invalid'],
  ] as const)('%s', (_, current, next, expected) => {
    const a = decideJoin(current, next);
    expect(a.kind === 'leave' ? `leave:${a.via}` : a.kind).toBe(expected);
  });

  it('liveGuest: not closed, not failed', () => {
    expect(liveGuest(snap('my-turn'))).toBe(true);
    expect(liveGuest(snap('stage:finding_room'))).toBe(true);
    expect(liveGuest(snap('closed'))).toBe(false);
    expect(liveGuest(snap('join-failed:E-JOIN-FULL'))).toBe(false);
  });
});
