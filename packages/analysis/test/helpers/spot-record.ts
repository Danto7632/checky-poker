// Test fixture builder for metricsAt (story 4-2 AC-1, AC-2, AC-4): a spot (helpers/spot.ts) -> a full HandRecordV1
// whose action `at` is my decision at the end of that spot.
//
// The record holds the spot's action log, then my action, then one later action by another seat; its board is
// completed to five cards; showdown and botReveals carry other seats' hole cards. Everything after `at` is
// information I did not have when I acted, so metricsAt must give the same result with or without it
// (`withoutFuture` strips it, `poisonFuture` swaps it). Cards for the future are the first unused cards of a fixed
// deck order, so every record is the same on every run.
import type { ActionLogEntry, Card, EngineActionType } from '@checky/engine/protocol';
import type { HandRecordV1, RecordMode } from '@checky/engine/record';
import { buildSpot, type SpotSpec } from './spot';

const DECK: Card[] = [...'AKQJT98765432'].flatMap((r) => [...'shdc'].map((s) => `${r}${s}` as Card));
const BOARD_AT: Record<string, number> = { PREFLOP: 0, FLOP: 3, TURN: 4, RIVER: 5 };

export interface SpotRecord {
  record: HandRecordV1;
  /** Index of my decision in record.actions. */
  at: number;
}

/** The first `n` cards of the deck order that are not in `used`. */
function unused(used: ReadonlySet<string>, n: number, skip = 0): Card[] {
  return DECK.filter((c) => !used.has(c)).slice(skip, skip + n);
}

/**
 * `mine` is the action I take at the decision. Its amount comes from the spot's legal actions (call to the price,
 * bet/raise to the minimum, all-in to my stack); metricsAt never reads it.
 */
export function spotRecord(spec: SpotSpec, mine: EngineActionType, mode: RecordMode = 'practice'): SpotRecord {
  const { view, legal } = buildSpot(spec);
  const hand = view.hand!;
  const log = hand.actions;
  const at = log.length;
  const meSeat = view.seats.find((s) => s.seat === spec.me)!.occupant!;
  const myBet = meSeat.inHand!.bet;
  const to =
    mine === 'call'
      ? legal.call!.to
      : mine === 'bet'
        ? legal.bet!.min
        : mine === 'raise'
          ? legal.raise!.minTo
          : mine === 'allin'
            ? legal.allIn!.to
            : myBet;
  const myEntry: ActionLogEntry = { i: at, street: hand.street, seat: spec.me, type: mine, to, added: to - myBet };
  const other = view.seats.find((s) => s.seat !== spec.me && s.occupant?.inHand?.folded === false)!;
  const later: ActionLogEntry = { i: at + 1, street: hand.street, seat: other.seat, type: 'fold', to: other.occupant!.inHand!.bet, added: 0 };

  const used = new Set<string>([...spec.hole, ...hand.board]);
  const board = [...hand.board, ...unused(used, 5 - hand.board.length)];
  for (const c of board) used.add(c);
  const [a, b, c, d] = unused(used, 4);
  const dealt = hand.startStacks.map((s) => s.seat);
  const others = dealt.filter((s) => s !== spec.me);

  const record: HandRecordV1 = {
    v: 1,
    id: `spot-${mode}`,
    handId: `spot-${mode}`,
    no: mode === 'shared' ? null : 1,
    playedAt: '2026-12-18T00:00:00.000Z',
    mode,
    lang: spec.lang ?? 'en',
    appVersion: 'test',
    table: { seatCount: view.seats.length, sb: spec.sb ?? 50, bb: spec.bb ?? 100, buttonSeat: hand.buttonSeat, sbSeat: hand.sbSeat, bbSeat: hand.bbSeat },
    seats: hand.startStacks.map(({ seat, stack }) =>
      seat === spec.me
        ? { seat, kind: 'me' as const, name: mode === 'shared' ? 'Hero' : 'Me', bot: null, startStack: stack }
        : { seat, kind: 'bot' as const, name: `Bot ${seat}`, bot: { engine: 'rule' as const, provider: null, model: null, label: `Bot ${seat}`, style: 'balanced' as const }, startStack: stack },
    ),
    me: { seat: spec.me, holeCards: spec.hole },
    actions: [...log, myEntry, later],
    board,
    showdown: [{ seat: others[0]!, cards: [a!, b!], rank: 'high_card' }],
    pots: [],
    returned: [],
    endStacks: [],
    botReveals: [
      {
        seat: others[others.length - 1]!,
        name: 'Bot',
        engine: 'rule',
        provider: null,
        model: null,
        style: 'balanced',
        holeCards: [c!, d!],
        decisions: [{ actionIndex: at + 1, street: hand.street, action: 'fold', amount: 0, thought: 'later', metrics: null, fallback: false, fallbackCode: null }],
        chat: [],
      },
    ],
    botChat: [{ seat: others[0]!, actionIndex: at + 1, text: 'later' }],
    coaching: null,
    shared: mode === 'shared' ? { importedAt: '2026-12-18T00:00:00.000Z', anonymized: true } : null,
  };
  return { record, at };
}

/** The record cut back to what was known at decision `at`: no showdown, reveals, chat, later actions or later board. */
export function withoutFuture({ record, at }: SpotRecord): HandRecordV1 {
  const street = record.actions[at]!.street;
  return {
    ...record,
    actions: record.actions.slice(0, at + 1),
    board: record.board.slice(0, BOARD_AT[street]),
    showdown: [],
    botReveals: [],
    botChat: [],
  };
}

/** The same record with different future cards (later board, showdown and revealed hands) and more later actions. */
export function poisonFuture({ record, at }: SpotRecord): HandRecordV1 {
  const street = record.actions[at]!.street;
  const known = record.board.slice(0, BOARD_AT[street]);
  const used = new Set<string>([...record.me.holeCards!, ...known]);
  const fresh = unused(used, 9, 3); // skip the cards spotRecord picked first, so every future card changes
  const board = [...known, ...fresh.slice(0, 5 - known.length)];
  const rest = fresh.slice(5 - known.length);
  return {
    ...record,
    board,
    showdown: record.showdown.map((s) => ({ ...s, cards: [rest[0]!, rest[1]!] })),
    botReveals: record.botReveals.map((r) => ({ ...r, holeCards: [rest[2]!, rest[3]!] })),
    actions: [...record.actions, ...record.actions.slice(at + 1).map((a, k) => ({ ...a, i: record.actions.length + k, type: 'allin' as const, to: 99999, added: 99999 }))],
  };
}
