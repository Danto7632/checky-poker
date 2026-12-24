// diffViews: which motion events a step between two views holds (motion-spec section 2). One row per case the table
// meets, then every step of the golden hand records, forwards and backwards, so the rules hold for real hands too.
import { describe, expect, it } from 'vitest';
import type { ActionType, Card, Street } from '@checky/engine/protocol';
import { replayFrames } from '@checky/engine/record';
import { decodeShare } from '@/share';
import { motionView } from '../review/record';
import { readRepoFile } from '../testing/node-fs';
import { fakeView, patchView } from '../testing/table-fixtures';
import { diffViews, type MotionEvent, type MotionView } from './diff-views';

type Act = [seat: number, type: ActionType, added: number];
interface Spot {
  hand?: string | null;
  street?: Street;
  board?: Card[];
  /** Bets in front by seat; a seat that is absent has none. */
  bets?: Record<number, number>;
  pots?: number[];
  acts?: Act[];
  won?: [seat: number, amount: number][][] | null;
  names?: (string | null)[];
}

const BLINDS: Act[] = [
  [1, 'post_sb', 50],
  [2, 'post_bb', 100],
];
const FLOP: Card[] = ['Qh', '7s', '2d'];
const TURN: Card[] = [...FLOP, 'Ad'];
const RIVER: Card[] = [...TURN, '9c'];

/** Three seats, button on 0, me on 0. */
function at({ hand = 'h1', street = 'PREFLOP', board = [], bets = {}, pots = [], acts = BLINDS, won = null, names = ['Mina', 'Ada', 'Rex'] }: Spot): MotionView {
  return {
    me: { seat: 0 },
    hand:
      hand === null
        ? null
        : { handId: hand, street, board, buttonSeat: 0, pots: pots.map((amount) => ({ amount })), actions: acts.map(([seat, type, added]) => ({ seat, type, added })) },
    seats: names.map((name, seat) => ({ seat, occupant: name === null ? null : { name, kind: 'human', inHand: hand === null ? null : { bet: bets[seat] ?? 0 } } })),
    result: won === null ? null : { pots: won.map((w) => ({ winners: w.map(([seat]) => seat), shares: w.map(([, amount]) => amount) })) },
  };
}

const START: Spot = { bets: { 1: 50, 2: 100 } };
const CALLED: Spot = { bets: { 0: 100, 1: 50, 2: 100 }, acts: [...BLINDS, [0, 'call', 100]] };
const ON_FLOP: Spot = { street: 'FLOP', board: FLOP, pots: [300], acts: [...CALLED.acts!, [1, 'call', 50], [2, 'check', 0]] };
const FLOP_BET: Spot = { ...ON_FLOP, bets: { 1: 200 }, acts: [...ON_FLOP.acts!, [1, 'bet', 200]] };
const ON_TURN: Spot = { ...ON_FLOP, street: 'TURN', board: TURN, acts: [...ON_FLOP.acts!, [0, 'check', 0]] };
const ON_RIVER: Spot = { ...ON_TURN, street: 'RIVER', board: RIVER, acts: [...ON_TURN.acts!, [0, 'check', 0]] };
const RUNOUT: Spot = { street: 'RUNOUT', pots: [2000], acts: [...BLINDS, [0, 'allin', 1000], [1, 'call', 950]] };

const CASES: [string, Spot | null, Spot, MotionEvent[] | null][] = [
  ['a new hand', { ...ON_RIVER, won: [[[0, 300]]] }, { ...START, hand: 'h2' }, [{ t: 'deal', seats: [1, 2, 0] }]],
  ['the first hand of a waiting table', { hand: null }, START, [{ t: 'deal', seats: [1, 2, 0] }]],
  ['the first hand with a player who sat down for it', { hand: null, names: ['Mina', 'Ada', null] }, START, [{ t: 'seatIn', seat: 2 }, { t: 'deal', seats: [1, 2, 0] }]],
  ['a player sits down between hands', { hand: null, names: ['Mina', null, null] }, { hand: null, names: ['Mina', 'Ada', null] }, [{ t: 'seatIn', seat: 1 }]],
  ['a seat changes hands', { hand: null }, { hand: null, names: ['Mina', 'Leo', 'Rex'] }, [{ t: 'seatIn', seat: 1 }]],
  ['a player leaves', { hand: null }, { hand: null, names: ['Mina', null, 'Rex'] }, []],
  ['a call', START, CALLED, [{ t: 'bet', seat: 0, before: 0 }]],
  ['a bet', ON_FLOP, FLOP_BET, [{ t: 'bet', seat: 1, before: 0 }]],
  ['a raise over an own bet', { ...FLOP_BET, bets: { 0: 600, 1: 200 }, acts: [...FLOP_BET.acts!, [0, 'raise', 600]] }, { ...FLOP_BET, bets: { 0: 600, 1: 1000 }, acts: [...FLOP_BET.acts!, [0, 'raise', 600], [1, 'raise', 800]] }, [{ t: 'bet', seat: 1, before: 200 }]],
  ['a check', ON_FLOP, { ...ON_FLOP, acts: [...ON_FLOP.acts!, [1, 'check', 0]] }, []],
  ['a fold', START, { ...START, acts: [...BLINDS, [0, 'fold', 0]] }, []],
  ['a check that closes preflop: bets collected, flop', { ...CALLED, bets: { 0: 100, 1: 100, 2: 100 }, acts: ON_FLOP.acts!.slice(0, -1) }, ON_FLOP, [
    { t: 'collect', chips: [{ seat: 0, amount: 100 }, { seat: 1, amount: 100 }, { seat: 2, amount: 100 }], back: null },
    { t: 'board', from: 0, to: 3 },
  ]],
  ['a call that closes the flop: its chips go in too, turn', FLOP_BET, { ...ON_TURN, pots: [700], acts: [...FLOP_BET.acts!, [2, 'call', 200]] }, [
    { t: 'bet', seat: 2, before: 0 },
    { t: 'collect', chips: [{ seat: 1, amount: 200 }, { seat: 2, amount: 200 }], back: null },
    { t: 'board', from: 3, to: 4 },
  ]],
  ['checked through to the river', ON_TURN, ON_RIVER, [{ t: 'board', from: 4, to: 5 }]],
  ['a fold-out win: the unmatched bet goes home, the pot to the winner', FLOP_BET, { ...FLOP_BET, street: 'COMPLETE', bets: {}, acts: [...FLOP_BET.acts!, [0, 'fold', 0]], won: [[[1, 300]]] }, [
    { t: 'collect', chips: [], back: { seat: 1, amount: 200 } },
    { t: 'win', pots: [[{ seat: 1, amount: 300 }]] },
  ]],
  ['an all-in called short: only the matched part is collected', { ...ON_FLOP, bets: { 1: 1000 }, acts: [...ON_FLOP.acts!, [1, 'allin', 1000]] }, { ...ON_FLOP, street: 'RUNOUT', pots: [1100], acts: [...ON_FLOP.acts!, [1, 'allin', 1000], [2, 'call', 400]] }, [
    { t: 'bet', seat: 2, before: 0 },
    { t: 'collect', chips: [{ seat: 1, amount: 400 }, { seat: 2, amount: 400 }], back: { seat: 1, amount: 600 } },
  ]],
  ['a showdown with a split main pot and a side pot', ON_RIVER, { ...ON_RIVER, street: 'COMPLETE', acts: [...ON_RIVER.acts!, [0, 'check', 0]], won: [[[0, 150], [2, 150]], [[1, 80]]] }, [
    { t: 'win', pots: [[{ seat: 0, amount: 150 }, { seat: 2, amount: 150 }], [{ seat: 1, amount: 80 }]] },
  ]],
  ['a runout street', RUNOUT, { ...RUNOUT, board: FLOP }, [{ t: 'board', from: 0, to: 3 }]],
  ['the last runout street brings the result', { ...RUNOUT, board: TURN }, { ...RUNOUT, street: 'COMPLETE', board: RIVER, won: [[[0, 2000]]] }, [
    { t: 'board', from: 4, to: 5 },
    { t: 'win', pots: [[{ seat: 0, amount: 2000 }]] },
  ]],
  // Jumps: views were missed, so nothing old is replayed.
  ['two streets in one view after an all-in', RUNOUT, { ...RUNOUT, board: TURN }, null],
  ['two actions in one view', START, { ...CALLED, bets: { 0: 100, 1: 100, 2: 100 }, acts: [...CALLED.acts!, [1, 'call', 50]] }, null],
  ['a reconnect in the middle of another hand', ON_FLOP, { ...FLOP_BET, hand: 'h2' }, null],
  ['a voided hand', FLOP_BET, { hand: null }, null],
  ['a step back in a replay: an action', FLOP_BET, ON_FLOP, null],
  ['a step back in a replay: a street', ON_TURN, { ...ON_FLOP, acts: ON_TURN.acts! }, null],
  ['a step back in a replay: the result', { ...ON_RIVER, street: 'COMPLETE', won: [[[0, 300]]] }, ON_RIVER, null],
  // The table was just opened.
  ['opened on a hand nobody has acted in', null, START, [{ t: 'deal', seats: [1, 2, 0] }]],
  ['opened in the middle of a hand', null, CALLED, null],
  ['opened on a waiting table', null, { hand: null }, null],
];

describe('diffViews', () => {
  it.each(CASES)('%s', (_, prev, next, events) => {
    expect(diffViews(prev === null ? null : at(prev), at(next))).toEqual(events);
  });

  it('pausing, a chat line or a clock tick is no event (session views)', () => {
    const view = fakeView('practice-my-turn');
    expect(diffViews(view, patchView(view, { room: { paused: true } }))).toEqual([]);
    const done = fakeView('showdown');
    expect(diffViews(done, patchView(done, { room: { phase: 'PAUSED', paused: true, countdownMs: null } }))).toEqual([]);
  });

  it('a hand that ends with bot reveals pays the pots as any other', () => {
    const done = fakeView('bot-reveal');
    const river = patchView(done, { room: { phase: 'IN_HAND' }, hand: { ...done.hand!, street: 'RIVER' }, result: null });
    expect(diffViews(river, done)).toEqual([{ t: 'win', pots: [[{ seat: 1, amount: 1250 }], [{ seat: 3, amount: 1000 }]] }]);
  });
});

describe('diffViews over the golden records', () => {
  const NAMES = ['01-example', '02-six-river', '03-arena', '07-heads-up', '08-side-pots', '09-preflop-ja'];

  it.each(NAMES)('%s: every step forward is played, every step back is a jump, and the chips add up', async (name) => {
    const decoded = await decodeShare(readRepoFile(`frontend/src/share/__golden__/v1/${name}.txt`).trim());
    if (!decoded.ok) throw new Error(decoded.code);
    const views = replayFrames(decoded.record).map((f) => motionView(decoded.record, f));
    let collected = 0;
    let shown = 0;
    let paid = 0;
    for (let i = 1; i < views.length; i += 1) {
      const events = diffViews(views[i - 1]!, views[i]!);
      expect(events, `step ${i}`).not.toBeNull();
      expect(diffViews(views[i]!, views[i - 1]!), `step ${i} back`).toBeNull();
      for (const e of events!) {
        if (e.t === 'collect') collected += e.chips.reduce((n, c) => n + c.amount, 0);
        if (e.t === 'board') shown += e.to - e.from;
        if (e.t === 'win') paid += e.pots.flat().reduce((n, c) => n + c.amount, 0);
      }
    }
    const total = decoded.record.pots.reduce((n, p) => n + p.amount, 0);
    expect({ collected, shown, paid }).toEqual({ collected: total, shown: decoded.record.board.length, paid: total });
  });
});
