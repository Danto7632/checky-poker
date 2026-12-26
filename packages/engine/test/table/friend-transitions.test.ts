// Story 2-1 AC-6 (SS4-AC1, friend room kind=friend / transport=p2p): every RoomPhase x every friend-room input —
// each HOST_CMD t, PEER_HELLO, each G.* as PEER_MSG, PEER_GONE, ONLINE, TIMER and BOT_DECISION. A pair outside the
// table is dropped: the SAME table object comes back with only the silent error (and a NACK when the input carries a
// correlation number). G.HB is liveness only: same table, no effect at all, in every phase. VISIBILITY (story 3-1) is
// the arena's tab-hidden input: a friend room drops it in every phase, hidden or not (pause_rule.arena only).
// Defined TIMER / BOT_DECISION inputs (a due turn timer, a requested bot decision) are covered where they fire
// (transitions.test.ts, bots-seating.test.ts); here they are the stale ones a shell may still deliver.
import { describe, expect, it } from 'vitest';
import type { TableInput } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { ruleBot } from '../helpers/table';

const PHASES = ['OPENING', 'WAITING', 'IN_HAND', 'BETWEEN_HANDS', 'PAUSED', 'CLOSING_AFTER_HAND', 'CLOSED'] as const;
type P = (typeof PHASES)[number];

/** Host + guests c1, c2 (3 players, so a kick never ends the hand by itself), in phase `p`. */
function reach(p: P): Friend {
  const f = new Friend({}, `ft-${p}`, p === 'OPENING');
  f.hello('c1');
  f.hello('c2');
  if (p === 'OPENING' || p === 'WAITING') return f;
  if (p === 'CLOSED') {
    f.cmd({ t: 'CLOSE', mode: 'now' });
    return f;
  }
  f.cmd({ t: 'START' });
  if (p === 'IN_HAND') return f;
  if (p === 'CLOSING_AFTER_HAND') {
    f.cmd({ t: 'CLOSE', mode: 'after_hand' });
    return f;
  }
  f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
  if (p === 'PAUSED') f.cmd({ t: 'PAUSE' });
  return f;
}

const peer = (env: { t: string; b: object; s?: number }): TableInput => ({ t: 'PEER_MSG', conn: 'c1', env: { v: 1, s: env.s ?? 50, ...env } as never });
const host = (cmd: Extract<TableInput, { t: 'HOST_CMD' }>['cmd']): TableInput => ({ t: 'HOST_CMD', cmd, c: 9 });
// Seat 0 = the host, seat 1 = c1, seat 2 = c2 (humans only; one bot slot stays free for ADD_BOT).
const INPUTS: Record<string, TableInput> = {
  PEER_HELLO: { t: 'PEER_HELLO', conn: 'n1', hello: { proto: '1.0', rpk: 'new', nick: 'New', avatarSeed: 1, lang: 'en' } },
  PEER_GONE: { t: 'PEER_GONE', conn: 'c1' },
  G_ACT_STALE: peer({ t: 'G.ACT', b: { handId: 'notTheHand', turnSeq: 0, action: { seat: 1, type: 'fold' } } }),
  G_SIT_OUT: peer({ t: 'G.SIT', b: { mode: 'out' } }),
  G_SIT_IN: peer({ t: 'G.SIT', b: { mode: 'in' } }), // c1 is ACTIVE already: nothing to sit in to
  G_REFILL: peer({ t: 'G.REFILL', b: {} }), // stack > 0 everywhere: never allowed
  G_CHAT: peer({ t: 'G.CHAT', b: { text: 'hi' } }),
  G_TAKE_SEAT: peer({ t: 'G.TAKE_SEAT', b: { seat: 2, entry: 'now' } }), // c1 is seated already: one seat per person
  G_RESYNC: peer({ t: 'G.RESYNC', b: { last: 0 } }),
  G_LEAVE: peer({ t: 'G.LEAVE', b: {} }),
  ONLINE_FALSE: { t: 'ONLINE', online: false },
  ONLINE_TRUE: { t: 'ONLINE', online: true },
  START: host({ t: 'START' }),
  PAUSE: host({ t: 'PAUSE' }),
  RESUME: host({ t: 'RESUME' }),
  CLOSE_NOW: host({ t: 'CLOSE', mode: 'now' }),
  CLOSE_AFTER: host({ t: 'CLOSE', mode: 'after_hand' }),
  LOCK: host({ t: 'LOCK', on: true }),
  KICK_C1: host({ t: 'KICK', seat: 1 }),
  SET_BLINDS: host({ t: 'SET_BLINDS', sb: 100, bb: 200 }),
  SET_OPTION: host({ t: 'SET_OPTION', botChatter: false }),
  ADD_BOT: host({ t: 'ADD_BOT', seat: null, bot: ruleBot('Extra') }),
  UPDATE_BOT: host({ t: 'UPDATE_BOT', seat: 1, bot: ruleBot('X') }), // seat 1 is a human: not a bot to update
  REMOVE_BOT: host({ t: 'REMOVE_BOT', seat: 1 }), // likewise
  ACT_STALE: host({ t: 'ACT', handId: 'notTheHand', turnSeq: 0, action: { seat: 0, type: 'fold' } }),
  SIT_OUT: host({ t: 'SIT', mode: 'out' }),
  SIT_IN: host({ t: 'SIT', mode: 'in' }), // the host is ACTIVE already
  REFILL: host({ t: 'REFILL' }),
  CHAT: host({ t: 'CHAT', text: 'hi' }),
  TIMER_STALE: { t: 'TIMER', id: 'no-such-timer' },
  BOT_STALE: { t: 'BOT_DECISION', reqId: 'no-such-req', decision: null, code: null },
  VISIBILITY_HIDDEN: { t: 'VISIBILITY', hidden: true },
  VISIBILITY_SHOWN: { t: 'VISIBILITY', hidden: false },
};
type In = keyof typeof INPUTS;
// Accepted in every live phase without a phase change (seating, chat, liveness, host settings).
const OPEN = { PEER_HELLO: 'same', PEER_GONE: 'same', G_SIT_OUT: 'same', G_CHAT: 'same', G_RESYNC: 'same', G_LEAVE: 'same', ONLINE_FALSE: 'same', LOCK: 'same', SET_BLINDS: 'same', SET_OPTION: 'same', KICK_C1: 'same', SIT_OUT: 'same', CHAT: 'same' } as const;
// 'same' = accepted, the phase does not change; a phase name = the phase after; absent = dropped.
const DEFINED: Record<P, Partial<Record<In, string>>> = {
  // [reading] CLOSE in OPENING ends the room (the story table has no OPENING CLOSE row; leave() while the relay is
  // still registering must be able to end it). START needs WAITING (the relay registered first, PH-06).
  OPENING: { ...OPEN, ONLINE_FALSE: undefined, ONLINE_TRUE: 'WAITING', ADD_BOT: 'same', CLOSE_NOW: 'CLOSED', CLOSE_AFTER: 'CLOSED' },
  WAITING: { ...OPEN, START: 'IN_HAND', ADD_BOT: 'same', CLOSE_NOW: 'CLOSED', CLOSE_AFTER: 'CLOSED' },
  // PAUSE in a hand is a pending pause (R0-L6); RESUME without one is dropped.
  IN_HAND: { ...OPEN, PAUSE: 'same', ADD_BOT: 'same', CLOSE_NOW: 'CLOSED', CLOSE_AFTER: 'CLOSING_AFTER_HAND' },
  BETWEEN_HANDS: { ...OPEN, PAUSE: 'PAUSED', ADD_BOT: 'same', CLOSE_NOW: 'CLOSED', CLOSE_AFTER: 'CLOSED' },
  PAUSED: { ...OPEN, RESUME: 'IN_HAND', ADD_BOT: 'same', CLOSE_NOW: 'CLOSED', CLOSE_AFTER: 'CLOSED' },
  // A second "close after this hand" and a new bot in the room's last hand are dropped (R0 E-3 table).
  CLOSING_AFTER_HAND: { ...OPEN, CLOSE_NOW: 'CLOSED' },
  CLOSED: {},
};
const DROP: Partial<Record<In, string>> = { G_REFILL: 'E-ROOM-REFILL-NOT-ALLOWED', REFILL: 'E-ROOM-REFILL-NOT-ALLOWED', G_ACT_STALE: 'E-ACT-STALE', ACT_STALE: 'E-ACT-STALE' };

describe('AC-6 friend room: RoomPhase x input', () => {
  for (const p of PHASES) {
    for (const [name, input] of Object.entries(INPUTS)) {
      const want = DEFINED[p][name as In];
      const code = (p !== 'CLOSED' && DROP[name as In]) || 'E-ROOM-BAD-TRANSITION';
      it(`${p} x ${name} -> ${want ?? `dropped (${code})`}`, () => {
        const f = reach(p);
        expect(f.table.phase).toBe(p);
        const before = f.table;
        const snap = JSON.stringify(before);
        const r = f.input(input);
        if (want === undefined) {
          expect(r.table).toBe(before);
          expect(JSON.stringify(r.table)).toBe(snap);
          expect(r.effects.filter((e) => e.t === 'ERROR')).toEqual([{ t: 'ERROR', code }]);
          // Nothing else but the NACK of a correlation number (a host command's c, a guest G.ACT's s).
          expect(r.effects.every((e) => e.t === 'ERROR' || (e.t === 'SEND' && e.env.t === 'H.NACK'))).toBe(true);
        } else {
          expect(r.table.phase).toBe(want === 'same' ? p : want);
          expect(r.effects.filter((e) => e.t === 'ERROR' && e.code === 'E-ROOM-BAD-TRANSITION')).toEqual([]);
        }
      });
    }
    it(`${p} x G.HB -> same table, no effect`, () => {
      const f = reach(p);
      const before = f.table;
      const r = f.input(peer({ t: 'G.HB', b: {} }));
      expect(r.table).toBe(before);
      expect(r.effects).toEqual([]);
    });
  }
});
