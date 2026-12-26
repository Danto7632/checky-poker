// A-TBL-CREATE / A-TBL-REDUCE: the room state machine (SS4 practice part + SS9 + SS10, contract 1.0.4-p1).
//
// reduceTable(table, input, ctx) -> {table, effects} is pure: the shell owns timers, transport and sealing.
// Any input that is not a defined transition is DROPPED: the SAME table object comes back (state unchanged,
// deep-equal included) with an ERROR effect (E-ROOM-BAD-TRANSITION etc., silent) and, when the command carried a
// correlation number `c`, a local H.NACK{c, code}. Accepted commands with `c` get a local H.ACK{c}.
//
// Practice transitions (story 1-1 E-3 with the p1 changes F-JN-05 / W5-U2 and the lead's R0 decisions):
//   WAITING + START (>= 2 with chips)          -> IN_HAND              (< 2: E-ROOM-START-MIN-PLAYERS)
//   IN_HAND + PAUSE                            -> IN_HAND, paused (pending; the hand plays out, its timer runs)
//   IN_HAND(paused) + RESUME                   -> IN_HAND, pending pause cancelled (no notice)
//   hand ends with a pause pending             -> PAUSED + N-PAUSED (no countdown; hand/result stay)
//   BETWEEN_HANDS + PAUSE                      -> PAUSED + N-PAUSED at once (countdown cancelled)
//   PAUSED + RESUME / SIT in (>= 2 with chips) -> next hand + N-RESUMED (sits the sitting-out human back in;
//                                                 dropped while my stack is 0 — refill first, R0-L3)
//   any phase + SIT in while my stack is 0     -> dropped (R0-L16; the busted countdown included)
//   hand end (self/timeout) / countdown end (any reason), human SITTING_OUT -> PAUSED + N-PAUSED (W5-U2)
//   PAUSED (manual) + SIT out, SIT in          -> the SIT in resumes too (R0-L4: I sat back down myself)
//   IN_HAND + CLOSE after_hand -> CLOSING_AFTER_HAND -> CLOSED at hand end · IN_HAND + CLOSE now -> VOIDED, CLOSED
//   WAITING / BETWEEN_HANDS / PAUSED + CLOSE   -> CLOSED
//   CLOSED + anything, CLOSING_AFTER_HAND + CLOSE after_hand -> dropped (R0 m2)
// Friend rooms use the same PAUSE/RESUME rows (R0-L6) but not the sit-out rows (sitout_rule is practice only).
// Arena (story 3-1, pause_rule.arena F-JN-02, arena_start PH-21) — bots from TableConfig.arenaSeats, no host seat:
//   IN_HAND + PAUSE / VISIBILITY{hidden:true} -> pending; the bot request already out is applied, then PAUSED instead
//                                               of the next BOT_REQUEST (hand kept, no timer) + N-PAUSED
//   BETWEEN_HANDS + PAUSE / VISIBILITY hidden -> PAUSED now, the countdown left is kept
//   PAUSED + RESUME                            -> back where it stopped (that bot's turn, the runout, or the countdown
//                                               left) + N-RESUMED; VISIBILITY{hidden:false} changes nothing
//   ADD_BOT / UPDATE_BOT / REMOVE_BOT, SIT, REFILL, ACT, CHAT -> dropped (the arena's seats are fixed, no human)
// UPDATE_BOT during a hand the bot plays applies from the next hand (US29 AC3, N-BOT-NEXT-HAND{change:'update'}).
// Friend rooms add (story 2-1, contract 1.0.4-p3):
//   PEER_HELLO   admission (seating.ts)               PEER_GONE  seat kept, shown disconnected
//   PEER_MSG     G.ACT/SIT/REFILL/LEAVE/CANCEL_WAIT/CHAT/RESYNC from an admitted conn; G.HB changes nothing
//   ONLINE       OPENING -> WAITING on the first true; isolation freeze / resume / close (host-lost.ts)
//   LOCK, KICK, SET_BLINDS (pending to the next hand), SET_OPTION (practice too, MA-R1-07), UPDATE_BOT, REMOVE_BOT, CHAT
// A guest's G.ACT / G.CHAT is answered on its own conn with H.ACK{c} / H.NACK{c, code}, c = that envelope's s.
import { advanceRunout } from '../hand/runout';
import { applyActionWith } from '../hand/apply';
import { legalActions } from '../hand/legal';
import type { ErrorCode } from '../protocol/codes';
import { envelope } from '../protocol/envelope';
import type { Envelope, HostCommand, HostIdentity, TableConfig } from '../protocol/messages';
import { BOT_ENGINES, BOT_STYLES, PROVIDER_IDS, REACTIONS, SPECTATOR_CARDS, TOURNAMENT_MINUTES, type BotSpec, type EngineAction, type Reaction, type RoomKind, type SeatIndex } from '../protocol/view-types';
import { RECORD_LIMITS } from '../record/limits';
import { CheckyError } from '../util/checky-error';
import {
  afterHand,
  closeRoom,
  countdownEnd,
  dealNow,
  enterPaused,
  fastForward,
  guardInvariant,
  notice,
  noticeToSeat,
  startHand,
  voidRunningHand,
} from './between-hands';
import { maybeApplyBot } from './bots';
import { ChatRejected, humanChat } from './chat';
import { ISOLATION_TIMER, isolate, isolationExpired, reconnect } from './host-lost';
import { admit, botSeat, canShow, capacity, handRunning, kick, leave, peerGone, standUp, takeSeat } from './seating';
import { requestHandover, resumeTable, runHandover } from './handover';
import { eliminateNow, newTournament, reseatForRematch, seatsOpen, startTournament } from './tournament';
import { NEXT_HAND_TIMER, RUNOUT_DELAYS_MS, botTimerId, runoutTimerId, scheduleTurn } from './timers';
import { cloneTable, dealableSeats, emptyBotMemory, humanSeats, type Effect, type ReduceCtx, type Reduced, type TableInput, type TableSeat, type TableState } from './state';

const TURN_SECONDS: Record<Exclude<RoomKind, 'arena'>, readonly (number | null)[]> = {
  friend: [15, 30, 60],
  practice: [30, 60, null],
};

const posInt = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n > 0;
const nonNegInt = (n: unknown): boolean => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** Code points, the unit of the protocol validator and the import check (one unit on every side, review M-1). */
const codePoints = (s: string): number => [...s].length;

function validBotSpec(b: BotSpec): boolean {
  return (
    BOT_ENGINES.includes(b.engine) &&
    BOT_STYLES.includes(b.style) &&
    (b.provider === null || PROVIDER_IDS.includes(b.provider)) &&
    (b.model === null || (typeof b.model === 'string' && codePoints(b.model) <= RECORD_LIMITS.model)) &&
    typeof b.label === 'string' &&
    codePoints(b.label) >= 1 &&
    codePoints(b.label) <= RECORD_LIMITS.name
  );
}

/**
 * Arena seats (TableConfig.arenaSeats): 2..6 valid bot specs, no more than the seats, and only in an arena with no
 * transport and no host — anything else is an invalid init. Other room kinds must not carry them.
 */
function arenaSeatsOk(config: TableConfig, host: HostIdentity | null): boolean {
  const bots = config.arenaSeats;
  if (config.kind !== 'arena') return bots === undefined;
  return (
    Array.isArray(bots) &&
    bots.length >= 2 &&
    bots.length <= config.settings.seatCount &&
    bots.every(validBotSpec) &&
    config.transport === 'none' &&
    host === null
  );
}

/** A-TBL-CREATE. Throws CheckyError('E-ENG-INVALID-INIT') for any out-of-range setting (AF-01, RG1-M17-06). */
export function createTable(config: TableConfig, host: HostIdentity | null): TableState {
  const s = config.settings;
  const ok =
    ['friend', 'practice', 'arena'].includes(config.kind) &&
    ['p2p', 'none'].includes(config.transport) &&
    Number.isInteger(s.seatCount) &&
    s.seatCount >= 2 &&
    s.seatCount <= 6 &&
    posInt(s.sb) &&
    posInt(s.bb) &&
    s.bb >= s.sb &&
    posInt(s.startStack) &&
    (config.kind === 'arena' || TURN_SECONDS[config.kind].includes(s.turnSeconds)) &&
    nonNegInt(config.nextHandDelayMs) &&
    nonNegInt(config.nextHandDelayWithRevealMs) &&
    posInt(config.maxTimeoutStrikes) &&
    nonNegInt(config.botThinkMs[0]) &&
    nonNegInt(config.botThinkMs[1]) &&
    config.botThinkMs[0] <= config.botThinkMs[1] &&
    posInt(config.llmDecisionTimeoutMs) &&
    arenaSeatsOk(config, host) &&
    // ux37: watching cards, tournaments, a watching host and a handed-over room exist in friend rooms only.
    (s.spectatorCards === undefined || (config.kind === 'friend' && SPECTATOR_CARDS.includes(s.spectatorCards))) &&
    (s.tournamentMinutes === undefined || (config.kind === 'friend' && TOURNAMENT_MINUTES.includes(s.tournamentMinutes))) &&
    (config.hostWatches === undefined || (config.kind === 'friend' && config.hostWatches === true && host !== null)) &&
    (config.resume === undefined || (config.kind === 'friend' && host !== null)) &&
    (host === null || (typeof host.rpk === 'string' && typeof host.nick === 'string' && Number.isInteger(host.avatarSeed)));
  if (!ok) throw new CheckyError('E-ENG-INVALID-INIT');

  const seats: (TableSeat | null)[] = Array.from({ length: s.seatCount }, () => null);
  // A watching host has no seat; a handed-over room gets its seats (the host's included) from resumeTable.
  const hostSeated = host !== null && config.hostWatches !== true && config.resume === undefined;
  if (hostSeated) {
    seats[0] = {
      seat: 0,
      kind: 'human',
      rpk: host.rpk,
      nick: host.nick,
      avatarSeed: host.avatarSeed,
      isHost: true,
      status: 'ACTIVE',
      stack: s.startStack,
      strikes: 0,
      sitOutReason: null,
      connected: true,
      bot: null,
    };
  }
  // The arena's bots sit from the start, in order; the shell deals the first hand right after (arena_start).
  for (const [i, bot] of (config.arenaSeats ?? []).entries()) {
    seats[i] = {
      seat: i,
      kind: 'bot',
      rpk: null,
      nick: bot.label,
      avatarSeed: 1000 + i,
      isHost: false,
      status: 'ACTIVE',
      stack: s.startStack,
      strikes: 0,
      sitOutReason: null,
      connected: true,
      bot: { ...bot },
    };
  }
  const table: TableState = {
    config,
    // friend rooms open their relay first (OPENING, 2-1); practice and arena start WAITING.
    phase: config.kind === 'friend' ? 'OPENING' : 'WAITING',
    paused: false,
    closingAfterHand: false,
    locked: false,
    seats,
    hostSeat: hostSeated ? 0 : null,
    buttonSeat: null,
    handNo: 0,
    handsPlayed: 0,
    hand: null,
    handBots: [],
    handOwners: [],
    bots: emptyBotMemory(),
    nowMs: 0,
    turnDeadline: null,
    turnTimerId: null,
    countdownDeadline: null,
    pendingBot: null,
    pausedCountdownMs: null,
    appliedActs: [],
    voidedHandId: null,
    conns: {},
    hostId: host === null ? null : { ...host },
    tournament: newTournament(s),
    leftStacks: {},
    shown: [],
    fastForward: false,
    handover: null,
    kicked: [],
    pendingSettings: null,
    chatTail: [],
    lastChatMs: {},
    reactMs: {},
    isolation: null,
  };
  if (config.resume !== undefined) resumeTable(table, config.resume, host);
  return table;
}

/** Where an input's H.ACK / H.NACK goes: the local client (W.CMD.c) or the guest conn (its envelope s). */
interface Reply {
  to: string;
  c: number;
}

function replyOf(input: TableInput): Reply | null {
  if (input.t === 'HOST_CMD') return input.c === undefined ? null : { to: 'local', c: input.c };
  if (input.t === 'PEER_MSG' && (input.env.t === 'G.ACT' || input.env.t === 'G.CHAT' || input.env.t === 'G.TAKE_SEAT')) return { to: input.conn, c: input.env.s };
  return null;
}

const reject = (table: TableState, code: ErrorCode, reply: Reply | null): Reduced => ({
  table,
  effects: [{ t: 'ERROR', code }, ...(reply === null ? [] : [{ t: 'SEND' as const, to: reply.to, env: envelope('H.NACK', 0, { c: reply.c, code }) }])],
});
const ack = (reply: Reply): Effect => ({ t: 'SEND', to: reply.to, env: envelope('H.ACK', 0, { c: reply.c }) });

class Rejected extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
/** Drop the input: reduceTable returns the untouched original table. */
function no(code: ErrorCode = 'E-ROOM-BAD-TRANSITION'): never {
  throw new Rejected(code);
}

const actKey = (cmd: { handId: string; turnSeq: number; action: { seat: number } }): string =>
  `${cmd.handId}:${cmd.turnSeq}:${cmd.action.seat}`;

/** The idempotency key of an ACT from the host or a guest (a guest's seat is its conn's, never what it claims). */
function actKeyOf(table: TableState, input: TableInput): string | null {
  if (input.t === 'HOST_CMD' && input.cmd.t === 'ACT') return actKey(input.cmd);
  if (input.t === 'PEER_MSG' && input.env.t === 'G.ACT') {
    const seat = table.conns[input.conn]?.seat;
    return seat === null || seat === undefined ? null : actKey({ ...input.env.b, action: { seat } });
  }
  return null;
}

export function reduceTable(table: TableState, input: TableInput, ctx: ReduceCtx): Reduced {
  const reply = replyOf(input);
  // ACT idempotency (SS8 rule 4): the same (handId, turnSeq, seat) again is acknowledged and changes nothing.
  const key = actKeyOf(table, input);
  if (key !== null && table.appliedActs.includes(key)) return { table, effects: reply === null ? [] : [ack(reply)] };
  // G.HB is liveness only (the host main thread already timed it): no state, no views.
  if (input.t === 'PEER_MSG' && input.env.t === 'G.HB') return { table, effects: [] };
  const t = cloneTable(table);
  // Whole ms (R0-L14): the shell clock is performance.now(), and with a fractional `now` the turn-start remaining
  // (now + 60000) - now is 60000.000000000007 in ~1 of 40 turns, which projection's ceil would show as 60001.
  t.nowMs = Math.floor(ctx.clock.nowMs());
  const fx: Effect[] = [];
  let views = true;
  try {
    switch (input.t) {
      case 'HOST_CMD':
        command(t, fx, ctx, input.cmd);
        break;
      case 'PEER_HELLO':
        if (!friendOpen(t)) no();
        views = admit(t, fx, ctx, input.conn, input.hello);
        break;
      case 'PEER_MSG':
        if (!friendOpen(t)) no();
        peerMessage(t, fx, ctx, input.conn, input.env);
        break;
      case 'PEER_GONE':
        if (!friendOpen(t) || !peerGone(t, input.conn)) no();
        break;
      case 'ONLINE':
        online(t, fx, ctx, input.online);
        break;
      case 'TIMER':
        timer(t, fx, ctx, input.id);
        break;
      case 'BOT_DECISION': {
        // Only the request this room is waiting for (R0-L12): a late, repeated or foreign reqId changes nothing.
        const p = t.pendingBot;
        if (p === null || p.reqId !== input.reqId || p.arrived) no();
        p.arrived = true;
        p.decision = input.decision;
        if (input.code !== null) fx.push({ t: 'ERROR', code: input.code });
        maybeApplyBot(t, fx, ctx);
        break;
      }
      case 'VISIBILITY':
        // Arena only (practice never sends it, W5-U2); hidden = PAUSE, visible = nothing (no auto resume).
        if (t.config.kind !== 'arena' || !input.hidden) no();
        pause(t, fx);
        break;
    }
  } catch (e) {
    if (e instanceof Rejected || e instanceof ChatRejected) return reject(table, e.code, reply);
    if (e instanceof CheckyError && e.code !== 'E-ENG-INVARIANT') return reject(table, e.code, reply);
    throw e;
  }
  // SHOW lasts for the hand it was made in (ux37 rule 6): a new hand forgets it, whoever dealt it.
  if ((t.hand?.handId ?? null) !== (table.hand?.handId ?? null)) t.shown = [];
  // Views go out before the input's other messages (a notice, chat line or H.CLOSED lands on the view it refers to),
  // except for an admission: G.HELLO.reply is H.WELCOME + H.VIEW in that order, and H.WELCOME restarts that conn's
  // count (sequence_reset). For a conn the host already forgot (5 s silence) a view sent first goes out as s = 1,
  // which a guest still on its old count drops as stale (review R1-2 N3). Re-admission on the wire: H.WELCOME{s:1},
  // H.VIEW{s:2}; a new guest also gets its "joined" line in between.
  if (views) {
    if (input.t === 'PEER_HELLO') fx.push({ t: 'SEND_VIEWS', to: 'all' });
    else fx.unshift({ t: 'SEND_VIEWS', to: 'all' });
  }
  // A guest's H.ACK goes out BEFORE the views of the same input: its act() waits for the ACK and answers
  // E-ACT-STALE when a view shows the turn moved on first (ack_rules.G.ACT). Local commands keep ACK last (1-1).
  if (reply !== null) {
    if (reply.to === 'local') fx.push(ack(reply));
    else fx.unshift(ack(reply));
  }
  return { table: t, effects: fx };
}

/** Guest inputs exist only in an open friend room. */
const friendOpen = (t: TableState): boolean => t.config.kind === 'friend' && t.phase !== 'CLOSED';

function online(t: TableState, fx: Effect[], ctx: ReduceCtx, on: boolean): void {
  if (!friendOpen(t)) no();
  if (t.phase === 'OPENING') {
    if (!on) no();
    t.phase = 'WAITING'; // the relay registered (PH-06)
    return;
  }
  if (!(on ? reconnect(t, fx, ctx) : isolate(t, fx))) no();
}

/** PEER_MSG from an admitted conn (validated G.* — the shell already turned G.HELLO into PEER_HELLO). */
function peerMessage(t: TableState, fx: Effect[], ctx: ReduceCtx, conn: string, env: Envelope): void {
  const from = t.conns[conn];
  if (from === undefined) no(); // unknown, gone or rejected conn
  // A kicked conn stays mapped only so that its chat is answered E-CHAT-BLOCKED; it may still say goodbye.
  if (t.kicked.includes(from.rpk) && env.t !== 'G.CHAT' && env.t !== 'G.LEAVE') no();
  const seat = from.seat === null ? null : t.seats[from.seat] ?? null;
  switch (env.t) {
    case 'G.ACT':
      if (seat === null) no('E-ACT-NOT-YOUR-TURN'); // a waiting guest has no turn
      if (env.b.action.seat !== seat.seat) no('E-ACT-NOT-YOUR-TURN');
      seatAct(t, fx, ctx, seat, { handId: env.b.handId, turnSeq: env.b.turnSeq, action: env.b.action });
      return;
    case 'G.SIT':
      if (seat === null) no();
      sit(t, fx, ctx, seat, env.b.mode);
      return;
    case 'G.REFILL':
      if (seat === null) no('E-ROOM-REFILL-NOT-ALLOWED');
      refill(t, seat);
      return;
    case 'G.LEAVE':
      leave(t, fx, ctx, conn);
      return;
    case 'G.TAKE_SEAT':
      // Taken seat -> E-ROOM-SEATS-FULL (the screen says so); seated already, closed seats or no such seat -> transition.
      if (!takeSeat(t, conn, env.b.seat, env.b.entry)) no(seat === null && t.seats[env.b.seat] != null ? 'E-ROOM-SEATS-FULL' : 'E-ROOM-BAD-TRANSITION');
      return;
    case 'G.STAND_UP':
      if (seat === null) no();
      standUp(t, fx, ctx, seat.seat);
      return;
    case 'G.SHOW':
      if (seat === null) no();
      show(t, seat);
      return;
    case 'G.REACT':
      react(t, fx, from.rpk, seat?.seat ?? null, seat?.nick ?? from.nick, env.b.code);
      return;
    case 'G.CHAT': {
      const name = seat?.nick ?? from.nick;
      humanChat(t, fx, ctx, { rpk: from.rpk, seat: seat?.seat ?? null, name }, env.b.text);
      return;
    }
    case 'G.RESYNC':
      return; // the views below are the answer (the guest rate-limits it to one per 2 s)
    default:
      no('E-PROTO-UNKNOWN-TYPE'); // G.HELLO / G.PROBE never arrive here; an H.* cannot pass 'to_host'
  }
}

function timer(t: TableState, fx: Effect[], ctx: ReduceCtx, id: string): void {
  const hand = t.hand;
  if (id === ISOLATION_TIMER) {
    if (t.isolation === null) no();
    isolationExpired(t, fx);
    return;
  }
  if (id === NEXT_HAND_TIMER) {
    if (t.phase !== 'BETWEEN_HANDS' || t.countdownDeadline === null) no();
    countdownEnd(t, fx, ctx);
    return;
  }
  if (hand !== null && id === runoutTimerId(hand.handId) && hand.street === 'RUNOUT') {
    guardInvariant(t, fx, () => {
      const r = advanceRunout(hand);
      t.hand = r.state;
      afterHand(t, fx, ctx, r.events);
    });
    return;
  }
  if (t.pendingBot !== null && id === botTimerId(t.pendingBot.reqId)) {
    t.pendingBot.thinkDone = true;
    maybeApplyBot(t, fx, ctx);
    return;
  }
  if (hand !== null && id === t.turnTimerId && hand.toAct !== null) {
    timeout(t, fx, ctx, hand.toAct);
    return;
  }
  // A timer for a turn, request or hand that is gone: nothing to do.
  no();
}

/** SS9: on timeout check if possible, else fold — never call or bet (G-8). Three in a row -> SITTING_OUT. */
function timeout(t: TableState, fx: Effect[], ctx: ReduceCtx, seatIdx: number): void {
  const hand = t.hand!;
  const seat = t.seats[seatIdx]!;
  const legal = legalActions(hand, seatIdx)!;
  fx.push({ t: 'ERROR', code: 'E-ACT-TIMEOUT' });
  guardInvariant(t, fx, () => {
    const r = applyActionWith(hand, { seat: seatIdx, type: legal.check ? 'check' : 'fold' }, 'timeout');
    seat.strikes += 1;
    if (seat.strikes >= t.config.maxTimeoutStrikes && seat.status !== 'SITTING_OUT') {
      seat.status = 'SITTING_OUT';
      seat.sitOutReason = 'timeout';
      noticeToSeat(t, fx, seatIdx, 'N-SITOUT-STRIKES', { strikes: seat.strikes });
    }
    t.hand = r.state;
    afterHand(t, fx, ctx, r.events);
  });
}

function hostSeat(t: TableState): TableSeat {
  const s = t.hostSeat === null ? null : t.seats[t.hostSeat];
  return s ?? no();
}

const friendOnly = (t: TableState): void => {
  if (t.config.kind !== 'friend') no();
};

function command(t: TableState, fx: Effect[], ctx: ReduceCtx, cmd: HostCommand): void {
  const friend = t.config.kind === 'friend';
  // A closed room is final: no command may change it or produce a view (R0 m2).
  if (t.phase === 'CLOSED') no();
  switch (cmd.t) {
    case 'START': {
      if (t.phase !== 'WAITING') no();
      reseatForRematch(t);
      if (dealableSeats(t).length < 2) no('E-ROOM-START-MIN-PLAYERS');
      t.paused = false;
      if (t.tournament !== null) startTournament(t);
      startHand(t, fx, ctx);
      return;
    }
    case 'ADD_BOT': {
      if (t.phase === 'CLOSING_AFTER_HAND' || t.config.kind === 'arena') no();
      if (!seatsOpen(t)) no(); // a running tournament takes nobody in, bots included
      if (!validBotSpec(cmd.bot)) no('E-ENG-INVALID-INIT');
      // capacity_rule: the waiting list holds places too (M33-07, PH-04).
      const free = cmd.seat === null ? t.seats.findIndex((s) => s === null) : t.seats[cmd.seat] === null ? cmd.seat : -1;
      if (free < 0 || free >= t.seats.length || capacity(t) <= 0) no('E-ROOM-SEATS-FULL');
      const running = handRunning(t);
      t.seats[free] = botSeat(t, free, cmd.bot);
      if (running) notice(fx, 'N-BOT-NEXT-HAND', { seat: free, change: 'add' });
      return;
    }
    case 'UPDATE_BOT': {
      const bot = t.seats[cmd.seat];
      if (t.config.kind === 'arena' || bot === null || bot === undefined || bot.kind !== 'bot' || bot.leaving === true) no();
      if (!validBotSpec(cmd.bot)) no('E-ENG-INVALID-INIT');
      if (dealtInRunningHand(t, cmd.seat)) {
        // US29 AC3: the hand being played keeps the old style/model (its BotInput); the new spec starts next hand.
        bot.nextBot = { ...cmd.bot };
        notice(fx, 'N-BOT-NEXT-HAND', { seat: cmd.seat, change: 'update' });
        return;
      }
      bot.bot = { ...cmd.bot };
      bot.nick = cmd.bot.label;
      delete bot.nextBot;
      return;
    }
    case 'REMOVE_BOT': {
      const bot = t.seats[cmd.seat];
      if (t.config.kind === 'arena' || bot === null || bot === undefined || bot.kind !== 'bot' || bot.leaving === true) no();
      if (dealtInRunningHand(t, cmd.seat)) {
        bot.leaving = true; // plays this hand out (its request in flight included), leaves at its end
        notice(fx, 'N-BOT-NEXT-HAND', { seat: cmd.seat, change: 'remove' });
      } else {
        eliminateNow(t, cmd.seat); // between hands of a tournament: the bot is out (a no-op elsewhere)
        t.seats[cmd.seat] = null;
      }
      return;
    }
    case 'PAUSE':
      pause(t, fx);
      if (t.phase === 'PAUSED') runHandover(t, fx); // no countdown left that would do it
      return;
    case 'RESUME': {
      if (t.phase === 'IN_HAND' && t.paused) {
        t.paused = false; // cancel the pending pause (F-JN-05, R0-L6; the arena the same way)
        return;
      }
      if (t.phase !== 'PAUSED') no();
      if (t.config.kind === 'arena') resumeArena(t, fx, ctx);
      else resumeFromPause(t, fx, ctx);
      return;
    }
    case 'SIT':
      sit(t, fx, ctx, hostSeat(t), cmd.mode);
      return;
    case 'REFILL':
      refill(t, hostSeat(t));
      return;
    case 'TAKE_SEAT':
      if (!takeSeat(t, null, cmd.seat, cmd.entry)) no(t.hostSeat === null && t.seats[cmd.seat] != null ? 'E-ROOM-SEATS-FULL' : 'E-ROOM-BAD-TRANSITION');
      return;
    case 'STAND_UP':
      friendOnly(t);
      standUp(t, fx, ctx, hostSeat(t).seat);
      return;
    case 'SHOW':
      show(t, hostSeat(t));
      return;
    case 'REACT': {
      friendOnly(t);
      const me = t.hostSeat === null ? null : t.seats[t.hostSeat] ?? null;
      react(t, fx, t.hostId?.rpk ?? '', me?.seat ?? null, me?.nick ?? t.hostId?.nick ?? '', cmd.code);
      return;
    }
    case 'DEAL_NOW':
      if (!dealNow(t, fx, ctx)) no();
      return;
    case 'FAST_FORWARD':
      if (t.config.kind !== 'practice' || !fastForward(t, fx, ctx)) no();
      return;
    case 'HANDOVER':
      friendOnly(t);
      if (!requestHandover(t, fx, cmd.seat, cmd.leave)) no();
      return;
    case 'CLOSE': {
      const running = handRunning(t);
      if (running && cmd.mode === 'after_hand') {
        if (t.closingAfterHand) no(); // already closing: no second N-CLOSING-AFTER-HAND (R0 m2)
        t.closingAfterHand = true;
        t.phase = 'CLOSING_AFTER_HAND';
        notice(fx, 'N-CLOSING-AFTER-HAND');
        return;
      }
      // A live hand is voided: the running one, or an arena hand paused mid-way (it cannot finish while paused).
      const live = t.hand !== null && t.hand.street !== 'COMPLETE' && t.hand.street !== 'VOIDED';
      if (live) voidRunningHand(t, fx);
      closeRoom(t, fx, live ? 'host_closed_now' : 'host_closed');
      return;
    }
    case 'ACT':
      if (cmd.action.seat !== t.hostSeat) no('E-ACT-NOT-YOUR-TURN');
      seatAct(t, fx, ctx, hostSeat(t), cmd);
      return;
    case 'LOCK':
      friendOnly(t);
      if (t.locked === cmd.on) no();
      t.locked = cmd.on;
      return;
    case 'KICK':
      friendOnly(t);
      if (!kick(t, fx, ctx, cmd.seat)) no();
      return;
    case 'SET_BLINDS': {
      friendOnly(t);
      if (t.tournament !== null) no(); // its levels set the blinds
      if (!posInt(cmd.sb) || !posInt(cmd.bb) || cmd.bb < cmd.sb) no('E-ENG-INVALID-INIT');
      t.pendingSettings = { sb: cmd.sb, bb: cmd.bb }; // applied when the next hand starts (US7 AC3)
      notice(fx, 'N-BLINDS-NEXT', { sb: cmd.sb, bb: cmd.bb });
      return;
    }
    case 'SET_OPTION': {
      // Friend rooms (SS21) and practice (MA-R1-07: the practice menu's Bot chatter / Live odds). The next view carries
      // room.settings; N-SETTINGS goes to 'all' (practice: this device only). The arena has no such menu.
      if (t.config.kind === 'arena') no();
      const opt = { ...(cmd.liveEquity === undefined ? {} : { liveEquity: cmd.liveEquity }), ...(cmd.botChatter === undefined ? {} : { botChatter: cmd.botChatter }) };
      if (Object.keys(opt).length === 0) no();
      t.config = { ...t.config, settings: { ...t.config.settings, ...opt } };
      notice(fx, 'N-SETTINGS', opt);
      return;
    }
    case 'CHAT': {
      // Friend rooms only. Practice has no chat UI (no caller) and the arena no human; bot lines need no command.
      if (!friend) no();
      // A watching host chats too (ux37): its name is its identity, it has no seat.
      const me = t.hostSeat === null ? null : t.seats[t.hostSeat] ?? null;
      humanChat(t, fx, ctx, { rpk: t.hostId?.rpk ?? me?.rpk ?? '', seat: me?.seat ?? null, name: me?.nick ?? t.hostId?.nick ?? '' }, cmd.text);
      return;
    }
  }
}

/** An ACT for `me` (the host's own seat, or a guest's — the caller checked the seat is the sender's). */
function seatAct(t: TableState, fx: Effect[], ctx: ReduceCtx, me: TableSeat, cmd: { handId: string; turnSeq: number; action: EngineAction }): void {
  const hand = t.hand;
  if (hand === null || !handRunning(t)) no('E-ACT-STALE');
  if (cmd.handId !== hand.handId || cmd.turnSeq !== hand.turnSeq) no('E-ACT-STALE');
  // E-ACT-NOT-YOUR-TURN / E-ACT-ILLEGAL / E-ACT-AMOUNT propagate as CheckyError -> rejected, state unchanged.
  guardInvariant(t, fx, () => {
    const r = applyActionWith(hand, cmd.action, undefined);
    me.strikes = 0;
    t.appliedActs.push(actKey(cmd));
    t.hand = r.state;
    afterHand(t, fx, ctx, r.events);
  });
}

/** SIT for the host's seat (HostCommand) or a guest's (G.SIT). */
function sit(t: TableState, fx: Effect[], ctx: ReduceCtx, me: TableSeat, mode: 'out' | 'in'): void {
  if (mode === 'out') {
    if (me.status === 'SITTING_OUT') no();
    me.status = 'SITTING_OUT';
    me.sitOutReason = 'self';
    return;
  }
  if (me.status !== 'SITTING_OUT') no();
  // R0-L16: no chips, no sitting in — in every phase and room kind (the countdown too: a busted me is
  // SITTING_OUT(bust) from hand end). Otherwise the next hand is dealt around a 0-chip seat, in practice a
  // bots-only hand that pauses again. REFILL (D-P12) is the only way back.
  if (me.stack === 0) no();
  if (t.phase === 'PAUSED' && t.config.kind === 'practice') {
    // Covers the sit-out pause and, deliberately, a manual pause too (R0-L4).
    resumeFromPause(t, fx, ctx);
    return;
  }
  sitIn(me);
}

/** REFILL for the host's seat or a guest's (G.REFILL): stack 0 and no hand being played. */
function refill(t: TableState, me: TableSeat): void {
  // A tournament room never refills (ux37 rule 5): chips at 0 are an elimination.
  if (me.stack > 0 || handRunning(t) || t.tournament !== null) no('E-ROOM-REFILL-NOT-ALLOWED');
  me.stack = t.config.settings.startStack;
  // D-P12: a seat that sat out because it was busted is back from the next hand on.
  if (me.status === 'SITTING_OUT' && me.sitOutReason === 'bust') sitIn(me);
}


/**
 * SHOW (ux37 rule 6): friend rooms, after the hand is COMPLETE and before the next one, only cards I was dealt (by
 * identity, as verifyView reads it) that the table has not seen. Projection then puts them on my seat for everyone.
 */
function show(t: TableState, me: TableSeat): void {
  if (!canShow(t, me.seat)) no();
  t.shown.push(me.seat);
}

/** REACT (ux37 rule 7): anyone in the room, 2 per second per rpk; more are dropped without an error. Not recorded. */
const REACT_WINDOW_MS = 1000;
const REACT_MAX = 2;
function react(t: TableState, fx: Effect[], rpk: string, seat: SeatIndex | null, name: string, code: Reaction): void {
  if (!REACTIONS.includes(code)) no('E-PROTO-MALFORMED');
  const now = t.nowMs;
  const recent = (t.reactMs[rpk] ?? []).filter((ms) => now - ms < REACT_WINDOW_MS);
  if (recent.length >= REACT_MAX) {
    t.reactMs[rpk] = recent;
    return;
  }
  t.reactMs[rpk] = [...recent, now];
  fx.push({ t: 'SEND', to: 'all', env: envelope('H.REACT', 0, { seat, name, code }) });
}

function sitIn(seat: TableSeat): void {
  seat.status = 'ACTIVE';
  seat.sitOutReason = null;
  seat.strikes = 0;
}

/**
 * PAUSED -> next hand, deal if >= 2 seats have chips. Practice only (sitout_rule, James Q2 / R0-L3): RESUME also
 * sits my sitting-out seat back in, and a busted me (stack 0) must refill first — dealing a bots-only hand would
 * just pause again. The screen shows the refill CTA instead of Resume in that state. In a friend room RESUME
 * never changes anyone's seat status: guests who sat out stay out until they sit in themselves.
 */
function resumeFromPause(t: TableState, fx: Effect[], ctx: ReduceCtx): void {
  if (t.config.kind === 'practice') {
    if (humanSeats(t).some((s) => s.stack === 0)) no();
    for (const s of humanSeats(t)) if (s.status === 'SITTING_OUT') sitIn(s);
  }
  if (dealableSeats(t).length < 2) no('E-ROOM-START-MIN-PLAYERS');
  t.paused = false;
  startHand(t, fx, ctx);
  // An E-ENG-INVARIANT while dealing leaves the room PAUSED with the alert: then nothing was resumed.
  if (t.phase !== 'PAUSED') notice(fx, 'N-RESUMED');
}

/** `seat` was dealt into the hand being played (a change to it waits for the next hand). */
function dealtInRunningHand(t: TableState, seat: number): boolean {
  return handRunning(t) && t.hand !== null && t.hand.seats.some((p) => p.seat === seat);
}

/**
 * HOST_CMD PAUSE, and the arena's VISIBILITY{hidden:true}: pending while a hand is played (stops at its end; the arena
 * already before the next bot request), at once between hands — the arena keeping the countdown it has left.
 */
function pause(t: TableState, fx: Effect[]): void {
  if (t.phase === 'IN_HAND' && !t.paused) {
    t.paused = true;
    return;
  }
  if (t.phase !== 'BETWEEN_HANDS') no();
  const left = t.countdownDeadline === null ? null : Math.max(0, t.countdownDeadline - t.nowMs);
  enterPaused(t, fx, true);
  if (t.config.kind === 'arena') t.pausedCountdownMs = left;
}

/**
 * Arena PAUSED + RESUME (pause_rule.arena): continue from the stage it stopped at — the bot's turn (a new request:
 * the earlier one was applied before pausing), the all-in runout, or the countdown it had left. A room paused with no
 * hand to continue (an E-ENG-INVARIANT voided it, MA-R1-06) deals the next hand.
 */
function resumeArena(t: TableState, fx: Effect[], ctx: ReduceCtx): void {
  const hand = t.hand;
  if (hand !== null && hand.street !== 'COMPLETE' && hand.street !== 'VOIDED') {
    t.paused = false;
    t.phase = 'IN_HAND';
    if (hand.street === 'RUNOUT') fx.push({ t: 'TIMER_START', id: runoutTimerId(hand.handId), ms: RUNOUT_DELAYS_MS[1] });
    else scheduleTurn(t, fx, ctx);
    notice(fx, 'N-RESUMED');
    return;
  }
  if (t.pausedCountdownMs !== null) {
    t.paused = false;
    t.phase = 'BETWEEN_HANDS';
    t.countdownDeadline = t.nowMs + t.pausedCountdownMs;
    fx.push({ t: 'TIMER_START', id: NEXT_HAND_TIMER, ms: t.pausedCountdownMs });
    t.pausedCountdownMs = null;
    notice(fx, 'N-RESUMED');
    return;
  }
  resumeFromPause(t, fx, ctx);
}
