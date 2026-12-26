// TableState, inputs and effects (api.engine.table.v1). One table = one room run by the host Worker.
//
// TableState holds no card and no bot thought outside `hand` and `bots` (the two parts the shell seals between
// reducer calls, ADR-0003): seats, stacks, nicknames, rpk and timer deadlines are plain. Time never comes from a global clock: each input
// records ctx.clock.nowMs(), floored to whole ms, in `nowMs`; timers store absolute deadlines on that clock, and
// projection reports "deadline - nowMs" as the remaining ms — an int (api-contracts section 0: remaining time,
// never absolute time, on the wire; R0-L14).
import type { HandState } from '../hand/state';
import type { ErrorCode } from '../protocol/codes';
import type { Envelope, HostCommand, HostIdentity, MessageBodies, RoomHandover, TableConfig } from '../protocol/messages';
import type { ActionType, BotReveal, BotSpec, ChatLine, EngineActionType, MetricsLite, RoomPhase, SeatIndex, SeatStatus, Street, TournamentPlace } from '../protocol/view-types';
import type { Rng } from '../util/rng';

export interface Clock {
  nowMs(): number;
}

/** Why a seat is SITTING_OUT: D-P12 brings a busted seat back automatically after a refill, the others not. */
export type SitOutReason = 'self' | 'timeout' | 'bust';

export interface TableSeat {
  seat: SeatIndex;
  kind: 'human' | 'bot';
  /** Room player key (humans). Never projected, never logged. */
  rpk: string | null;
  nick: string;
  avatarSeed: number;
  isHost: boolean;
  status: SeatStatus;
  stack: number;
  /** Consecutive turn timeouts (DV6). */
  strikes: number;
  sitOutReason: SitOutReason | null;
  connected: boolean;
  bot: BotSpec | null;
  /** Leaves the table when the running hand ends (a guest who left or was kicked mid-hand, a bot removed). */
  leaving?: true;
  /** UPDATE_BOT during a hand this bot plays: the new spec (and label) from the next hand on (US29 AC3). */
  nextBot?: BotSpec;
  /**
   * This occupant was dealt into `TableState.hand` (set by startHand). A seat emptied after the deal and taken by
   * someone new (between hands) carries no flag, so the finished hand's seat data — its cards above all — is never
   * shown as the newcomer's. Never projected.
   */
  dealt?: true;
}

/** A friend-room connection the host admitted: seated (`seat`) or watching (`seat` null). Everyone comes in watching. */
export interface TableConn {
  rpk: string;
  /** The name shown at the table, already made unique in the room. */
  nick: string;
  avatarSeed: number;
  seat: SeatIndex | null;
}

/** A tournament of this room (settings.tournamentMinutes). null in every other room. */
export interface TournamentState {
  running: boolean;
  finished: boolean;
  /** 1-based. */
  level: number;
  /** Blinds of level 1: every level is a multiple of them. */
  baseSb: number;
  baseBb: number;
  /** End of the current level on the table clock; null while the room is paused or nothing runs. */
  levelDeadline: number | null;
  /** Left on the level clock while it stands still (paused). */
  levelLeftMs: number | null;
  entrants: number;
  /** Players out so far, best place first. */
  places: TournamentPlace[];
  /** Who started it, less those who left on their own: they get their seats back when it is played again. */
  cast: TournamentEntrant[];
}

export interface TournamentEntrant {
  seat: SeatIndex;
  /** null for a bot. */
  rpk: string | null;
  bot: BotSpec | null;
}

/** The host lost every relay and guest frame (W.ONLINE false, SS12 rule 2): timers frozen with what was left. */
export interface Isolation {
  sinceMs: number;
  turnMs: number | null;
  countdownMs: number | null;
}

export interface PendingBot {
  reqId: string;
  seat: SeatIndex;
  handId: string;
  turnSeq: number;
  /** The decision arrives right away for rule bots (decided in the Worker) and later for LLM bots (W.BOT_RESULT). */
  arrived: boolean;
  /** null after arrival = the rule bot failed: nearestLegal's safe default (check, else fold) is played. */
  decision: TableBotDecision | null;
  /** The "thinking" delay (DV25) has elapsed. The decision is applied once both are true. */
  thinkDone: boolean;
  /** LLM bot: the DV9 deadline on the table clock (HandView.turnMs counts down to it, AF-26). Rule bot: null. */
  deadline: number | null;
}

/**
 * The part of bot.io.v1 BotDecision the table needs (analysis owns the full type). The shell fills the optional
 * fields; a bare {action, amount} (tests, R0 callers) is a rule decision with no thought, metrics or chat.
 */
export interface TableBotDecision {
  action: EngineActionType;
  amount: number | null;
  /** BotDecision.reason: the LLM's thought or the rule bot's sentence. Cut to thoughtMaxLen when stored. */
  thought?: string;
  /** Cut to botChatMaxLen; dropped when room.settings.botChatter is false. */
  chat?: string | null;
  /** The decision's BotInput.metrics as MetricsLite (bot.io.v1 worker_rules). */
  metrics?: MetricsLite | null;
  /** Non-null = the rule bot played instead of the LLM (BotDecision source 'fallback'): ActionLogEntry.fallback. */
  fallbackCode?: ErrorCode | null;
}

/** One applied bot decision as BotReveal / ArenaView show it (actionIndex = its ActionLogEntry.i). */
export interface BotDecisionMemo {
  actionIndex: number;
  street: Street;
  /** The logged action type (a capped all-in shows as the call it was — P-M2). */
  action: ActionType;
  /** The logged `to`. */
  amount: number;
  thought: string;
  metrics: MetricsLite | null;
  fallback: boolean;
  fallbackCode: ErrorCode | null;
}

/**
 * Sealed bot memory of the current hand (D16, ADR-0003): each bot's decisions and chat lines, and — once the hand is
 * COMPLETE — the BotReveal[] every viewer gets (assembled and trimmed once, reveal_budget). Never projected while the
 * hand runs except to the arena spectator. Emptied when the next hand starts.
 */
export interface BotMemory {
  seats: Record<SeatIndex, { decisions: BotDecisionMemo[]; chat: { actionIndex: number; text: string }[] }>;
  reveals: BotReveal[] | null;
}

export const emptyBotMemory = (): BotMemory => ({ seats: {}, reveals: null });

export interface TableState {
  config: TableConfig;
  phase: RoomPhase;
  /** Pause requested (pending while a hand runs) or in effect (phase PAUSED). */
  paused: boolean;
  closingAfterHand: boolean;
  locked: boolean;
  /** length = settings.seatCount */
  seats: (TableSeat | null)[];
  hostSeat: SeatIndex | null;
  /** Button of the last dealt hand (the next hand moves it clockwise). */
  buttonSeat: SeatIndex | null;
  /** Hands dealt so far (HandView.no of the current hand). */
  handNo: number;
  /** Hands that reached COMPLETE (PlayerView.room.handsPlayed). */
  handsPlayed: number;
  /** Current or last hand. Plain only during a reducer call; the shell keeps it sealed otherwise. */
  hand: HandState | null;
  /**
   * Seats that were bots when `hand` was dealt (startHand; replaced, never mutated). A bot removed from that hand is
   * still revealed with it after its seat is emptied (US29 AC2), so "was a bot" cannot be read from `seats`.
   */
  handBots: SeatIndex[];
  /**
   * Who was dealt each seat of `hand`, by identity (startHand; replaced, never mutated): index = seat, the rpk of the
   * person dealt in there, null for a bot or a seat not dealt. verifyView judges "my own cards" with it instead of
   * TableSeat.dealt, so a seat object wrongly flagged as dealt fools projection alone, never both lines of defence
   * (Michael SEC-R2C-01, lead R2-L25 (a)). A seat's rpk is fixed when the seat is created.
   */
  handOwners: (string | null)[];
  /** Bot thoughts of `hand`. Plain only during a reducer call; sealed with the hand otherwise. Never mutated in place. */
  bots: BotMemory;
  nowMs: number;
  turnDeadline: number | null;
  turnTimerId: string | null;
  countdownDeadline: number | null;
  pendingBot: PendingBot | null;
  /** Arena paused between hands (pause_rule.arena): the countdown ms left, given back on RESUME. */
  pausedCountdownMs: number | null;
  /** (handId:turnSeq:seat) keys already applied this hand — ACT idempotency (SS8 rule 4). */
  appliedActs: string[];
  voidedHandId: string | null;
  // Friend rooms (2-1). Empty / null in practice and arena.
  /** Admitted guest connections by conn id (transport peer id). Rejected connections are never stored. */
  conns: Record<string, TableConn>;
  /** The person on this device, seated or watching (null in an arena). Never projected except as a watcher's name. */
  hostId: HostIdentity | null;
  tournament: TournamentState | null;
  /** Chips a person had when their seat went (by rpk): sitting down again goes on with them. Not in tournaments. */
  leftStacks: Record<string, number>;
  /** Seats that showed their cards of the finished hand (SHOW). Emptied when the next hand starts. */
  shown: SeatIndex[];
  /** Practice, after I folded: this hand is played without thinking pauses. */
  fastForward: boolean;
  /** REACT times (table clock) per rpk within the last second, for the 2-per-second limit. Not recorded. */
  reactMs: Record<string, number[]>;
  /** HANDOVER asked for during a hand: it happens when the hand ends. */
  handover: { seat: SeatIndex; leave: boolean } | null;
  /** rpks the host kicked: E-JOIN-KICKED on return, E-CHAT-BLOCKED on chat. */
  kicked: string[];
  /** SET_BLINDS during the room: applied when the next hand starts (N-BLINDS-NEXT). */
  pendingSettings: { sb: number; bb: number } | null;
  /** Last botChatTail (DV14) chat lines, kept for bot input only — never recorded (N14). */
  chatTail: ChatLine[];
  /** Last accepted chat time per rpk (DV12 rate). */
  lastChatMs: Record<string, number>;
  isolation: Isolation | null;
}

export type TableInput =
  | { t: 'HOST_CMD'; cmd: HostCommand; c?: number }
  | { t: 'PEER_HELLO'; conn: string; hello: MessageBodies['G.HELLO'] }
  /** A validated guest envelope other than G.HELLO / G.PROBE (the shell maps those). */
  | { t: 'PEER_MSG'; conn: string; env: Envelope }
  | { t: 'PEER_GONE'; conn: string }
  | { t: 'ONLINE'; online: boolean }
  | { t: 'TIMER'; id: string }
  | { t: 'BOT_DECISION'; reqId: string; decision: TableBotDecision | null; code: ErrorCode | null }
  /** Arena tab hidden (W.VISIBILITY): the same stop as HOST_CMD PAUSE; visible again changes nothing (pause_rule.arena). */
  | { t: 'VISIBILITY'; hidden: boolean };

/**
 * Effects the shell executes. `SEND.env.s` is a placeholder: the shell stamps the per-recipient sequence number.
 * `to: 'local'` is this device's viewer (host seat / practice / arena spectator).
 */
export type Effect =
  | { t: 'SEND_VIEWS'; to: 'dirty' | 'all' }
  | { t: 'SEND'; to: 'local' | 'all' | string | string[]; env: Envelope }
  | { t: 'TIMER_START'; id: string; ms: number }
  | { t: 'TIMER_CANCEL'; id: string }
  | { t: 'BOT_REQUEST'; reqId: string; seat: SeatIndex; deadlineMs: number }
  | { t: 'CLOSE_TRANSPORT' }
  /** The room goes to the guest on `conn` (HostCommand HANDOVER): the shell posts W.HANDOVER and stops the room. */
  | { t: 'HANDOVER'; conn: string; state: RoomHandover }
  | { t: 'ERROR'; code: ErrorCode };

export interface ReduceCtx {
  rng: Rng;
  clock: Clock;
}

export interface Reduced {
  table: TableState;
  effects: Effect[];
}

export type Viewer = { kind: 'seat'; seat: SeatIndex } | { kind: 'watcher'; conn: string | null } | { kind: 'bot'; seat: SeatIndex } | { kind: 'arena' };

export type { HostIdentity };

/** Seats that can be dealt into the next hand: seated, not sitting out, with chips. */
export function dealableSeats(t: TableState): TableSeat[] {
  return t.seats.filter((s): s is TableSeat => s !== null && (s.status === 'ACTIVE' || s.status === 'WAITING_NEXT') && s.stack > 0);
}

export function humanSeats(t: TableState): TableSeat[] {
  return t.seats.filter((s): s is TableSeat => s !== null && s.kind === 'human');
}

/** Copy-on-write clone: seats are the only nested data the reducer edits in place. */
export function cloneTable(t: TableState): TableState {
  return {
    ...t,
    seats: t.seats.map((s) => (s === null ? null : { ...s })),
    appliedActs: [...t.appliedActs],
    pendingBot: t.pendingBot === null ? null : { ...t.pendingBot },
    conns: Object.fromEntries(Object.entries(t.conns).map(([k, v]) => [k, { ...v }])),
    tournament: t.tournament === null ? null : { ...t.tournament, places: t.tournament.places.map((p) => ({ ...p })), cast: t.tournament.cast.map((c) => ({ ...c })) },
    leftStacks: { ...t.leftStacks },
    shown: [...t.shown],
    reactMs: Object.fromEntries(Object.entries(t.reactMs).map(([k, v]) => [k, [...v]])),
    handover: t.handover === null ? null : { ...t.handover },
    kicked: [...t.kicked],
    chatTail: [...t.chatTail],
    lastChatMs: { ...t.lastChatMs },
  };
}

/** The conn currently attached to a seat (friend rooms), or null. */
export function connOfSeat(t: TableState, seat: SeatIndex): string | null {
  for (const [conn, c] of Object.entries(t.conns)) if (c.seat === seat) return conn;
  return null;
}

/** Who a conn sees (the shell projects with it). A kicked conn sees nothing; one without a seat watches. */
export function viewerOfConn(t: TableState, conn: string): Viewer | null {
  const c = t.conns[conn];
  if (c === undefined || t.kicked.includes(c.rpk)) return null;
  return c.seat === null ? { kind: 'watcher', conn } : { kind: 'seat', seat: c.seat };
}
