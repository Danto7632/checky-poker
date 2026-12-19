// computeMetrics (A-ANL-METRICS): the one function behind every number the product shows (SS20) — the rule bot,
// the LLM bot input, LiveOdds, review, coaching and the arena all call this, so a number means the same thing
// everywhere.
//
// precision 'display' = DV23 (exact, or Monte Carlo n = 10,000); 'bot' = N_BOT samples and a smaller exact
// budget so a bot decision stays inside 50 ms. `exactLimit` lets the metrics Worker lower the exact budget after
// an E-ANL-SLOW reply (D-S7); the sample counts are never lowered.
//
// metricsAt (A-ANL-METRICS-RECORD, SS20, story 4-2 AC-1) is the review path: it rebuilds, from a hand record, the
// MetricsView I had right before one of my own actions and hands it to the same computeMetrics, so a review number
// and a live number for the same spot are the same function (SS20 "one function"). Only what I knew then is read:
// the board dealt up to that street, the actions before it, the start stacks and my hole cards. Showdown cards, bot
// reveals, later actions and later board cards are never touched (metrics-at.test.ts removes them and expects the
// same result).
import { positionLabels } from '@checky/engine';
import type { Street } from '@checky/engine/protocol';
import type { Rng } from '@checky/engine/util';
import type { DecisionMetrics, MetricsPrecision, MetricsRecord, MetricsView } from '../bot/contract';
import { BOT_EXACT_LIMIT, computeEquity, DISPLAY_EXACT_LIMIT, DISPLAY_SAMPLES, N_BOT } from './equity';
import { potOdds, requiredEquity } from './pot-odds';
import { position } from './position';
import { effectiveStack, spr } from './spr';

/** N of "vs N random hands": opponents still in the hand (all-in included). */
export function countOpponents(view: MetricsView): number {
  let n = 0;
  for (const s of view.seats) {
    const o = s.occupant;
    if (o !== null && !o.isMe && o.inHand !== null && !o.inHand.folded) n += 1;
  }
  return n;
}

export function computeMetrics(
  view: MetricsView,
  opts: { precision: MetricsPrecision; rng: Rng; exactLimit?: number },
): DecisionMetrics {
  const hand = view.hand;
  const hole = view.me.holeCards;
  // Preconditions are caller bugs (architecture_compliance: a plain Error, no product error code).
  if (hand === null || hole === null) throw new Error('computeMetrics: needs a hand and my hole cards');
  const opponents = countOpponents(view);
  if (opponents === 0) throw new Error('computeMetrics: no opponent left in the hand');

  const display = opts.precision === 'display';
  const equity = computeEquity(hole, hand.board, opponents, {
    samples: display ? DISPLAY_SAMPLES : N_BOT,
    exactLimit: opts.exactLimit ?? (display ? DISPLAY_EXACT_LIMIT : BOT_EXACT_LIMIT),
    rng: opts.rng,
  });
  const odds = potOdds(view);
  const required = requiredEquity(odds);
  return {
    equity,
    potOdds: odds,
    requiredEquity: required,
    effectiveStack: effectiveStack(view),
    spr: spr(view),
    position: position(view),
    verdict: required === null ? null : equity.value >= required ? 'call_ok' : 'call_short',
    basis: 'vs_random_hands',
  };
}

/** Board cards dealt by the start of each betting street. */
const BOARD_AT: Partial<Record<Street, number>> = { PREFLOP: 0, FLOP: 3, TURN: 4, RIVER: 5 };

type ViewSeat = MetricsView['seats'][number];

/**
 * The MetricsView of `me.seat` right before `actions[actionIndex]`. Throws a plain Error (a caller bug, no product
 * code) unless that action is mine, is not a blind post, and comes while I am still in the hand: arena and
 * spectator records (me.seat null) have no decision of mine, and the review screen shows "You didn't act" there.
 */
export function viewAt(record: MetricsRecord, actionIndex: number): MetricsView {
  const target = record.actions[actionIndex];
  const mine = record.me.seat;
  const hole = record.me.holeCards;
  if (target === undefined || mine === null || hole === null || target.seat !== mine) throw new Error('metricsAt: not one of my actions');
  if (target.type === 'post_sb' || target.type === 'post_bb') throw new Error('metricsAt: a blind post is not a decision');
  const boardLen = BOARD_AT[target.street];
  if (boardLen === undefined || record.board.length < boardLen) throw new Error('metricsAt: the action is not on a dealt betting street');

  const before = record.actions.slice(0, actionIndex);
  const dealt = [...record.seats].sort((a, b) => a.seat - b.seat);
  if (!dealt.some((s) => s.seat === mine) || dealt.some((s) => s.seat < 0 || s.seat >= record.table.seatCount)) {
    throw new Error('metricsAt: seats do not match the table');
  }
  const labels = positionLabels(dealt.map((s) => s.seat), record.table.buttonSeat);
  const occupantOf = (seat: number, startStack: number): NonNullable<ViewSeat['occupant']> => {
    let committed = 0;
    let bet = 0;
    let folded = false;
    for (const a of before) {
      if (a.seat !== seat) continue;
      committed += a.added;
      if (a.street === target.street) bet += a.added;
      if (a.type === 'fold') folded = true;
    }
    return { isMe: seat === mine, stack: startStack - committed, inHand: { bet, folded, position: labels[seat] ?? '' } };
  };
  const occupants = new Map(dealt.map((s) => [s.seat, occupantOf(s.seat, s.startStack)]));
  const me = occupants.get(mine)!;
  if (me.inHand!.folded) throw new Error('metricsAt: I had already folded');

  // C = this street's highest total minus mine, capped by what I have left (an all-in for less is still a call).
  let streetHigh = 0;
  for (const o of occupants.values()) streetHigh = Math.max(streetHigh, o.inHand!.bet);
  const owe = Math.min(streetHigh - me.inHand!.bet, me.stack);
  return {
    me: { seat: mine, holeCards: [hole[0], hole[1]], legal: { call: owe > 0 ? { amount: owe, to: me.inHand!.bet + owe } : null } },
    seats: Array.from({ length: record.table.seatCount }, (_, seat): ViewSeat => ({ seat, occupant: occupants.get(seat) ?? null })),
    hand: {
      street: target.street,
      board: record.board.slice(0, boardLen),
      buttonSeat: record.table.buttonSeat,
      startStacks: dealt.map((s) => ({ seat: s.seat, stack: s.startStack })),
      actions: before.map((a) => ({ street: a.street, seat: a.seat, type: a.type, added: a.added })),
    },
  };
}

/**
 * True when my action at `actionIndex` answered the price by calling or folding (US33 AC3). The engine logs any
 * action that puts my last chip in as 'allin', a pressed Call included (engine hand/apply.ts), so an all-in that
 * adds no more than the price (C, already capped at my stack) is that call; one that adds more is a shove.
 */
function calledOrFolded(action: MetricsRecord['actions'][number], view: MetricsView): boolean {
  const price = view.me.legal?.call ?? null;
  return action.type === 'call' || action.type === 'fold' || (action.type === 'allin' && price !== null && action.added <= price.amount);
}

/**
 * Review metrics for one of my decisions (display precision). The verdict is given only where I actually called
 * (an all-in call included) or folded facing a price (US33 AC3): a bet, raise, shove or check gets verdict null
 * even when a call was open. `exactLimit` is the metrics Worker's E-ANL-SLOW knob, as in computeMetrics.
 */
export function metricsAt(record: MetricsRecord, actionIndex: number, rng: Rng, opts: { exactLimit?: number } = {}): DecisionMetrics {
  const view = viewAt(record, actionIndex);
  const m = computeMetrics(view, { precision: 'display', rng, ...(opts.exactLimit === undefined ? {} : { exactLimit: opts.exactLimit }) });
  return calledOrFolded(record.actions[actionIndex]!, view) ? m : { ...m, verdict: null };
}
