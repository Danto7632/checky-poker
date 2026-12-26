// Friend-room seating (SS5, SS11 — api.engine.table.v1 capacity_rule, protocol.p2p.v1 G.HELLO admission_order).
//
// Admission, first match wins (admission.test.ts is the table of record). Everyone comes in watching (ux37 rule 1):
//   1 proto != PROTOCOL_VERSION                  -> H.REJECT E-JOIN-VERSION
//   2 rpk = the host's own rpk (its other tab)   -> H.REJECT E-JOIN-OTHER-TAB (the host's place stays — PH-03)
//   3 rpk kicked                                 -> H.REJECT E-JOIN-KICKED
//   4 rpk holds a seat or a watching conn        -> reconnect: the newer conn takes it, the older one hears
//                                                   N-OTHER-TAB; H.WELCOME{reconnected:true} (allowed while locked)
//   5 locked                                     -> H.REJECT E-JOIN-LOCKED
//   6 MAX_WATCHERS people already watch          -> H.REJECT E-JOIN-FULL
//   7 otherwise                                  -> watching, H.WELCOME{seat: null, status: null}
// A watcher takes an empty seat with G.TAKE_SEAT / TAKE_SEAT (takeSeat) and goes back with G.STAND_UP (standUp).
// A rejected connection is never stored and gets exactly one message (SS5-AC1); H.REJECT and H.WELCOME restart that
// conn's sequence at s = 1 in the shell (T-007, T2-011).
//
// Leaving mid-hand (G.LEAVE, KICK, STAND_UP): a live seat is force-folded (an all-in seat keeps its pot rights, R13),
// shows LEFT / KICKED for the rest of the hand and is removed when the hand ends; outside a hand the seat goes at once.
import { forceFold } from '../hand/apply';
import { envelope } from '../protocol/envelope';
import type { Envelope, MessageBodies, RejectCode } from '../protocol/messages';
import { PROTOCOL_VERSION } from '../protocol/version';
import { MAX_WATCHERS, type AutoReason, type BotSpec, type SeatEntry, type SeatIndex } from '../protocol/view-types';
import { stripInvisibleText } from '../record/limits';
import { normalizeNickname } from '../util/nickname';
import { afterHand, guardInvariant, notice } from './between-hands';
import { systemChat } from './chat';
import { connOfSeat, type Effect, type ReduceCtx, type TableSeat, type TableState } from './state';
import { eliminateNow, inTournament, seatsOpen } from './tournament';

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

/** Free seats for a bot (ADD_BOT). Watchers hold no place: they take a seat themselves. */
export function capacity(t: TableState): number {
  return t.seats.filter((s) => s === null).length;
}

/** People watching: admitted conns without a seat, kicked ones not counted (they only wait to say goodbye). */
export function watcherCount(t: TableState): number {
  return Object.values(t.conns).filter((c) => c.seat === null && !t.kicked.includes(c.rpk)).length;
}

/** The nickname as shown: 'Kim', then 'Kim (2)', 'Kim (3)'... when taken (case-insensitive), <= 24 code points. */
function uniqueName(t: TableState, nick: string): string {
  const taken = new Set(
    [...t.seats.flatMap((s) => (s === null ? [] : [s.nick])), ...Object.values(t.conns).map((c) => c.nick), ...(t.hostId === null ? [] : [t.hostId.nick])].map((n) => n.toLowerCase()),
  );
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
  if (t.hostId?.rpk === hello.rpk) return reject(fx, conn, 'E-JOIN-OTHER-TAB');
  if (t.kicked.includes(hello.rpk)) return reject(fx, conn, 'E-JOIN-KICKED');
  // The same conn speaking for another rpk: its old place is now disconnected, never silently re-owned.
  if (t.conns[conn] !== undefined && t.conns[conn].rpk !== hello.rpk) peerGone(t, conn);

  const seat = t.seats.find((s): s is TableSeat => s !== null && s.kind === 'human' && !s.isHost && s.rpk === hello.rpk && s.leaving !== true);
  const watching = Object.entries(t.conns).find(([, c]) => c.rpk === hello.rpk && c.seat === null);
  if (seat !== undefined || watching !== undefined) {
    const prev = watching?.[1];
    for (const [old, c] of Object.entries(t.conns)) {
      if (c.rpk !== hello.rpk || old === conn) continue;
      notice(fx, 'N-OTHER-TAB', {}, old); // SS11 rule 3: the later connection keeps the place
      delete t.conns[old];
    }
    t.conns[conn] = { rpk: hello.rpk, nick: seat?.nick ?? prev?.nick ?? guestNick(hello.nick), avatarSeed: seat?.avatarSeed ?? prev?.avatarSeed ?? hello.avatarSeed, seat: seat?.seat ?? null };
    if (seat !== undefined) seat.connected = true;
    send(fx, conn, envelope('H.WELCOME', 0, { seat: seat?.seat ?? null, status: seat?.status ?? null, reconnected: true }));
    return true;
  }

  if (t.locked) return reject(fx, conn, 'E-JOIN-LOCKED');
  if (watcherCount(t) >= MAX_WATCHERS) return reject(fx, conn, 'E-JOIN-FULL');
  const name = uniqueName(t, guestNick(hello.nick));
  t.conns[conn] = { rpk: hello.rpk, nick: name, avatarSeed: hello.avatarSeed, seat: null };
  send(fx, conn, envelope('H.WELCOME', 0, { seat: null, status: null, reconnected: false }));
  systemChat(t, fx, ctx, 'joined', name);
  return true;
}

/** A bot's seat; one added during a hand plays from the next hand (US29, US4 AC4). */
export function botSeat(t: TableState, seat: SeatIndex, bot: BotSpec): TableSeat {
  return {
    seat,
    kind: 'bot',
    rpk: null,
    nick: bot.label,
    avatarSeed: 1000 + seat,
    isHost: false,
    status: handRunning(t) ? 'WAITING_NEXT' : 'ACTIVE',
    stack: t.config.settings.startStack,
    strikes: 0,
    sitOutReason: null,
    connected: true,
    bot: { ...bot },
  };
}

/**
 * G.TAKE_SEAT / TAKE_SEAT (ux37 rule 2). `conn` null = the host on this device. Returns false when not allowed.
 * Before the first hand the seat is ACTIVE; later 'now' plays from the next hand and 'next_bb' waits for the big
 * blind (WAITING_BB, activated by startHand). No extra blind is posted.
 */
export function takeSeat(t: TableState, conn: string | null, seat: SeatIndex, entry: SeatEntry): boolean {
  if (t.config.kind !== 'friend' || !seatsOpen(t)) return false;
  if (!Number.isInteger(seat) || seat < 0 || seat >= t.seats.length || t.seats[seat] !== null) return false;
  const who = conn === null ? null : (t.conns[conn] ?? null);
  // The host only when it watches; a guest only from watching (one seat per person).
  if (conn === null ? t.hostId === null || t.hostSeat !== null : who === null || who.seat !== null) return false;
  const id = who ?? { rpk: t.hostId!.rpk, nick: t.hostId!.nick, avatarSeed: t.hostId!.avatarSeed };
  // Stood up mid-hand: the old seat plays its chips out first, then this person can sit again.
  if (t.seats.some((x) => x !== null && x.rpk === id.rpk)) return false;
  const s = humanSeat(t, seat, id.rpk, id.nick, id.avatarSeed);
  // Standing up and sitting down again is not a way to new chips; a busted person starts anew, as with a refill.
  if (t.tournament === null) s.stack = t.leftStacks[id.rpk] || s.stack;
  delete t.leftStacks[id.rpk];
  s.status = t.handNo === 0 ? 'ACTIVE' : entry === 'next_bb' ? 'WAITING_BB' : handRunning(t) ? 'WAITING_NEXT' : 'ACTIVE';
  if (who === null) {
    s.isHost = true;
    t.hostSeat = seat;
  } else {
    who.seat = seat;
  }
  t.seats[seat] = s;
  return true;
}

/**
 * Empties a seat and the person on it (the host included) goes on watching. During a hand the seat was dealt into,
 * it is folded and removed at hand end (vacate). E2 calls it for a tournament elimination at hand end.
 */
export function toWatching(t: TableState, seat: SeatIndex): void {
  const conn = connOfSeat(t, seat);
  if (conn !== null) t.conns[conn]!.seat = null;
  if (t.hostSeat === seat) t.hostSeat = null;
  if (t.seats[seat]?.leaving !== true) t.seats[seat] = null;
}

/** SHOW is allowed for this seat now (ux37 rule 6; me.canShow reads the same). */
export function canShow(t: TableState, seat: SeatIndex): boolean {
  const hand = t.hand;
  if (t.config.kind !== 'friend' || hand === null || hand.street !== 'COMPLETE') return false;
  if (t.phase !== 'BETWEEN_HANDS' && t.phase !== 'PAUSED') return false;
  const owner = t.handOwners[seat] ?? null;
  if (owner === null || t.seats[seat]?.rpk !== owner || !hand.seats.some((p) => p.seat === seat)) return false;
  if (t.shown.includes(seat)) return false;
  const p = hand.seats.find((x) => x.seat === seat)!;
  return p.folded || !(hand.result?.showdown.some((x) => x.seat === seat) ?? false);
}

/** G.STAND_UP / STAND_UP (ux37 rule 3). `seat` is the sender's own seat. A tournament counts it as going out. */
export function standUp(t: TableState, fx: Effect[], ctx: ReduceCtx, seat: SeatIndex): void {
  const conn = connOfSeat(t, seat);
  const wasHost = t.hostSeat === seat;
  vacate(t, fx, ctx, seat, 'leave');
  if (conn !== null && t.conns[conn] !== undefined) t.conns[conn]!.seat = null;
  if (wasHost) t.hostSeat = null;
  // vacate marked a dealt seat LEFT (connected false); the person is still here, only watching.
  const s = t.seats[seat];
  if (s !== null && s !== undefined && s.leaving === true) s.connected = true;
}

/** Remembers the chips of a person whose seat goes while they stay in the room, watching (leftStacks). */
function keepStack(t: TableState, s: TableSeat): void {
  if (s.kind !== 'human' || s.rpk === null) return;
  if (s.isHost || Object.values(t.conns).some((c) => c.rpk === s.rpk)) t.leftStacks[s.rpk] = s.stack;
}

/** Seats marked `leaving` go now (hand end, or the next hand start after a voided hand). */
export function removeLeavers(t: TableState): void {
  for (const s of t.seats) if (s?.leaving === true) keepStack(t, s);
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
    if (inTournament(t)) eliminateNow(t, seat); // a hand-end leaver is placed by the hand end instead
    keepStack(t, s);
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
  const name = c.seat === null ? c.nick : t.seats[c.seat]!.nick;
  if (c.seat !== null) vacate(t, fx, ctx, c.seat, 'leave');
  systemChat(t, fx, ctx, 'left', name);
}

/** HostCommand KICK (US12 AC2): only a guest's seat. Blocked for good (E-JOIN-KICKED, E-CHAT-BLOCKED). */
export function kick(t: TableState, fx: Effect[], ctx: ReduceCtx, seat: SeatIndex): boolean {
  const s = t.seats[seat];
  if (s === null || s === undefined || s.kind !== 'human' || s.isHost || s.rpk === null || s.leaving === true) return false;
  t.kicked.push(s.rpk);
  const conn = connOfSeat(t, seat);
  if (conn !== null) {
    notice(fx, 'N-KICKED', {}, conn); // target only; the conn stays mapped (seat null) so its chat is E-CHAT-BLOCKED
    t.conns[conn] = { rpk: s.rpk, nick: s.nick, avatarSeed: s.avatarSeed, seat: null };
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
  }
  return true;
}
