// A-PROJ-VIEW: the single exit (ADR-0002, D7). Every byte of game data that leaves the host Worker — guest
// messages, the host's own screen, bot input, self records (built from views) — is a projectView result.
//
// Visibility (api-contracts section 4 table):
//   own hole cards          me.holeCards (seat and bot viewers; never in seats[me].inHand.cards during the hand)
//   showdown                from street SHOWDOWN on, every live seat's cards (R12, no muck); never during RUNOUT
//   bots after the hand     at COMPLETE every bot dealt in shows its cards, folded bots included (D16)
//   arena spectator         all bot cards and thoughts as they happen, only when kind=arena, transport=none, no human
//                           seat (else DENIED); thoughts until the hand is COMPLETE, then only in result.botReveals
//   bot thoughts            result.botReveals once the hand is COMPLETE (sealed BotMemory, D16); never during a hand
//                           except to the arena spectator (arena.bots[].thoughts, fitted to one envelope)
//   shown (SHOW)            at COMPLETE the seats in TableState.shown, to every viewer but a bot (ux37 rule 6)
//   friend watchers         settings.spectatorCards: 'live' every dealt seat, 'after' from COMPLETE, else as a player
//   never                   the deck, undealt board cards, folded or unshown human cards, rpk, keys
// A hand's per-seat data belongs to the occupant dealt into it (TableSeat.dealt): a seat retaken between hands shows
// none of the finished hand as the newcomer's.
// A bot viewer gets exactly the seat view of its own seat (no other private information, SC9), except that human
// seats are named by their seat label 'Seat N' (bot_names, R1-L4: no human nickname reaches an LLM provider).
import { cardString } from '../cards/card';
import { rankLabel } from '../cards/evaluator';
import { legalActions } from '../hand/legal';
import { collectedPots } from '../hand/pots';
import type { HandSeatState, HandState } from '../hand/state';
import { envelope } from '../protocol/envelope';
import { MAX_ENVELOPE_BYTES } from '../protocol/validate';
import type { ArenaView, BotReveal, Card, HandResult, HandView, MetricsLite, Occupant, PlayerViewShape, SeatIndex, WatcherView } from '../protocol/view-types';
import { canShow } from '../table/seating';
import { seatsOpen, tournamentView } from '../table/tournament';
import type { TableState, Viewer } from '../table/state';
import { CheckyError } from '../util/checky-error';
import { utf8Encode } from '../util/utf8';
import { brandView, type PlayerView } from './brand';

const pair = (h: readonly [number, number]): [Card, Card] => [cardString(h[0]), cardString(h[1])];
const jsonBytes = (v: unknown): number => utf8Encode(JSON.stringify(v)).byteLength;
/** ArenaView.bots[].thoughts maxItems (validate.ts): one bot over it and the receiver refuses the whole view. */
const ARENA_THOUGHTS_MAX = 200;

/** arena condition (SS30 / SS7-AC2): checked here and only here. */
export function arenaAllowed(t: TableState): boolean {
  return t.config.kind === 'arena' && t.config.transport === 'none' && t.hostSeat === null && t.seats.every((s) => s === null || s.kind === 'bot');
}

/**
 * `seat`'s part in `hand`, or undefined when its current occupant was not dealt into it: between hands a seat can be
 * emptied and retaken while the finished hand stays on screen, and the newcomer must never get the cards, bets or
 * position dealt to the one before.
 */
function handSeatOf(t: TableState, hand: HandState | null, seat: SeatIndex): HandSeatState | undefined {
  return t.seats[seat]?.dealt === true ? hand?.seats.find((p) => p.seat === seat) : undefined;
}

/** Seats whose cards this viewer may see at this point of the hand. */
function revealedSeats(t: TableState, viewer: Viewer): Set<SeatIndex> {
  const hand = t.hand;
  const out = new Set<SeatIndex>();
  if (hand === null || hand.street === 'VOIDED') return out;
  if (hand.street === 'SHOWDOWN') for (const p of hand.seats) if (!p.folded) out.add(p.seat);
  if (hand.street === 'COMPLETE') {
    for (const x of hand.result?.showdown ?? []) out.add(x.seat);
    for (const p of hand.seats) if (t.seats[p.seat]?.kind === 'bot') out.add(p.seat);
    // SHOW (ux37 rule 6): for every person; a bot viewer gets nothing it did not get before.
    if (viewer.kind !== 'bot') for (const seat of t.shown) out.add(seat);
  }
  // Watching a friend room (ux37 rule 4): 'live' every dealt seat now, 'after' every dealt seat once COMPLETE.
  const cards = spectatorCards(t, viewer);
  if (cards === 'live' || (cards === 'after' && hand.street === 'COMPLETE')) for (const p of hand.seats) out.add(p.seat);
  return out;
}

/** The spectatorCards setting that applies to this viewer: only a person watching a friend room has one. */
function spectatorCards(t: TableState, viewer: Viewer): 'live' | 'after' | 'hidden' {
  if (viewer.kind !== 'watcher' || t.config.kind !== 'friend') return 'hidden';
  return t.config.settings.spectatorCards ?? 'hidden';
}

/** Friend rooms: the people watching, the host first when it watches. Never for a bot viewer (bot_names). */
function watchersOf(t: TableState, viewer: Viewer): WatcherView[] {
  const out: WatcherView[] = [];
  if (t.hostSeat === null && t.hostId !== null) {
    out.push({ name: t.hostId.nick, avatarSeed: t.hostId.avatarSeed, isMe: viewer.kind === 'watcher' && viewer.conn === null, isHost: true });
  }
  for (const [conn, c] of Object.entries(t.conns)) {
    if (c.seat !== null || t.kicked.includes(c.rpk)) continue;
    out.push({ name: c.nick, avatarSeed: c.avatarSeed, isMe: viewer.kind === 'watcher' && viewer.conn === conn, isHost: false });
  }
  return out;
}

/**
 * Whole ms left (turnMs, countdownMs are `int` in the contract — validateEnvelope rejects a fraction, R0-L14). The
 * host clock is performance.now(), so `deadline - now` is fractional; ceil keeps "time left" from showing as 0.
 * Example: deadline 60000.25, now 11583.45 -> 48417 (not 48416.8); deadline passed -> 0.
 */
function remaining(deadline: number | null, now: number): number | null {
  return deadline === null ? null : Math.ceil(Math.max(0, deadline - now));
}

function handView(t: TableState, hand: HandState): HandView {
  const toAct = hand.toAct;
  const humanTurn = toAct !== null && t.seats[toAct]?.kind === 'human';
  // An LLM bot's request out: its DV9 deadline. A rule bot, or no request out (paused, between hands): no clock.
  const botDeadline = toAct !== null && t.pendingBot?.seat === toAct && t.pendingBot.handId === hand.handId ? t.pendingBot.deadline : null;
  return {
    handId: hand.handId,
    no: t.handNo,
    street: hand.street,
    board: hand.board.map(cardString),
    buttonSeat: hand.buttonSeat,
    sbSeat: hand.sbSeat,
    bbSeat: hand.bbSeat,
    pots: hand.street === 'VOIDED' ? [] : collectedPots(hand),
    currentBet: hand.currentBet,
    toAct,
    turnSeq: hand.turnSeq,
    // Human turn: the turn timer (null when the room has no limit). LLM bot: DV9 left. Rule bot: no clock (AF-26).
    turnMs: humanTurn ? remaining(t.turnDeadline, t.nowMs) : remaining(botDeadline, t.nowMs),
    actions: hand.actions.map((a) => ({ ...a })),
    startStacks: hand.startStacks.map((x) => ({ ...x })),
  };
}

const metricsCopy = (m: MetricsLite | null): MetricsLite | null => (m === null ? null : { ...m, potOdds: m.potOdds === null ? null : [m.potOdds[0], m.potOdds[1]] });

/** Deep copies: a view never shares objects with the sealed memory (or with another viewer's view). */
const revealCopy = (r: BotReveal): BotReveal => ({
  ...r,
  holeCards: [r.holeCards[0], r.holeCards[1]],
  decisions: r.decisions.map((d) => ({ ...d, metrics: metricsCopy(d.metrics) })),
  chat: r.chat.map((c) => ({ ...c })),
});

function handResult(t: TableState, hand: HandState): HandResult {
  const r = hand.result!;
  return {
    handId: hand.handId,
    pots: r.pots.map((p) => ({ ...p, eligible: [...p.eligible], winners: [...p.winners], shares: [...p.shares] })),
    returned: hand.returned.map((x) => ({ ...x })),
    showdown: r.showdown.map((x) => {
      const p = hand.seats.find((s) => s.seat === x.seat)!;
      const best5 = x.best5.map(cardString) as [Card, Card, Card, Card, Card];
      return { seat: x.seat, cards: pair(p.hole), rank: rankLabel(x.rank), best5 };
    }),
    endStacks: r.endStacks.map((x) => ({ ...x })),
    // Assembled once at hand end from the sealed BotMemory, already within reveal_budget (D16, T2-012).
    botReveals: (t.bots.reveals ?? []).map(revealCopy),
  };
}

export function projectView(t: TableState, viewer: Viewer): PlayerView {
  if (viewer.kind === 'arena' && !arenaAllowed(t)) throw new CheckyError('E-PROJ-ARENA-DENIED');
  const meSeat = viewer.kind === 'seat' || viewer.kind === 'bot' ? viewer.seat : null;
  const hand = t.hand;
  const liveHand = hand !== null && hand.street !== 'VOIDED' ? hand : null;
  const revealed = revealedSeats(t, viewer);
  const arena = viewer.kind === 'arena';
  // A hand is being played (CLOSING_AFTER_HAND = IN_HAND that ends the room; an arena hand paused mid-way). Otherwise
  // `liveHand` is only the finished hand kept on screen (R0-L1), and stacks may have moved since: REFILL, D-P4 bot
  // refill (R0-L15).
  const playing =
    t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND' || (t.phase === 'PAUSED' && liveHand !== null && liveHand.street !== 'COMPLETE');

  const seats = t.seats.map((s, seat) => {
    if (s === null) return { seat, occupant: null };
    const hp = handSeatOf(t, liveHand, seat);
    const showCards = hp !== undefined && (revealed.has(seat) || (arena && s.kind === 'bot'));
    const occupant: Occupant = {
      kind: s.kind,
      // bot_names (R1-L4): an LLM provider never sees a human nickname; the label matches the screen's seat.sr {n}.
      name: viewer.kind === 'bot' && s.kind === 'human' ? `Seat ${seat + 1}` : s.nick,
      avatarSeed: s.avatarSeed,
      isHost: s.isHost,
      isMe: seat === meSeat,
      status: s.status,
      connected: s.connected,
      // While a hand is played the chips behind live in the hand state (table seats keep the start-of-hand stack);
      // otherwise the table seat stack, so a refill shows at once. inHand below keeps the finished hand's values.
      stack: playing && hp !== undefined ? hp.stack : s.stack,
      bot: s.bot === null ? null : { engine: s.bot.engine, provider: s.bot.provider, model: s.bot.model, label: s.bot.label, style: s.bot.style },
      inHand:
        hp === undefined
          ? null
          : {
              bet: hp.bet,
              committed: hp.committed,
              folded: hp.folded,
              allIn: hp.allIn,
              position: liveHand!.positions[seat] ?? '',
              cards: showCards ? pair(hp.hole) : null,
              lastActionIndex: hp.lastActionIndex,
            },
    };
    return { seat, occupant };
  });

  const mine = meSeat === null ? undefined : handSeatOf(t, liveHand, meSeat);
  const meTable = meSeat === null ? null : t.seats[meSeat] ?? null;
  const betweenHands = t.phase === 'BETWEEN_HANDS' || t.phase === 'PAUSED' || t.phase === 'WAITING';
  const shape: PlayerViewShape = {
    pv: '1',
    room: {
      kind: t.config.kind,
      phase: t.phase,
      lang: t.config.lang,
      settings: { ...t.config.settings },
      pendingSettings: t.pendingSettings === null ? null : { ...t.pendingSettings },
      locked: t.locked,
      paused: t.paused,
      closingAfterHand: t.closingAfterHand,
      handsPlayed: t.handsPlayed,
      countdownMs: t.phase === 'BETWEEN_HANDS' ? remaining(t.countdownDeadline, t.nowMs) : null,
      hostSeat: t.hostSeat,
      // ux37: friend rooms only, and nothing new for a bot viewer.
      ...(t.config.kind === 'friend' && viewer.kind !== 'bot'
        ? { watchers: watchersOf(t, viewer), seatsOpen: seatsOpen(t), tournament: tournamentView(t) }
        : {}),
    },
    me: {
      // A watching host (conn null) keeps the host role: every room command but its own seat's still works.
      role:
        viewer.kind === 'arena' || (viewer.kind === 'watcher' && viewer.conn !== null)
          ? 'spectator'
          : viewer.kind === 'watcher' || meSeat === t.hostSeat
            ? 'host'
            : 'player',
      seat: meTable === null ? null : meSeat,
      status: meTable?.status ?? null,
      holeCards: mine === undefined ? null : pair(mine.hole),
      legal: liveHand !== null && meSeat !== null && liveHand.toAct === meSeat ? legalActions(liveHand, meSeat) : null,
      canRefill: meTable !== null && meTable.stack === 0 && betweenHands && t.tournament === null,
      timeoutStrikes: meTable?.strikes ?? 0,
      ...(t.config.kind === 'friend' && viewer.kind === 'seat' ? { canShow: canShow(t, viewer.seat) } : {}),
    },
    seats,
    hand: hand === null || t.phase === 'WAITING' ? null : handView(t, hand),
    // BETWEEN_HANDS and a PAUSED entered at hand end (F-JN-05); also CLOSED right after "close after this hand",
    // so the last hand still reaches the record builder (impl-notes reading R-1).
    result: hand !== null && hand.street === 'COMPLETE' && (t.phase === 'BETWEEN_HANDS' || t.phase === 'PAUSED' || t.phase === 'CLOSED') ? handResult(t, hand) : null,
    arena: arena ? arenaView(t, liveHand) : null,
  };
  if (arena) fitArenaThoughts(shape);
  return brandView(shape);
}

/**
 * The arena spectator's extra (ArenaView): every bot's cards of the live hand and its thoughts as they were made.
 * From COMPLETE the thoughts are empty (lead R2-L2 option A): result.botReveals carries the same decisions within
 * reveal_budget, and carrying them twice made the hand-end view pass 64 KB (Thomas R2 m-1: 65,990 B).
 */
function arenaView(t: TableState, liveHand: HandState | null): ArenaView {
  const ended = liveHand?.street === 'COMPLETE';
  return {
    bots: t.seats.flatMap((s, seat) => {
      if (s === null || s.kind !== 'bot') return [];
      const hp = handSeatOf(t, liveHand, seat);
      const thoughts = hp === undefined || ended ? [] : (t.bots.seats[seat]?.decisions ?? []);
      return [
        {
          seat,
          holeCards: hp === undefined ? null : pair(hp.hole),
          thoughts: thoughts.map((d) => ({ actionIndex: d.actionIndex, street: d.street, text: d.thought, fallback: d.fallback, metrics: metricsCopy(d.metrics) })),
        },
      ];
    }),
  };
}

/**
 * Fits the in-hand arena thoughts into one envelope (lead R2-L2, Thomas R2 m-1: 83 decisions reached 79,955 B). The
 * thoughts get only the room the rest of the view leaves under MAX_ENVELOPE_BYTES (counted with the largest `s`), so
 * they never make an arena view too big to deliver; at most ARENA_THOUGHTS_MAX per bot.
 * The oldest go first, across bots in action order, and each bot's newest stays (ArenaMiniOdds reads it). Not the
 * reveal_budget order (longest first): that could cut a thought in the very view that first carries it, and the feed
 * keeps the first copy of each handId:seat:actionIndex — so here every thought arrives whole once, in the view of its
 * decision, and later views may leave it out.
 * Example: six LLM bots, 200-character ja thoughts, a 500-action hand (the 100 BB worst case) -> the newest ~26 per
 * view. If even the newest per bot do not fit, the view is left as is (the 64 KB guards drop it, fail-closed).
 */
function fitArenaThoughts(shape: PlayerViewShape): void {
  const bots = shape.arena?.bots ?? [];
  const bare: PlayerViewShape = { ...shape, arena: { bots: bots.map((b) => ({ ...b, thoughts: [] })) } };
  const room = MAX_ENVELOPE_BYTES - jsonBytes(envelope('H.VIEW', Number.MAX_SAFE_INTEGER, { view: brandView(bare) }));
  const count = bots.map((b) => b.thoughts.length);
  // What the thoughts add to `bare`: each one's JSON and the commas between them. Each bot's newest is never a
  // candidate, so dropping one always removes exactly one comma too.
  let size = 0;
  const candidates: { bot: number; actionIndex: number; bytes: number }[] = [];
  bots.forEach((b, bot) =>
    b.thoughts.forEach((th, k) => {
      const bytes = jsonBytes(th);
      size += bytes + (k > 0 ? 1 : 0);
      if (k < b.thoughts.length - 1) candidates.push({ bot, actionIndex: th.actionIndex, bytes });
    }),
  );
  if (size <= room && count.every((n) => n <= ARENA_THOUGHTS_MAX)) return;
  // actionIndex is the hand's action-log index: unique across seats and in the order the decisions were made.
  candidates.sort((a, b) => a.actionIndex - b.actionIndex);
  const dropped = new Set<number>();
  for (const c of candidates) {
    if (size <= room && count[c.bot]! <= ARENA_THOUGHTS_MAX) continue;
    size -= c.bytes + 1;
    count[c.bot]! -= 1;
    dropped.add(c.actionIndex);
  }
  for (const b of bots) b.thoughts = b.thoughts.filter((th) => !dropped.has(th.actionIndex));
}
