// What happened between two table views, as the motion events of motion-spec section 2 (TableMotion plays them). Pure:
// no DOM, no clock. The rule is "one step or nothing": views normally arrive one action or one street at a time, so a
// difference of more than that means views were missed (a reconnect, a replay jump) and the answer is null — show the
// final state, animate nothing. Going backwards (the replay's previous step) is null too.
//
// One step can hold several events: the call that closes the river is bet + collect + win in a single view, and the
// last street of an all-in runout is board + win.
//
// The input is the part of PlayerView it reads, so a replay frame can be compared the same way (ReplayStage).
import type { ActionLogEntry, Card, PotView, ResultPot, Street } from '@checky/engine/protocol';

export interface MotionView {
  me: { seat: number | null };
  hand: {
    handId: string;
    street: Street;
    board: readonly Card[];
    buttonSeat: number;
    pots: readonly Pick<PotView, 'amount'>[];
    actions: readonly Pick<ActionLogEntry, 'seat' | 'type' | 'added'>[];
  } | null;
  seats: readonly { seat: number; occupant: { name: string; kind: string; inHand: { bet: number } | null } | null }[];
  result: { pots: readonly Pick<ResultPot, 'winners' | 'shares'>[] } | null;
}

export interface Chips {
  seat: number;
  amount: number;
}

export type MotionEvent =
  /** M-SEAT-IN: someone took this seat. */
  | { t: 'seatIn'; seat: number }
  /** M-DEAL: the dealt seats, first card first (left of the button, then clockwise). */
  | { t: 'deal'; seats: number[] }
  /** M-BET: chips went in. `before` = this seat's bet until now (> 0: a pill was already there). When the same action
   *  closed the street its pill is gone again, and `collect` carries the chips. */
  | { t: 'bet'; seat: number; before: number }
  /** M-POT: the street's bets go to the pot; `back` is the part nobody matched, which returns to its owner. */
  | { t: 'collect'; chips: Chips[]; back: Chips | null }
  /** M-BOARD: board cards [from, to) are new. */
  | { t: 'board'; from: number; to: number }
  /** M-WIN: one entry per pot, main pot first, each with its winners' shares. */
  | { t: 'win'; pots: Chips[][] };

type Hand = NonNullable<MotionView['hand']>;

const isBlind = (type: ActionLogEntry['type']): boolean => type === 'post_sb' || type === 'post_bb';
const sum = (xs: readonly { amount: number }[]): number => xs.reduce((n, x) => n + x.amount, 0);
/** 0, 3, 4, 5 cards -> 0, 1, 2, 3 streets. */
const streets = (board: readonly Card[]): number => Math.max(0, board.length - 2);

/** Dealt, and nobody has acted yet. */
function justDealt(view: MotionView): boolean {
  return view.hand !== null && view.hand.board.length === 0 && view.result === null && view.hand.actions.every((a) => isBlind(a.type));
}

function deal(view: MotionView, hand: Hand): MotionEvent {
  const n = view.seats.length;
  const fromButton = (seat: number) => (seat - hand.buttonSeat - 1 + n) % n;
  const seats = view.seats.filter((s) => s.occupant?.inHand != null).map((s) => s.seat);
  return { t: 'deal', seats: seats.sort((a, b) => fromButton(a) - fromButton(b)) };
}

function seatIns(prev: MotionView, next: MotionView): MotionEvent[] {
  return next.seats.flatMap(({ seat, occupant }) => {
    const before = prev.seats.find((s) => s.seat === seat)?.occupant ?? null;
    const same = occupant === null || (before !== null && before.name === occupant.name && before.kind === occupant.kind);
    return same ? [] : [{ t: 'seatIn' as const, seat }];
  });
}

/**
 * The street's bets going to the pot, when this step emptied every bet. What the pots did not grow by was not matched
 * and went back to the biggest bettor; the amount is read off the view's own pots, never worked out from the rules.
 */
function collect(prev: MotionView, next: MotionView, paid: Chips | null): MotionEvent[] {
  if (next.seats.some((s) => (s.occupant?.inHand?.bet ?? 0) > 0)) return [];
  const out = prev.seats
    .map((s) => ({ seat: s.seat, amount: (s.occupant?.inHand?.bet ?? 0) + (paid?.seat === s.seat ? paid.amount : 0) }))
    .filter((c) => c.amount > 0);
  if (out.length === 0) return [];
  const top = out.reduce((a, b) => (b.amount > a.amount ? b : a));
  const unmatched = Math.min(top.amount, Math.max(0, sum(out) - (sum(next.hand?.pots ?? []) - sum(prev.hand?.pots ?? []))));
  const chips = out.map((c) => (c === top ? { ...c, amount: c.amount - unmatched } : c)).filter((c) => c.amount > 0);
  return [{ t: 'collect', chips, back: unmatched > 0 ? { seat: top.seat, amount: unmatched } : null }];
}

/** The events of the step from `prev` to `next` in playing order; [] = nothing to show, null = jump to the final state.
 *  `prev` null = the table was just opened: only a hand that has not started to be played is dealt. */
export function diffViews(prev: MotionView | null, next: MotionView): MotionEvent[] | null {
  const hand = next.hand;
  if (prev === null) return hand !== null && justDealt(next) ? [deal(next, hand)] : null;
  const seated = seatIns(prev, next);
  if (hand === null) return prev.hand === null ? seated : null;
  if (hand.handId !== prev.hand?.handId) return justDealt(next) ? [...seated, deal(next, hand)] : null;

  const before = prev.hand;
  const acted = hand.actions.slice(before.actions.length);
  const dealt = streets(hand.board) - streets(before.board);
  const back = hand.actions.length < before.actions.length || dealt < 0 || (prev.result !== null && next.result === null);
  if (back || acted.length > 1 || dealt > 1 || hand.street === 'VOIDED') return null;

  const events = seated;
  const last = acted[0];
  const paid = last !== undefined && last.added > 0 && !isBlind(last.type) ? { seat: last.seat, amount: last.added } : null;
  if (paid !== null) events.push({ t: 'bet', seat: paid.seat, before: prev.seats.find((s) => s.seat === paid.seat)?.occupant?.inHand?.bet ?? 0 });
  events.push(...collect(prev, next, paid));
  if (dealt === 1) events.push({ t: 'board', from: before.board.length, to: hand.board.length });
  if (prev.result === null && next.result !== null) {
    events.push({ t: 'win', pots: next.result.pots.map((p) => p.winners.map((seat, i) => ({ seat, amount: p.shares[i] ?? 0 })).filter((c) => c.amount > 0)) });
  }
  return events;
}
