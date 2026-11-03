// Story 2-1 AC-10 (reducer side; US7, US12 AC3/4, FS-HOST-5..7): friend-room host commands. The pause rows are the
// practice rule (R0-L6, already pinned by transitions.test "R0-L6 friend room pause rule"); here: START minimum,
// LOCK, SET_BLINDS pending to the next hand, SET_OPTION, E-ENG-INVARIANT -> resume, and that no guest message type
// can express a host command (US12 AC4).
import { describe, expect, it, vi } from 'vitest';
import { projectView } from '../../src/projection';
import { GUEST_MESSAGE_TYPES } from '../../src/protocol/messages';
import { validateEnvelope } from '../../src/protocol/validate';
import { CheckyError } from '../../src/util/checky-error';
import { Friend, sentTo, types } from '../helpers/friend';
import { Harness, tableConfig } from '../helpers/table';
import { createTable } from '../../src/table/reduce';

// A correct engine never breaks an invariant, so the failure is injected (as in start-hand-invariant.test.ts):
// the next `fail.next` actions throw E-ENG-INVARIANT inside the reducer's guard.
const fail = vi.hoisted(() => ({ next: 0 }));
vi.mock('../../src/hand/apply', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/hand/apply')>();
  return {
    ...real,
    applyActionWith: (...args: Parameters<typeof real.applyActionWith>) => {
      if (fail.next > 0) {
        fail.next -= 1;
        throw new CheckyError('E-ENG-INVARIANT');
      }
      return real.applyActionWith(...args);
    },
  };
});

describe('AC-10 friend host commands', () => {
  it('createTable refuses friend turnSeconds null / 45 (E-ENG-INVALID-INIT); 15, 30, 60 are fine', () => {
    for (const bad of [null, 45]) {
      expect(() => createTable(tableConfig('friend', { turnSeconds: bad as never }), null)).toThrow(CheckyError);
    }
    for (const ok of [15, 30, 60] as const) expect(createTable(tableConfig('friend', { turnSeconds: ok }), null).phase).toBe('OPENING');
  });

  it('OPENING -> WAITING on the first ONLINE{true} (PH-06); ONLINE{false} in OPENING and a second ONLINE{true} are dropped', () => {
    const h = new Harness(tableConfig('friend'), 'opening');
    expect(h.table.phase).toBe('OPENING');
    const opening = h.table;
    expect(h.input({ t: 'ONLINE', online: false }).table).toBe(opening);
    h.input({ t: 'ONLINE', online: true });
    expect(h.table.phase).toBe('WAITING');
    const waiting = h.table;
    expect(h.input({ t: 'ONLINE', online: true }).table).toBe(waiting);
    expect(h.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
  });

  it('guest inputs exist only in friend rooms: PEER_HELLO / PEER_GONE / ONLINE in practice are dropped', () => {
    const p = new Harness(tableConfig('practice', { seatCount: 2 }), 'practice-peer');
    const before = p.table;
    expect(p.input({ t: 'PEER_HELLO', conn: 'x', hello: { proto: '1.0', rpk: 'r', nick: 'n', avatarSeed: 1, lang: 'en' } }).table).toBe(before);
    expect(p.input({ t: 'PEER_GONE', conn: 'x' }).table).toBe(before);
    expect(p.input({ t: 'ONLINE', online: false }).table).toBe(before);
    expect(p.effects().some((e) => e.t === 'SEND' && e.to !== 'local')).toBe(false);
  });

  it('START with one seated player -> NACK E-ROOM-START-MIN-PLAYERS (state unchanged); with two -> ACK and the first deal', () => {
    const f = new Friend();
    const before = f.table;
    const r = f.cmd({ t: 'START' }, 1);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 1, code: 'E-ROOM-START-MIN-PLAYERS' } }]);
    f.hello('c1');
    const ok = f.cmd({ t: 'START' }, 2);
    expect(sentTo(ok.effects, 'local').map((e) => e.t)).toContain('H.ACK');
    expect(f.table.phase).toBe('IN_HAND');
    expect(f.table.hand).not.toBeNull();
  });

  it('LOCK: room.locked in every view; a no-op LOCK is dropped', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'LOCK', on: true });
    expect(projectView(f.table, { kind: 'seat', seat: 1 }).room.locked).toBe(true);
    const before = f.table;
    expect(f.cmd({ t: 'LOCK', on: true }).table).toBe(before);
    f.cmd({ t: 'LOCK', on: false });
    expect(f.table.locked).toBe(false);
  });

  it('SET_BLINDS mid-hand: pendingSettings + N-BLINDS-NEXT to all; applied when the next hand starts', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'START' });
    const r = f.cmd({ t: 'SET_BLINDS', sb: 100, bb: 200 });
    expect(types(sentTo(r.effects, 'all'))).toEqual(['H.NOTICE:N-BLINDS-NEXT']);
    expect(sentTo(r.effects, 'all')[0]).toMatchObject({ b: { code: 'N-BLINDS-NEXT', p: { sb: 100, bb: 200 } } });
    expect(projectView(f.table, { kind: 'seat', seat: 1 }).room).toMatchObject({ pendingSettings: { sb: 100, bb: 200 }, settings: { sb: 50, bb: 100 } });
    expect(f.table.hand!.bb).toBe(100);
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.hand!.bb).toBe(200);
    expect(f.table.config.settings).toMatchObject({ sb: 100, bb: 200 });
    expect(f.table.pendingSettings).toBeNull();
  });

  it('SET_BLINDS with bb < sb or a non-integer is E-ENG-INVALID-INIT', () => {
    const f = new Friend();
    f.cmd({ t: 'SET_BLINDS', sb: 200, bb: 100 }, 1);
    expect(f.errors()).toEqual(['E-ENG-INVALID-INIT']);
    f.cmd({ t: 'SET_BLINDS', sb: 1.5, bb: 3 }, 2);
    expect(f.errors()).toEqual(['E-ENG-INVALID-INIT']);
  });

  it('SET_OPTION{liveEquity:true}: room.settings.liveEquity + N-SETTINGS to all (SS21 with 2-3); an empty one is dropped', () => {
    const f = new Friend({ liveEquity: false });
    const r = f.cmd({ t: 'SET_OPTION', liveEquity: true });
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-SETTINGS', p: { liveEquity: true } } }]);
    expect(projectView(f.table, { kind: 'seat', seat: 0 }).room.settings.liveEquity).toBe(true);
    const before = f.table;
    expect(f.cmd({ t: 'SET_OPTION' }).table).toBe(before);
  });

  it('E-ENG-INVARIANT voids the hand and pauses (the room stays open, start stacks back); RESUME deals the next hand (MA-R1-06)', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'START' });
    const handId = f.table.hand!.handId;
    fail.next = 1;
    const toAct = f.table.hand!.toAct!;
    if (toAct === 0) f.act('call');
    else f.guestAct('c1', 'call');
    expect(f.errors()).toContain('E-ENG-INVARIANT');
    expect(f.table.phase).toBe('PAUSED');
    expect(f.table.hand).toMatchObject({ handId, street: 'VOIDED' });
    expect(f.table.seats.flatMap((s) => (s === null ? [] : [s.stack]))).toEqual([10000, 10000]);
    expect(types(sentTo(f.effects(), 'all'))).toContain('H.NOTICE:N-PAUSED');
    f.cmd({ t: 'RESUME' });
    expect(f.table.phase).toBe('IN_HAND');
    expect(f.table.hand!.handId).not.toBe(handId);
    expect(f.table.hand!.street).toBe('PREFLOP');
  });

  it('US12 AC4: no guest message type expresses a host command — G.START/G.KICK/G.LOCK... are E-PROTO-UNKNOWN-TYPE', () => {
    for (const t of ['G.START', 'G.PAUSE', 'G.KICK', 'G.LOCK', 'G.SET_BLINDS', 'G.ADD_BOT', 'G.CLOSE']) {
      expect((GUEST_MESSAGE_TYPES as readonly string[]).includes(t)).toBe(false);
      let code: string | null = null;
      try {
        validateEnvelope({ v: 1, t, s: 1, b: {} }, 'to_host');
      } catch (e) {
        code = (e as CheckyError).code;
      }
      expect(code).toBe('E-PROTO-UNKNOWN-TYPE');
    }
  });

  it('a guest G.SIT{in} at stack 0 is dropped in the busted countdown and in PAUSED (R0-L16 sit_in_rule); G.REFILL brings the seat back', () => {
    const f = new Friend();
    f.hello('c1');
    const seat = f.seatOf('c1')!;
    // A busted guest between hands: stack 0, SITTING_OUT(bust).
    f.table = { ...f.table, phase: 'BETWEEN_HANDS', seats: f.table.seats.map((s) => (s?.seat === seat ? { ...s, stack: 0, status: 'SITTING_OUT', sitOutReason: 'bust' } : s)) };
    const before = f.table;
    expect(f.msg('c1', 'G.SIT', { mode: 'in' }).table).toBe(before);
    expect(f.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
    f.table = { ...f.table, phase: 'PAUSED' };
    const paused = f.table;
    expect(f.msg('c1', 'G.SIT', { mode: 'in' }).table).toBe(paused);
    f.msg('c1', 'G.REFILL', {});
    expect(f.table.seats[seat]).toMatchObject({ stack: 10000, status: 'ACTIVE' });
    expect(f.table.phase).toBe('PAUSED'); // friend RESUME is the host's (no sit-in resume in friend rooms)
  });

  it('AC-21 ④ (R0-L15 on the friend path): a guest G.REFILL after a finished hand shows in the very next views — table stack, not the hand\'s chips; inHand keeps the finished hand', () => {
    const f = new Friend();
    f.hello('c1');
    f.hello('c2');
    f.cmd({ t: 'START' });
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    const seat = f.seatOf('c1')!;
    // c1 lost everything in that hand (the hand record keeps its last in-hand values).
    f.table = { ...f.table, seats: f.table.seats.map((s) => (s?.seat === seat ? { ...s, stack: 0, status: 'SITTING_OUT', sitOutReason: 'bust' } : s)) };
    const inHandBefore = projectView(f.table, { kind: 'seat', seat }).seats[seat]!.occupant!.inHand;
    expect(inHandBefore).not.toBeNull(); // c1 was dealt into the finished hand
    const r = f.msg('c1', 'G.REFILL', {});
    expect(r.effects.some((e) => e.t === 'SEND_VIEWS')).toBe(true); // the refill goes out at once, not with the next hand
    for (const viewer of [seat, 0, f.seatOf('c2')!]) {
      const v = projectView(f.table, { kind: 'seat', seat: viewer });
      expect(v.room.phase).toBe('BETWEEN_HANDS');
      expect(v.seats[seat]!.occupant).toMatchObject({ stack: 10000, status: 'ACTIVE' });
      expect(v.seats[seat]!.occupant!.inHand).toEqual(inHandBefore);
    }
    expect(projectView(f.table, { kind: 'seat', seat }).me.canRefill).toBe(false);
  });
});
