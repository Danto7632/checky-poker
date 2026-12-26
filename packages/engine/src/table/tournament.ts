// Tournament mode (settings.tournamentMinutes, friend rooms): blind levels, eliminations with places, the finish.
//
// The level clock only matters when a hand is dealt: onDeal raises the level once if its time is up, so blinds never
// change mid-hand. The clock stands still while the room is paused (stopLevelClock keeps what was left; the next deal
// starts it again). t.config.settings.sb/bb always hold the current level's blinds; the base blinds stay in the state.
// A player is out when a hand ends with 0 chips (or when they stand up / leave / are kicked): place = players still
// in + 1, and several out in the same hand are ordered by the chips they started that hand with (more = better).
import type { RoomSettings, SeatIndex, TournamentPlace, TournamentView } from '../protocol/view-types';
import { NEXT_HAND_TIMER } from './timers';
import { botSeat, takeSeat, toWatching } from './seating';
import type { Effect, TableSeat, TableState, TournamentState } from './state';

/** Blind multipliers of levels 1..12; after that every level is twice the one two levels before. */
const LEVEL_MULT = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64] as const;

export function levelMultiplier(level: number): number {
  if (level <= LEVEL_MULT.length) return LEVEL_MULT[Math.max(1, level) - 1]!;
  return 2 * levelMultiplier(level - 2);
}

const levelMs = (t: TableState): number => (t.config.settings.tournamentMinutes ?? 0) * 60_000;

export function newTournament(settings: RoomSettings): TournamentState | null {
  if (settings.tournamentMinutes === undefined) return null;
  return { running: false, finished: false, level: 1, baseSb: settings.sb, baseBb: settings.bb, levelDeadline: null, levelLeftMs: null, entrants: 0, places: [], cast: [] };
}

export function inTournament(t: TableState): boolean {
  return t.tournament !== null && t.tournament.running;
}

/** Empty seats can be taken unless a tournament runs. */
export function seatsOpen(t: TableState): boolean {
  return !inTournament(t);
}

function setLevelBlinds(t: TableState, tour: TournamentState): void {
  const m = levelMultiplier(tour.level);
  t.config = { ...t.config, settings: { ...t.config.settings, sb: tour.baseSb * m, bb: tour.baseBb * m } };
}

/**
 * START: a new tournament (first one, or after one finished) — everyone seated gets the start stack, level 1, no
 * places. A tournament that already runs (a room handed over to this device) goes on as it is.
 */
export function startTournament(t: TableState): void {
  const tour = t.tournament;
  if (tour === null || tour.running) return;
  const seated = t.seats.filter((s): s is TableSeat => s !== null && s.leaving !== true);
  for (const s of seated) {
    s.stack = t.config.settings.startStack;
    if (s.status === 'WAITING_NEXT' || s.status === 'WAITING_BB') s.status = 'ACTIVE';
    if (s.status === 'SITTING_OUT' && s.sitOutReason === 'bust') {
      s.status = 'ACTIVE';
      s.sitOutReason = null;
    }
  }
  t.tournament = { ...tour, running: true, finished: false, level: 1, levelDeadline: null, levelLeftMs: levelMs(t), entrants: seated.length, places: [], cast: seated.map((s) => ({ seat: s.seat, rpk: s.rpk, bot: s.bot === null ? null : { ...s.bot } })) };
  t.pendingSettings = null;
  setLevelBlinds(t, t.tournament);
}

/**
 * START after a finished tournament ("Play again"), before the players are counted: whoever was knocked out gets a
 * seat back, their own when it is still free. People only while they are here watching; a bot only on its own seat.
 */
export function reseatForRematch(t: TableState): void {
  const tour = t.tournament;
  if (tour === null || !tour.finished) return;
  for (const c of tour.cast) {
    const free = t.seats[c.seat] === null ? c.seat : t.seats.indexOf(null);
    if (c.bot !== null) {
      if (free === c.seat) t.seats[free] = botSeat(t, free, c.bot);
      continue;
    }
    const conn = t.hostId?.rpk === c.rpk ? null : Object.keys(t.conns).find((k) => t.conns[k]!.rpk === c.rpk);
    // Refused for somebody who has a seat already (the winner, or taken by hand since then).
    if (conn !== undefined && free >= 0) takeSeat(t, conn, free, 'now');
  }
}

/** Every seat a running tournament deals: seated with chips, whatever its status (sitting out and absent too). */
export function tournamentDealable(t: TableState): TableSeat[] {
  return t.seats.filter((s): s is TableSeat => s !== null && s.leaving !== true && s.stack > 0);
}

/** Called right before a hand is dealt: starts the level clock, raises the level once if its time is up. */
export function onDeal(t: TableState): void {
  const tour = t.tournament;
  if (tour === null || !tour.running) return;
  if (tour.levelDeadline === null) {
    tour.levelDeadline = t.nowMs + (tour.levelLeftMs ?? levelMs(t));
    tour.levelLeftMs = null;
  }
  if (t.nowMs >= tour.levelDeadline) {
    tour.level += 1;
    tour.levelDeadline = t.nowMs + levelMs(t);
  }
  setLevelBlinds(t, tour);
}

/** The room pauses: the level clock keeps what was left. */
export function stopLevelClock(t: TableState): void {
  const tour = t.tournament;
  if (tour === null || tour.levelDeadline === null) return;
  tour.levelLeftMs = Math.max(0, tour.levelDeadline - t.nowMs);
  tour.levelDeadline = null;
}

function levelLeft(t: TableState, tour: TournamentState): number | null {
  if (!tour.running) return null;
  if (tour.levelDeadline !== null) return Math.max(0, tour.levelDeadline - t.nowMs);
  return tour.levelLeftMs ?? levelMs(t);
}

export function tournamentView(t: TableState): TournamentView | null {
  const tour = t.tournament;
  if (tour === null) return null;
  const m = levelMultiplier(tour.level + 1);
  return {
    running: tour.running,
    finished: tour.finished,
    level: tour.level,
    next: tour.running ? { sb: tour.baseSb * m, bb: tour.baseBb * m } : null,
    levelMs: levelLeft(t, tour),
    entrants: tour.entrants,
    places: tour.places.map((p) => ({ ...p })),
  };
}

/** For a handover: the level clock left right now. */
export function levelMsLeft(t: TableState): number {
  const tour = t.tournament;
  return tour === null ? 0 : (levelLeft(t, tour) ?? levelMs(t));
}

const placeOf = (s: TableSeat, place: number): TournamentPlace => ({ place, name: s.nick, kind: s.kind });

function addPlaces(tour: TournamentState, places: TournamentPlace[]): void {
  tour.places = [...tour.places, ...places].sort((a, b) => a.place - b.place);
}

const notAgain = (tour: TournamentState, s: TableSeat): void => {
  tour.cast = tour.cast.filter((c) => c.seat !== s.seat);
};

/** Seats still in: seated, not leaving, with chips. */
const stillIn = (t: TableState, except: SeatIndex | null = null): TableSeat[] =>
  t.seats.filter((s): s is TableSeat => s !== null && s.leaving !== true && s.stack > 0 && s.seat !== except);

/**
 * A seat goes out between hands (stand up, leave, kick — the caller empties it). If that leaves one player with chips
 * the tournament ends at once. No Effect list here: a countdown timer still pending is ignored when it fires
 * (the phase is no longer BETWEEN_HANDS).
 */
export function eliminateNow(t: TableState, seat: SeatIndex): void {
  const tour = t.tournament;
  const s = t.seats[seat];
  if (tour === null || !tour.running || s === null || s === undefined) return;
  const rest = stillIn(t, seat);
  addPlaces(tour, [placeOf(s, rest.length + 1)]);
  notAgain(tour, s); // went on their own (or was removed): no seat in the next one
  const handRuns = t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';
  if (rest.length <= 1 && !handRuns) finishTournament(t, null, seat);
}

/**
 * Hand end of a running tournament, before leavers are removed: every seat dealt into the hand that ended with 0
 * chips, and every seat that left during it, is placed. People go on watching, bots leave their seat.
 */
export function tournamentHandEnd(t: TableState): void {
  const tour = t.tournament;
  const hand = t.hand;
  if (tour === null || !tour.running || hand === null) return;
  const start = new Map(hand.startStacks.map((x) => [x.seat, x.stack]));
  const out = t.seats.filter((s): s is TableSeat => s !== null && start.has(s.seat) && (s.stack === 0 || s.leaving === true));
  if (out.length === 0) return;
  const rest = stillIn(t).length;
  // More chips at the start of the hand = the better (lower) place; the same start stack shares no place.
  out.sort((a, b) => start.get(b.seat)! - start.get(a.seat)! || a.seat - b.seat);
  addPlaces(tour, out.map((s, i) => placeOf(s, rest + 1 + i)));
  for (const s of out) {
    if (s.leaving === true) {
      notAgain(tour, s);
      continue; // removeLeavers takes it
    }
    if (s.kind === 'bot') t.seats[s.seat] = null;
    else toWatching(t, s.seat);
  }
}

/** One player with chips left (or none): the tournament is over. */
export function tournamentOver(t: TableState): boolean {
  return inTournament(t) && stillIn(t).length <= 1;
}

/**
 * The end: the winner gets place 1, the room waits (phase WAITING) with seats open; START begins a new tournament.
 * `fx` null = called without an Effect list (eliminateNow); `going` = the seat being emptied by the caller.
 */
export function finishTournament(t: TableState, fx: Effect[] | null, going: SeatIndex | null = null): void {
  const tour = t.tournament;
  if (tour === null) return;
  const winner = stillIn(t, going);
  if (winner.length === 1 && !tour.places.some((p) => p.place === 1)) addPlaces(tour, [placeOf(winner[0]!, 1)]);
  tour.running = false;
  tour.finished = true;
  tour.levelDeadline = null;
  tour.levelLeftMs = null;
  if (fx !== null && t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  t.countdownDeadline = null;
  t.pausedCountdownMs = null;
  t.paused = false;
  t.phase = 'WAITING';
}
