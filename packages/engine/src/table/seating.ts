// Friend-room seating (SS5, SS11 — api.engine.table.v1 capacity_rule, protocol.p2p.v1 G.HELLO admission_order).
//
// Admission, first match wins (admission.test.ts is the table of record):
//   1 proto != PROTOCOL_VERSION                  -> H.REJECT E-JOIN-VERSION
//   2 rpk = the host's own rpk (its other tab)   -> H.REJECT E-JOIN-OTHER-TAB (the host seat stays — PH-03)
//   3 rpk kicked                                 -> H.REJECT E-JOIN-KICKED
//   4 rpk holds a seat or a waiting place        -> reconnect: the newer conn takes it, the older one hears
//                                                   N-OTHER-TAB; H.WELCOME{reconnected:true} (allowed while locked)
//   5 locked                                     -> H.REJECT E-JOIN-LOCKED
//   6 capacity > 0, no hand running              -> first empty seat, H.WELCOME{seat, ACTIVE}
//   7 capacity > 0, a hand running               -> waiting list, H.WELCOME{seat: null, WAITING_NEXT}
//   8 otherwise                                  -> H.REJECT E-JOIN-FULL
// capacity = seatCount - occupied seats - waiting entries (two waiting guests never race for the last seat).
// A rejected connection is never stored and gets exactly one message (SS5-AC1); H.REJECT and H.WELCOME restart that
// conn's sequence at s = 1 in the shell (T-007, T2-011).
//
// Leaving mid-hand (G.LEAVE, KICK): a live seat is force-folded (an all-in seat keeps its pot rights, R13), shows
// LEFT / KICKED for the rest of the hand and is removed when the hand ends; outside a hand the seat goes at once.
import { forceFold } from '../hand/apply';
import { envelope } from '../protocol/envelope';
import type { Envelope, MessageBodies, RejectCode } from '../protocol/messages';
import { PROTOCOL_VERSION } from '../protocol/version';
import type { AutoReason, SeatIndex } from '../protocol/view-types';
import { stripInvisibleText } from '../record/limits';
import { normalizeNickname } from '../util/nickname';
import { afterHand, guardInvariant, notice } from './between-hands';
import { systemChat } from './chat';
import { connOfSeat, type Effect, type ReduceCtx, type TableSeat, type TableState } from './state';

const NAME_MAX = 24; // ChatLine.name / Occupant name limit after the " (n)" suffix
// DV16 (types.core.v1 Nickname). TableConfig carries no nickname limits and the engine reads no config, so the
// contract value is written here; storage and the app pass defaults.DV16 for the same rule.
const NICK_LIMITS = { min: 1, max: 16 } as const;

/**
 * A guest's nickname as the host accepts it. The host engine is the trust boundary for remote input (lead R4-L5), so
 * the record text rule runs first — the same order as the P-01 form and profile import (R3-L19): a modified client
 * cannot show U+202E or U+200B to the room, nor pass 'Kim\u200B' off as a second 'Kim'. Then the shared Nickname rule,
 * or — for a peer that ignored it — its first 16 visible code points, or 'Guest' when nothing visible is left. Never rejected:
 * there is no join error for a name, and the guest's own device already checked it.
 *   guestNick('Ki\u200Bm') -> 'Kim'    guestNick('\u202E\u200B') -> 'Guest'    guestNick(' ') -> 'Guest'
 */
export function guestNick(raw: string): string {
  const visible = stripInvisibleText(raw);
  return normalizeNickname(visible, NICK_LIMITS) ?? ([...visible.trim()].slice(0, NICK_LIMITS.max).join('') || 'Guest');
}

export const handRunning = (t: TableState): boolean => t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';

/** Free places for a new guest or bot: empty seats minus the waiting list (capacity_rule). */
export function capacity(t: TableState): number {
  return t.seats.filter((s) => s === null).length - t.waiting.length;
}

/** The nickname as shown: 'Kim', then 'Kim (2)', 'Kim (3)'... when taken (case-insensitive), <= 24 code points. */
function uniqueName(t: TableState, nick: string): string {
  const taken = new Set([...t.seats.flatMap((s) => (s === null ? [] : [s.nick])), ...t.waiting.map((w) => w.nick)].map((n) => n.toLowerCase()));
  if (!taken.has(nick.toLowerCase())) return nick;
  for (let n = 2; ; n += 1) {
    const suffix = ` (${n})`;
    const name = [...nick].slice(0, NAME_MAX - suffix.length).join('') + suffix;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

function send(fx: Effect[], to: string, env: Envelope): void {
  fx.push({ t: 'SEND', to, env });
}

/** H.REJECT to that conn only; returns false ("not admitted") for the caller's one-line returns. */
function reject(fx: Effect[], conn: string, code: RejectCode): false {
  send(fx, conn, envelope('H.REJECT', 0, { code, hostProto: PROTOCOL_VERSION }));
  return false;
}

function humanSeat(t: TableState, seat: number, rpk: string, nick: string, avatarSeed: number): TableSeat {
  return {
    seat,
    kind: 'human',
    rpk,
    nick,
    avatarSeed,
    isHost: false,
    status: 'ACTIVE',
    stack: t.config.settings.startStack,
    strikes: 0,
    sitOutReason: null,
    connected: true,
    bot: null,
  };
}

/** PEER_HELLO. Returns false when the conn was rejected (the room did not change, no views are needed). */
export function admit(t: TableState, fx: Effect[], ctx: ReduceCtx, conn: string, hello: MessageBodies['G.HELLO']): boolean {
  if (hello.proto !== PROTOCOL_VERSION) return reject(fx, conn, 'E-JOIN-VERSION');
  const host = t.hostSeat === null ? null : t.seats[t.hostSeat];
  if (host?.rpk === hello.rpk) return reject(fx, conn, 'E-JOIN-OTHER-TAB');
  if (t.kicked.includes(hello.rpk)) return reject(fx, conn, 'E-JOIN-KICKED');
  // The same conn speaking for another rpk: its old place is now disconnected, never silently re-owned.
  if (t.conns[conn] !== undefined && t.conns[conn].rpk !== hello.rpk) peerGone(t, conn);

  const seat = t.seats.find((s): s is TableSeat => s !== null && s.kind === 'human' && !s.isHost && s.rpk === hello.rpk && s.leaving !== true);
  const wait = t.waiting.find((w) => w.rpk === hello.rpk);
  if (seat !== undefined || wait !== undefined) {
    for (const [old, c] of Object.entries(t.conns)) {
      if (c.rpk !== hello.rpk || old === conn) continue;
      notice(fx, 'N-OTHER-TAB', {}, old); // SS11 rule 3: the later connection keeps the seat
      delete t.conns[old];
    }
    t.conns[conn] = { rpk: hello.rpk, seat: seat?.seat ?? null };
    if (seat !== undefined) seat.connected = true;
    if (wait !== undefined) wait.conn = conn;
    const status = seat?.status ?? 'WAITING_NEXT';
    send(fx, conn, envelope('H.WELCOME', 0, { seat: seat?.seat ?? null, status, reconnected: true }));
    return true;
  }

  if (t.locked) return reject(fx, conn, 'E-JOIN-LOCKED');
  if (capacity(t) <= 0) return reject(fx, conn, 'E-JOIN-FULL');
  const name = uniqueName(t, guestNick(hello.nick));
  if (handRunning(t)) {
    t.waiting.push({ rpk: hello.rpk, nick: name, avatarSeed: hello.avatarSeed, conn });
    t.conns[conn] = { rpk: hello.rpk, seat: null };
    send(fx, conn, envelope('H.WELCOME', 0, { seat: null, status: 'WAITING_NEXT', reconnected: false }));
  } else {
    const free = t.seats.findIndex((s) => s === null);
    t.seats[free] = humanSeat(t, free, hello.rpk, name, hello.avatarSeed);
    t.conns[conn] = { rpk: hello.rpk, seat: free };
    send(fx, conn, envelope('H.WELCOME', 0, { seat: free, status: 'ACTIVE', reconnected: false }));
  }
  systemChat(t, fx, ctx, 'joined', name);
  return true;
}

/** Next hand start: connected waiting guests take the first empty seats, in arrival order. */
export function seatWaiting(t: TableState): void {
  t.waiting = t.waiting.filter((w) => {
    if (w.conn === null) return true; // disconnected: stays queued, not dealt (no blind posted for an absent guest)
    const free = t.seats.findIndex((s) => s === null);
    if (free < 0) return true;
    t.seats[free] = humanSeat(t, free, w.rpk, w.nick, w.avatarSeed);
    const c = t.conns[w.conn];
    if (c !== undefined) c.seat = free;
    return false;
  });
}

/** Seats marked `leaving` go now (hand end, or the next hand start after a voided hand). */
export function removeLeavers(t: TableState): void {
  t.seats = t.seats.map((s) => (s?.leaving === true ? null : s));
}

/**
 * Takes a seat out of the room: during a hand it was dealt into, force-fold it (an all-in keeps its eligibility) and
 * remove it at hand end; otherwise remove it now.
 */
function vacate(t: TableState, fx: Effect[], ctx: ReduceCtx, seat: SeatIndex, reason: Extract<AutoReason, 'leave' | 'kick'>): void {
  const s = t.seats[seat]!;
  const hand = t.hand;
  const dealt = handRunning(t) && hand !== null && hand.seats.some((p) => p.seat === seat);
  if (!dealt) {
    t.seats[seat] = null;
    return;
  }
  s.status = reason === 'kick' ? 'KICKED' : 'LEFT';
  s.leaving = true;
  s.connected = false;
  guardInvariant(t, fx, () => {
    const r = forceFold(hand, seat, reason);
    if (r.state === hand) return; // already folded or all-in: nothing to apply
    t.hand = r.state;
    afterHand(t, fx, ctx, r.events);
  });
}

/** G.LEAVE (SS5 rule 6). The guest closes its own transport after sending it. */
export function leave(t: TableState, fx: Effect[], ctx: ReduceCtx, conn: string): void {
  const c = t.conns[conn]!;
  delete t.conns[conn];
  const name = c.seat === null ? removeWaiting(t, c.rpk) : t.seats[c.seat]!.nick;
  if (c.seat !== null) vacate(t, fx, ctx, c.seat, 'leave');
  if (name !== null) systemChat(t, fx, ctx, 'left', name);
}

function removeWaiting(t: TableState, rpk: string): string | null {
  const w = t.waiting.find((x) => x.rpk === rpk);
  t.waiting = t.waiting.filter((x) => x.rpk !== rpk);
  return w?.nick ?? null;
}

/** G.CANCEL_WAIT: out of the waiting list; the conn stays connected as a spectator of nothing (no more views). */
export function cancelWait(t: TableState, conn: string): boolean {
  const c = t.conns[conn]!;
  if (c.seat !== null || removeWaiting(t, c.rpk) === null) return false;
  delete t.conns[conn];
  return true;
}

/** HostCommand KICK (US12 AC2): only a guest's seat. Blocked for good (E-JOIN-KICKED, E-CHAT-BLOCKED). */
export function kick(t: TableState, fx: Effect[], ctx: ReduceCtx, seat: SeatIndex): boolean {
  const s = t.seats[seat];
  if (s === null || s === undefined || s.kind !== 'human' || s.isHost || s.rpk === null || s.leaving === true) return false;
  t.kicked.push(s.rpk);
  const conn = connOfSeat(t, seat);
  if (conn !== null) {
    notice(fx, 'N-KICKED', {}, conn); // target only; the conn stays mapped (seat null) so its chat is E-CHAT-BLOCKED
    t.conns[conn] = { rpk: s.rpk, seat: null };
  }
  const name = s.nick;
  vacate(t, fx, ctx, seat, 'kick');
  systemChat(t, fx, ctx, 'removed', name);
  return true;
}

/** W.PEER_GONE (onPeerLeave or 5 s of silence): the seat stays, shown disconnected; its turn timer keeps running. */
export function peerGone(t: TableState, conn: string): boolean {
  const c = t.conns[conn];
  if (c === undefined) return false;
  delete t.conns[conn];
  if (c.seat !== null) {
    const s = t.seats[c.seat];
    if (s !== null && s !== undefined && s.rpk === c.rpk) s.connected = false;
  } else {
    const w = t.waiting.find((x) => x.rpk === c.rpk);
    if (w !== undefined) w.conn = null;
  }
  return true;
}
