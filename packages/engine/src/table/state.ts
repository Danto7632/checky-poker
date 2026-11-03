// TableState, inputs and effects (api.engine.table.v1). One table = one room run by the host Worker.
//
// TableState holds no card outside `hand` (the HandState the shell seals between reducer calls, ADR-0003):
// seats, stacks, nicknames, rpk and timer deadlines are plain. Time never comes from a global clock: each input
// records ctx.clock.nowMs(), floored to whole ms, in `nowMs`; timers store absolute deadlines on that clock, and
// projection reports "deadline - nowMs" as the remaining ms — an int (api-contracts section 0: remaining time,
// never absolute time, on the wire; R0-L14).
import type { HandState } from '../hand/state';
import type { ErrorCode } from '../protocol/codes';
import type { Envelope, HostCommand, HostIdentity, MessageBodies, TableConfig } from '../protocol/messages';
import type { BotSpec, ChatLine, EngineActionType, RoomPhase, SeatIndex, SeatStatus } from '../protocol/view-types';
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
}

/** A friend-room connection the host admitted (2-1): seated (`seat`) or on the waiting list (`seat` null). */
export interface TableConn {
  rpk: string;
  seat: SeatIndex | null;
}

/** A guest waiting for the next hand (SS5 rule 7). `conn` null = disconnected: kept, but not seated (PH-04). */
export interface WaitingEntry {
  rpk: string;
  nick: string;
  avatarSeed: number;
  conn: string | null;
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
  /** The decision arrives right away for rule bots (decided in the Worker) and later for LLM bots (3-1). */
  arrived: boolean;
  /** null after arrival = the request failed: the safe default (check, else fold) is played. */
  decision: TableBotDecision | null;
  /** The "thinking" delay (DV25) has elapsed. The decision is applied once both are true. */
  thinkDone: boolean;
}

/** The part of bot.io.v1 BotDecision the table needs (analysis owns the full type). */
export interface TableBotDecision {
  action: EngineActionType;
  amount: number | null;
}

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
  nowMs: number;
  turnDeadline: number | null;
  turnTimerId: string | null;
  countdownDeadline: number | null;
  pendingBot: PendingBot | null;
  /** (handId:turnSeq:seat) keys already applied this hand — ACT idempotency (SS8 rule 4). */
  appliedActs: string[];
  voidedHandId: string | null;
  // Friend rooms (2-1). Empty / null in practice and arena.
  /** Admitted guest connections by conn id (transport peer id). Rejected connections are never stored. */
  conns: Record<string, TableConn>;
  /** In arrival order; seated at the next hand start (capacity_rule counts them). */
  waiting: WaitingEntry[];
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
  | { t: 'BOT_DECISION'; reqId: string; decision: TableBotDecision | null; code: ErrorCode | null };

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
  | { t: 'ERROR'; code: ErrorCode };

export interface ReduceCtx {
  rng: Rng;
  clock: Clock;
}

export interface Reduced {
  table: TableState;
  effects: Effect[];
}

export type Viewer = { kind: 'seat'; seat: SeatIndex } | { kind: 'waiting'; conn: string } | { kind: 'bot'; seat: SeatIndex } | { kind: 'arena' };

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
    waiting: t.waiting.map((w) => ({ ...w })),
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

/** Who a conn sees (the shell projects with it). A kicked conn sees nothing; a waiting one the waiting view. */
export function viewerOfConn(t: TableState, conn: string): Viewer | null {
  const c = t.conns[conn];
  if (c === undefined || t.kicked.includes(c.rpk)) return null;
  return c.seat === null ? { kind: 'waiting', conn } : { kind: 'seat', seat: c.seat };
}
