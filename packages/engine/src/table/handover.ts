// Handing a friend room to another device (HostCommand HANDOVER, ux37 rule 9) and going on with one (config.resume).
//
// The room moves only between hands: asked during a hand, it is kept in t.handover and runHandover does it when
// the countdown after that hand is over (everybody has read the result), instead of the next deal. RoomHandover is built from plain seat data only — no
// card, no deck, no bot thought ever goes into it. Once the HANDOVER effect is out this room stops its timers; the
// shell posts W.HANDOVER and stops the room.
import type { HostIdentity, RoomHandover } from '../protocol/messages';
import type { SeatIndex } from '../protocol/view-types';
import { cancelTurnTimer, NEXT_HAND_TIMER } from './timers';
import { connOfSeat, type Effect, type TableSeat, type TableState } from './state';
import { levelMsLeft } from './tournament';

const handRunning = (t: TableState): boolean => t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';

/** A seat the room can go to: a connected guest's own seat, not leaving. */
function receiver(t: TableState, seat: SeatIndex): string | null {
  const s = t.seats[seat];
  if (t.config.kind !== 'friend' || s === null || s === undefined) return null;
  if (s.kind !== 'human' || s.isHost || seat === t.hostSeat || s.leaving === true || !s.connected) return null;
  return connOfSeat(t, seat);
}

/** HANDOVER: now between hands, or in place of the next deal when asked during a hand. false = that seat cannot take the room (or closing). */
export function requestHandover(t: TableState, fx: Effect[], seat: SeatIndex, leave: boolean): boolean {
  if (t.closingAfterHand || t.phase === 'CLOSED' || t.phase === 'OPENING') return false;
  if (receiver(t, seat) === null) return false;
  t.handover = { seat, leave };
  if (handRunning(t)) return true;
  return runHandover(t, fx);
}

/** The state handed over: plain seats only (never `hand` or `bots`). */
export function buildHandover(t: TableState, seat: SeatIndex): RoomHandover {
  const tour = t.tournament;
  const plain = (s: TableSeat | null): RoomHandover['seats'][number] =>
    s === null || s.leaving === true
      ? null
      : { seat: s.seat, kind: s.kind, rpk: s.rpk, nick: s.nick, avatarSeed: s.avatarSeed, status: s.status, stack: s.stack, bot: s.bot === null ? null : { ...s.bot } };
  return {
    // Blinds asked for during the last hand are not lost.
    settings: { ...t.config.settings, ...(t.pendingSettings ?? {}) },
    lang: t.config.lang,
    hostSeat: seat,
    locked: t.locked,
    buttonSeat: t.buttonSeat,
    handNo: t.handNo,
    handsPlayed: t.handsPlayed,
    kicked: [...t.kicked],
    seats: t.seats.map(plain),
    tournament:
      tour === null || (!tour.running && !tour.finished)
        ? null
        : { level: tour.level, levelMs: levelMsLeft(t), entrants: tour.entrants, places: tour.places.map((p) => ({ ...p })), baseSb: tour.baseSb, baseBb: tour.baseBb },
  };
}

/**
 * Does the pending handover (true = the room is handed over and stopped). A receiver that is gone by now cancels it
 * quietly; the room goes on. `leave`: my seat is emptied first, so it is not in the handed-over seats.
 */
export function runHandover(t: TableState, fx: Effect[]): boolean {
  const h = t.handover;
  if (h === null) return false;
  t.handover = null;
  const conn = receiver(t, h.seat);
  if (conn === null) return false;
  if (h.leave && t.hostSeat !== null) {
    t.seats[t.hostSeat] = null;
    t.hostSeat = null;
  }
  const state = buildHandover(t, h.seat);
  cancelTurnTimer(t, fx);
  t.pendingBot = null;
  if (t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  t.countdownDeadline = null;
  fx.push({ t: 'HANDOVER', conn, state });
  return true;
}

/**
 * config.resume on the receiving device (createTable): seats, button, hand count and the tournament come from the
 * handover. My seat is the host seat; the other people are disconnected until they say G.HELLO again; bots stay.
 * A running tournament keeps its level and the clock it had left, which runs again from the next deal.
 */
export function resumeTable(t: TableState, resume: RoomHandover, host: HostIdentity | null): void {
  t.seats = t.seats.map((_, i) => {
    const r = resume.seats[i];
    if (r === null || r === undefined) return null;
    const mine = i === resume.hostSeat;
    const seat: TableSeat = {
      seat: i,
      kind: r.kind,
      rpk: mine && host !== null ? host.rpk : r.rpk,
      nick: r.nick,
      avatarSeed: r.avatarSeed,
      isHost: mine,
      status: r.status,
      stack: r.stack,
      strikes: 0,
      sitOutReason: r.status === 'SITTING_OUT' ? (r.stack === 0 ? 'bust' : 'self') : null,
      connected: mine || r.kind === 'bot',
      bot: r.bot,
    };
    return seat;
  });
  t.hostSeat = t.seats[resume.hostSeat] === null ? null : resume.hostSeat;
  t.locked = resume.locked;
  t.buttonSeat = resume.buttonSeat;
  t.handNo = resume.handNo;
  t.handsPlayed = resume.handsPlayed;
  t.kicked = [...resume.kicked];
  t.handover = null;
  const tour = resume.tournament;
  if (t.tournament !== null && tour !== null) {
    const finished = tour.entrants > 0 && tour.places.length >= tour.entrants;
    t.tournament = {
      ...t.tournament,
      running: !finished,
      finished,
      level: tour.level,
      baseSb: tour.baseSb,
      baseBb: tour.baseBb,
      levelDeadline: null,
      levelLeftMs: finished ? null : tour.levelMs,
      entrants: tour.entrants,
      places: tour.places.map((p) => ({ ...p })),
    };
  }
}
