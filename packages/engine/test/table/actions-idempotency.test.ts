// Story 2-1 AC-4 (SS8-AC2, SS8 rules 3/6/7): a guest's G.ACT is applied once per (handId, turnSeq, seat), answered on
// its own conn; not-your-turn and stale acts change nothing; a guest cannot act for another seat.
import { describe, expect, it } from 'vitest';
import { legalActions } from '../../src/hand/legal';
import { Friend, sentTo } from '../helpers/friend';

/** A legal passive action for `seat` now: check if possible, else call. */
const passive = (f: Friend, seat: number): 'check' | 'call' => (legalActions(f.table.hand!, seat)!.check ? 'check' : 'call');

function guestToAct(): { f: Friend; seat: number } {
  const f = new Friend();
  f.hello('c1');
  f.cmd({ t: 'START' });
  const seat = f.seatOf('c1')!;
  if (f.table.hand!.toAct !== seat) f.act('call');
  expect(f.table.hand!.toAct).toBe(seat);
  return { f, seat };
}

describe('AC-4 guest action idempotency and rejects', () => {
  it('the same G.ACT three times (resends keep their s): applied once, H.ACK{c} each time, state unchanged after the first', () => {
    const { f } = guestToAct();
    const hand = f.table.hand!;
    const body = { handId: hand.handId, turnSeq: hand.turnSeq, action: { seat: f.seatOf('c1')!, type: passive(f, f.seatOf('c1')!) } };
    const r1 = f.msg('c1', 'G.ACT', body, 5);
    const after = f.table;
    const actions = after.hand!.actions.length;
    const r2 = f.msg('c1', 'G.ACT', body, 5);
    const r3 = f.msg('c1', 'G.ACT', body, 5);
    for (const r of [r1, r2, r3]) expect(sentTo(r.effects, 'c1').filter((e) => e.t === 'H.ACK')).toEqual([{ v: 1, t: 'H.ACK', s: 0, b: { c: 5 } }]);
    expect(r2.table).toBe(after);
    expect(r3.table).toBe(after);
    expect(after.hand!.actions).toHaveLength(actions);
    expect(r2.effects).toEqual([{ t: 'SEND', to: 'c1', env: { v: 1, t: 'H.ACK', s: 0, b: { c: 5 } } }]);
  });

  it('not my turn -> H.NACK E-ACT-NOT-YOUR-TURN; an old turnSeq -> E-ACT-STALE; another seat -> E-ACT-NOT-YOUR-TURN; all with the same table back', () => {
    const { f, seat } = guestToAct();
    const hand = f.table.hand!;
    // Act until the turn is the host's (heads-up: the big blind opens every later street, so it can be me again).
    for (let guard = 0; f.table.hand!.toAct === seat && guard < 8; guard += 1) f.guestAct('c1', passive(f, seat));
    expect(f.table.phase).toBe('IN_HAND');
    const now = f.table.hand!;
    expect(now.toAct).toBe(0);
    let before = f.table;
    let r = f.msg('c1', 'G.ACT', { handId: now.handId, turnSeq: now.turnSeq, action: { seat, type: 'check' } }, 20);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 20, code: 'E-ACT-NOT-YOUR-TURN' } }]);
    before = f.table;
    r = f.msg('c1', 'G.ACT', { handId: hand.handId, turnSeq: hand.turnSeq - 1, action: { seat, type: 'fold' } }, 21);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 21, code: 'E-ACT-STALE' } }]);
    before = f.table;
    r = f.msg('c1', 'G.ACT', { handId: now.handId, turnSeq: now.turnSeq, action: { seat: 0, type: 'fold' } }, 22);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 22, code: 'E-ACT-NOT-YOUR-TURN' } }]);
  });

  it('a waiting guest and an unknown conn cannot act', () => {
    const { f } = guestToAct();
    f.hello('w1');
    const hand = f.table.hand!;
    const r = f.msg('w1', 'G.ACT', { handId: hand.handId, turnSeq: hand.turnSeq, action: { seat: 3, type: 'fold' } }, 1);
    expect(sentTo(r.effects, 'w1')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 1, code: 'E-ACT-NOT-YOUR-TURN' } }]);
    const before = f.table;
    expect(f.msg('ghost', 'G.ACT', { handId: hand.handId, turnSeq: hand.turnSeq, action: { seat: 1, type: 'fold' } }, 1).table).toBe(before);
  });

  it('the guest ACK precedes the views of the same input (so a pending act() is not read as stale by the turn moving)', () => {
    const { f, seat } = guestToAct();
    const r = f.guestAct('c1', passive(f, seat), undefined, 30);
    const order = r.effects.map((e) => (e.t === 'SEND' ? e.env.t : e.t));
    expect(order.indexOf('H.ACK')).toBeLessThan(order.indexOf('SEND_VIEWS'));
  });
});
