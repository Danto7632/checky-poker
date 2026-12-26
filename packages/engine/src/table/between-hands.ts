// Hand lifecycle inside a table (SS4, SS10, SS12, SS16 + 1.0.4-p1 pause_rule / sitout_rule.practice, R0 round, 3-1).
//
//   startHand      dealable seats, pending bot updates, button moves clockwise, createHand, who was dealt in (seat
//                  `dealt`, `handBots`), the first turn
//   afterHand      every hand-engine transition goes through here: runout pacing, next turn (or the arena pause
//                  point), or hand end
//   handEnd        stacks back to seats, bot reveals (D16), refill hint, CLOSED if closing; else the between-hands
//                  seat work (busted humans sit out, practice/arena bots refill — D-P4, US47 AC6) and then PAUSED or
//                  BETWEEN_HANDS (countdown nextHandDelayWithRevealMs when a bot was revealed, DV5)
//   countdownEnd   PAUSED or the next hand
//   voidHand       start stacks restored (B-E7, E-ENG-INVARIANT); a voided hand reveals nothing
// The seat work runs at hand end, BEFORE the pause branch, so every way out of the hand (countdown, pending
// pause, sit-out pause) deals from the same seats (R0 M1: a bot busted into a pause used to stay at 0 chips).
// Every room kind: a pending pause stops right at hand end (no countdown); Pause between hands stops at once.
// Arena only (pause_rule.arena, F-JN-02): a pending pause also stops mid-hand at the next bot decision point (the
// request already out is applied first, no new BOT_REQUEST), and the countdown left is kept for RESUME.
// Practice only (sitout_rule): if the human sat out (self/timeout) the room pauses at hand end; a busted human keeps
// the countdown to refill (D-P12 brings them back) and the room pauses at countdown end otherwise (story AC-7).
import { createHandWithEvents } from '../hand/create';
import type { EngineEvent } from '../hand/events';
import { envelope } from '../protocol/envelope';
import type { NoticeCode } from '../protocol/codes';
import type { CloseReason } from '../protocol/view-types';
import { CheckyError } from '../util/checky-error';
import { randomId } from '../util/ids';
import { randomInt } from '../util/rng';
import { assembleReveals } from './reveal';
import { removeLeavers } from './seating';
import { runHandover } from './handover';
import { NEXT_HAND_TIMER, botTimerId, cancelTurnTimer, runoutDelayMs, runoutTimerId, scheduleTurn } from './timers';
import { connOfSeat, dealableSeats, emptyBotMemory, humanSeats, type Effect, type ReduceCtx, type TableSeat, type TableState } from './state';
import { finishTournament, inTournament, onDeal, stopLevelClock, tournamentDealable, tournamentHandEnd, tournamentOver } from './tournament';

/** `to`: 'all', 'local' (this device), or a guest conn (a target notice — notices.v1 `to: target`). */
export function notice(fx: Effect[], code: NoticeCode, p: Record<string, unknown> = {}, to: 'local' | 'all' | string = 'all'): void {
  fx.push({ t: 'SEND', to, env: envelope('H.NOTICE', 0, { code, p }) });
}

/** A target notice for a seat: local for the host's own seat, that guest's conn otherwise (none if disconnected). */
export function noticeToSeat(t: TableState, fx: Effect[], seat: number, code: NoticeCode, p: Record<string, unknown> = {}): void {
  if (seat === t.hostSeat) {
    notice(fx, code, p, 'local');
    return;
  }
  const conn = connOfSeat(t, seat);
  if (conn !== null) notice(fx, code, p, conn);
}

function nextButton(t: TableState, dealable: number[], ctx: ReduceCtx): number {
  if (t.buttonSeat === null) return dealable[randomInt(ctx.rng, dealable.length)]!;
  return dealable.find((s) => s > t.buttonSeat!) ?? dealable[0]!;
}

/**
 * Deal the next hand. Fewer than 2 dealable seats -> PAUSED ("waiting for players", E-ENG-INVALID-INIT silent).
 * Guarded here, once, for every caller (START, countdown end, resume): an E-ENG-INVARIANT while dealing pauses
 * the room with the alert like any other hand-engine call instead of crashing the Worker (R0 m4).
 */
export function startHand(t: TableState, fx: Effect[], ctx: ReduceCtx): void {
  // Friend rooms (2-1): seats left mid-hand go, pending blinds apply — then deal.
  removeLeavers(t);
  if (tournamentOver(t)) {
    finishTournament(t, fx);
    return;
  }
  // UPDATE_BOT during the last hand takes effect now (US29 AC3): the hand it was played in kept the old spec.
  for (const s of t.seats) {
    if (s?.nextBot === undefined) continue;
    s.bot = s.nextBot;
    s.nick = s.nextBot.label;
    delete s.nextBot;
  }
  if (t.pendingSettings !== null) {
    t.config = { ...t.config, settings: { ...t.config.settings, ...t.pendingSettings } };
    t.pendingSettings = null;
  }
  if (inTournament(t)) onDeal(t);
  const entry = inTournament(t) ? { seats: tournamentDealable(t), button: null } : withWaitingBb(t, ctx);
  const dealable = entry.seats;
  if (dealable.length < 2) {
    enterPaused(t, fx, false);
    fx.push({ t: 'ERROR', code: 'E-ENG-INVALID-INIT' });
    return;
  }
  guardInvariant(t, fx, () => {
    for (const s of dealable) if (s.status === 'WAITING_NEXT') s.status = 'ACTIVE';
    // Chosen already when somebody waits for the big blind: that seat follows from the button.
    const button =
      entry.button ??
      nextButton(
        t,
        dealable.map((s) => s.seat),
        ctx,
      );
    const handId = randomId(ctx.rng, 16);
    const { settings } = t.config;
    const { state, events } = createHandWithEvents(
      { handId, seats: dealable.map((s) => ({ seat: s.seat, stack: s.stack })), buttonSeat: button, sb: settings.sb, bb: settings.bb },
      ctx.rng,
    );
    t.buttonSeat = button;
    t.handNo += 1;
    t.hand = state;
    // The hand remembers who it was dealt to. Between hands a seat may be emptied (removeLeavers, REMOVE_BOT, a
    // leave) and retaken while this hand is still on screen; projection and verifyView read these facts, never the
    // seat's current occupant, to decide whose cards are whose: projection the `dealt` flag on the seat object,
    // verifyView the identity in `handOwners` (independent sources, SEC-R2C-01).
    const inHand = new Set(state.seats.map((p) => p.seat));
    for (const s of t.seats) {
      if (s === null) continue;
      if (inHand.has(s.seat)) s.dealt = true;
      else delete s.dealt;
    }
    t.handBots = state.seats.flatMap((p) => (t.seats[p.seat]?.kind === 'bot' ? [p.seat] : []));
    t.handOwners = t.seats.map((s) => (s !== null && inHand.has(s.seat) && s.kind === 'human' ? s.rpk : null));
    t.phase = t.closingAfterHand ? 'CLOSING_AFTER_HAND' : 'IN_HAND';
    t.countdownDeadline = null;
    t.pausedCountdownMs = null;
    t.appliedActs = [];
    t.voidedHandId = null;
    t.bots = emptyBotMemory();
    t.shown = [];
    t.fastForward = false;
    afterHand(t, fx, ctx, events);
  });
}

/** Route the result of a hand-engine call: COMPLETE -> handEnd, RUNOUT -> pacing timer, else the next turn. */
export function afterHand(t: TableState, fx: Effect[], ctx: ReduceCtx, events: EngineEvent[]): void {
  const hand = t.hand!;
  if (hand.street === 'COMPLETE') {
    handEnd(t, fx);
    return;
  }
  if (hand.street === 'RUNOUT') {
    cancelTurnTimer(t, fx);
    t.pendingBot = null;
    const first = events.some((e) => e.t === 'RunoutStarted');
    fx.push({ t: 'TIMER_START', id: runoutTimerId(hand.handId), ms: runoutDelayMs(t, first) });
    return;
  }
  if (t.paused && t.config.kind === 'arena') {
    // pause_rule.arena: the next BOT_REQUEST is not made (no decide() while paused); the hand stays as it is.
    enterPaused(t, fx, true);
    return;
  }
  scheduleTurn(t, fx, ctx);
}

/**
 * sitout_rule.practice: nobody human is playing, so no next hand. `includeBust` = false at hand end, because a
 * seat that just busted still has the countdown to refill (AC-7); at countdown end every sitting-out seat counts.
 */
function practiceHumanSittingOut(t: TableState, includeBust: boolean): boolean {
  return (
    t.config.kind === 'practice' &&
    humanSeats(t).some((s) => s.status === 'SITTING_OUT' && (includeBust || s.sitOutReason !== 'bust'))
  );
}

/** Between-hands seat work, once per finished hand: busted humans sit out (R9), practice and arena bots refill
 * to the start stack (D-P4, SS10 rule 3 / US47 AC6). Friend-room bots do not refill. */
function settleSeatsAfterHand(t: TableState): void {
  for (const s of t.seats) {
    if (s === null || s.stack > 0) continue;
    if (s.kind === 'bot' && (t.config.kind === 'practice' || t.config.kind === 'arena')) {
      s.stack = t.config.settings.startStack;
    } else if (s.kind === 'human' && s.status !== 'SITTING_OUT') {
      s.status = 'SITTING_OUT'; // B-E5/R9: no cards, no blinds, no pot until a refill (D-P12 brings it back)
      s.sitOutReason = 'bust';
    }
  }
}

export function enterPaused(t: TableState, fx: Effect[], announce: boolean): void {
  stopLevelClock(t);
  cancelTurnTimer(t, fx);
  t.pendingBot = null;
  if (t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  t.countdownDeadline = null;
  t.phase = 'PAUSED';
  t.paused = true;
  if (announce) notice(fx, 'N-PAUSED');
}

export function handEnd(t: TableState, fx: Effect[]): void {
  const hand = t.hand!;
  cancelTurnTimer(t, fx);
  t.pendingBot = null;
  for (const e of hand.result!.endStacks) {
    const seat = t.seats[e.seat];
    if (seat) seat.stack = e.stack;
  }
  // Before removeLeavers: a bot removed mid-hand still played it and is revealed with it (US29 AC2); verifyView allows
  // its cards through `handBots`, not through the seat that is emptied next.
  const reveals = assembleReveals(t, hand);
  t.bots = { ...t.bots, reveals };
  tournamentHandEnd(t); // places the busted and the leavers, before the leavers' seats go
  removeLeavers(t); // a guest who left or was kicked mid-hand takes its end stack with it
  t.handsPlayed += 1;
  for (const s of humanSeats(t)) {
    if (s.stack === 0 && t.config.kind === 'practice') noticeToSeat(t, fx, s.seat, 'N-REFILL-HINT');
  }
  if (t.closingAfterHand) {
    // The room ends here, so no between-hands seat work (no refill, no bust sit-out). H.CLOSED reports each
    // seat's table stack at the moment of closing (R0-L17): here the stacks this hand ended with. A practice room
    // closed later, during the countdown, reports them after the D-P4 bot refill.
    closeRoom(t, fx, 'host_closed');
    return;
  }
  settleSeatsAfterHand(t);
  // DV5: 8,000 ms when bots were revealed (time to read them), else 5,000 ms.
  const ms = reveals.length > 0 ? t.config.nextHandDelayWithRevealMs : t.config.nextHandDelayMs;
  // A handover asked for during the hand waits for the countdown, paused or not: everybody gets to read the result.
  if ((t.paused && t.handover === null) || practiceHumanSittingOut(t, false)) {
    // pause_rule / sitout_rule.practice: stop right here, no countdown; hand and result stay on screen (R0-L1).
    // The arena keeps the countdown it did not run, so RESUME continues "from the stage it stopped at".
    enterPaused(t, fx, true);
    if (t.config.kind === 'arena') t.pausedCountdownMs = ms;
    return;
  }
  t.phase = 'BETWEEN_HANDS';
  t.countdownDeadline = t.nowMs + ms;
  fx.push({ t: 'TIMER_START', id: NEXT_HAND_TIMER, ms });
}

export function countdownEnd(t: TableState, fx: Effect[], ctx: ReduceCtx): void {
  t.countdownDeadline = null;
  if (runHandover(t, fx)) return; // this room stops here; the other device goes on with it
  // A pause between hands is immediate in every room kind, so here only the practice sit-out rule can stop the deal.
  if (t.paused || practiceHumanSittingOut(t, true)) {
    enterPaused(t, fx, true);
    return;
  }
  startHand(t, fx, ctx);
}

/** Void the running hand: every dealt seat gets its start stack back (B-E7). No record is written for it. */
export function voidRunningHand(t: TableState, fx: Effect[]): void {
  const hand = t.hand;
  if (hand === null || hand.street === 'COMPLETE' || hand.street === 'VOIDED') return;
  for (const x of hand.startStacks) {
    const seat = t.seats[x.seat];
    if (seat) seat.stack = x.stack;
  }
  t.hand = { ...hand, street: 'VOIDED', toAct: null, turnSeq: hand.turnSeq + 1 };
  t.voidedHandId = hand.handId;
  cancelTurnTimer(t, fx);
  t.pendingBot = null;
}

/** E-ENG-INVARIANT: the hand is voided and the room pauses; the host screen shows the alert (W.ERROR). */
export function invariantFailure(t: TableState, fx: Effect[]): void {
  voidRunningHand(t, fx);
  enterPaused(t, fx, true);
  fx.push({ t: 'ERROR', code: 'E-ENG-INVARIANT' });
}

export function closeRoom(t: TableState, fx: Effect[], reason: Exclude<CloseReason, 'worker_fatal'>): void {
  cancelTurnTimer(t, fx);
  t.pendingBot = null;
  if (t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  t.countdownDeadline = null;
  t.phase = 'CLOSED';
  t.closingAfterHand = false;
  fx.push({
    t: 'SEND',
    to: 'all',
    env: envelope('H.CLOSED', 0, {
      summary: {
        reason,
        voidedHandId: t.voidedHandId,
        handsPlayed: t.handsPlayed,
        // The table seat stack at close (R0-L17); a voided hand has already given back its start stacks.
        seats: t.seats.flatMap((s) => (s === null ? [] : [{ seat: s.seat, name: s.nick, kind: s.kind, finalStack: s.stack }])),
        settings: t.config.settings,
      },
    }),
  });
  fx.push({ t: 'CLOSE_TRANSPORT' });
}

/** Wrap a hand-engine call: an E-ENG-INVARIANT voids and pauses; other errors propagate to the caller. */
export function guardInvariant(t: TableState, fx: Effect[], run: () => void): void {
  try {
    run();
  } catch (e) {
    if (e instanceof CheckyError && e.code === 'E-ENG-INVARIANT') {
      invariantFailure(t, fx);
      return;
    }
    throw e;
  }
}

/** DEAL_NOW: between hands, deal the next hand at once. false = not now. */
export function dealNow(t: TableState, fx: Effect[], ctx: ReduceCtx): boolean {
  if (t.phase !== 'BETWEEN_HANDS') return false;
  if (t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  countdownEnd(t, fx, ctx);
  return true;
}

/**
 * FAST_FORWARD: practice, once my seat folded in the running hand — the bots play the rest of this hand without a
 * thinking pause and the runout goes at 150 ms a street. The pause already running is cut short too. false = not now.
 */
export function fastForward(t: TableState, fx: Effect[], _ctx: ReduceCtx): boolean {
  const hand = t.hand;
  if (t.config.kind !== 'practice' || t.fastForward || hand === null || t.hostSeat === null) return false;
  if (hand.street === 'COMPLETE' || hand.street === 'VOIDED') return false;
  const me = hand.seats.find((p) => p.seat === t.hostSeat);
  if (me === undefined || !me.folded) return false;
  t.fastForward = true;
  const pb = t.pendingBot;
  if (pb !== null && !pb.thinkDone) {
    fx.push({ t: 'TIMER_CANCEL', id: botTimerId(pb.reqId) });
    fx.push({ t: 'TIMER_START', id: botTimerId(pb.reqId), ms: 0 });
  }
  if (hand.street === 'RUNOUT') {
    fx.push({ t: 'TIMER_CANCEL', id: runoutTimerId(hand.handId) });
    fx.push({ t: 'TIMER_START', id: runoutTimerId(hand.handId), ms: runoutDelayMs(t, false) });
  }
  return true;
}

/** The seat a hand dealt to these seats (sorted) with this button puts the big blind on (heads-up: not the button). */
function bigBlindOf(seats: number[], button: number): number {
  const after = seats.filter((s) => s > button).concat(seats.filter((s) => s <= button));
  return seats.length === 2 ? after[0]! : after[1]!;
}

/**
 * Who is dealt the next hand, with at most one person who asked to come in on their big blind (WAITING_BB, ux37 rule 3).
 * The button moves among the people already playing; the person whose turn at the big blind that makes it comes in, on
 * that seat and never as the button. So every waiter is in within one round, whatever the table's size: in a
 * two-player game the newcomer posts the big blind of the first three-handed deal.
 * Fewer than two others: there is no blind to wait for, so everybody who waits comes in now.
 */
function withWaitingBb(t: TableState, ctx: ReduceCtx): { seats: TableSeat[]; button: number | null } {
  const dealable = dealableSeats(t);
  const waiting = t.seats.filter((s): s is TableSeat => s !== null && s.status === 'WAITING_BB' && s.stack > 0 && s.leaving !== true);
  if (waiting.length === 0) return { seats: dealable, button: null };
  if (dealable.length < 2) {
    for (const w of waiting) w.status = 'ACTIVE';
    return { seats: dealableSeats(t), button: null };
  }
  const playing = dealable.map((s) => s.seat);
  const button = nextButton(t, playing, ctx);
  const after = (seat: number) => (seat - button + 64) % 64;
  for (const w of [...waiting].sort((a, b) => after(a.seat) - after(b.seat))) {
    if (bigBlindOf([...playing, w.seat].sort((a, b) => a - b), button) !== w.seat) continue;
    w.status = 'ACTIVE';
    break;
  }
  return { seats: dealableSeats(t), button };
}
