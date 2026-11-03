// Story 2-1 AC-8 (reducer side — SS12 rule 2, ADR-0008 host self-isolation, PH-02): ONLINE{false} freezes the room
// timers with what they had left, ONLINE{true} within DV7 resumes them, DV7 voids the hand and closes host_lost.
import { describe, expect, it } from 'vitest';
import { Friend, sentTo, types } from '../helpers/friend';

function midTurn(): Friend {
  const f = new Friend({ turnSeconds: 30 });
  f.hello('c1');
  f.cmd({ t: 'START' });
  return f;
}

describe('AC-8 host self-isolation', () => {
  it('ONLINE{false}: the turn timer stops (remaining kept), local N-HOST-ISOLATED, a 30 s isolation timer; no timeout while isolated', () => {
    const f = midTurn();
    f.now += 12_000;
    const hand = f.table.hand!;
    const r = f.input({ t: 'ONLINE', online: false });
    expect(types(sentTo(r.effects, 'local'))).toEqual(['H.NOTICE:N-HOST-ISOLATED']);
    expect(sentTo(r.effects, 'all')).toEqual([]);
    expect(f.table.isolation).toEqual({ sinceMs: f.now, turnMs: 18_000, countdownMs: null });
    expect(f.table.turnTimerId).toBeNull();
    expect([...f.timers.keys()]).toEqual(['isolated']);
    f.advance(29_000);
    expect(f.table.hand!.turnSeq).toBe(hand.turnSeq); // nobody timed out
    expect(f.table.phase).toBe('IN_HAND');
  });

  it('back within 30 s: same turn, the 18 s that were left, the hand goes on; ONLINE{true} twice is dropped', () => {
    const f = midTurn();
    f.now += 12_000;
    f.input({ t: 'ONLINE', online: false });
    f.now += 25_000;
    const r = f.input({ t: 'ONLINE', online: true });
    expect(r.effects).toContainEqual({ t: 'TIMER_CANCEL', id: 'isolated' });
    expect(f.table.isolation).toBeNull();
    expect(f.table.turnDeadline).toBe(f.now + 18_000);
    const before = f.table;
    expect(f.input({ t: 'ONLINE', online: true }).table).toBe(before);
  });

  it('over 30 s: the running hand is voided (start stacks back) and the room closes with reason host_lost', () => {
    const f = midTurn();
    const handId = f.table.hand!.handId;
    f.input({ t: 'ONLINE', online: false });
    f.advance(30_000);
    expect(f.table.phase).toBe('CLOSED');
    const closed = sentTo(f.effects(), 'all').find((e) => e.t === 'H.CLOSED');
    expect(closed?.t === 'H.CLOSED' && closed.b.summary).toMatchObject({ reason: 'host_lost', voidedHandId: handId, seats: [{ finalStack: 10000 }, { finalStack: 10000 }] });
  });

  it('a countdown frozen between hands resumes with what was left', () => {
    const f = midTurn();
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    f.now += 2000;
    f.input({ t: 'ONLINE', online: false });
    expect(f.table.isolation!.countdownMs).toBe(3000);
    expect(f.table.countdownDeadline).toBeNull();
    f.now += 10_000;
    f.input({ t: 'ONLINE', online: true });
    expect(f.table.countdownDeadline).toBe(f.now + 3000);
  });
});
