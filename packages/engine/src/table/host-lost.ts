// The host cut off from everyone (SS12 rule 2, ADR-0008 "host self-isolation"). The main thread posts
// W.ONLINE{online: navigator.onLine && (an open relay socket || a guest frame within 3,500 ms)} on every change
// (PH-02); the reducer gets ONLINE:
//   OPENING + true                -> WAITING (the relay registered — PH-06)
//   online -> false               -> every room timer stops with what it had left; local N-HOST-ISOLATED; a
//                                    hostReconnectWaitMs (DV7) timer starts
//   false -> true within DV7      -> the timers go on from where they stopped (same turn, same remaining ms)
//   DV7 passes                    -> the running hand is voided (start stacks back) and the room CLOSED with
//                                    reason host_lost — the same conclusion every guest reaches on its own
// ponytail: only the timers running at the cut are frozen; a command the isolated host gives meanwhile (its own
// ACT) schedules the next turn's timer normally. Block host commands while isolated if that shows up in practice.
import { NEXT_HAND_TIMER, RUNOUT_DELAYS_MS, botTimerId, cancelTurnTimer, runoutTimerId, scheduleTurn, turnTimerId } from './timers';
import { closeRoom, notice, voidRunningHand } from './between-hands';
import type { Effect, ReduceCtx, TableState } from './state';

export const ISOLATION_TIMER = 'isolated';

const remaining = (deadline: number | null, now: number): number | null => (deadline === null ? null : Math.max(0, deadline - now));

/** online -> false. Returns false when already isolated (nothing changes). */
export function isolate(t: TableState, fx: Effect[]): boolean {
  if (t.isolation !== null) return false;
  t.isolation = { sinceMs: t.nowMs, turnMs: remaining(t.turnDeadline, t.nowMs), countdownMs: remaining(t.countdownDeadline, t.nowMs) };
  cancelTurnTimer(t, fx);
  if (t.countdownDeadline !== null) fx.push({ t: 'TIMER_CANCEL', id: NEXT_HAND_TIMER });
  t.countdownDeadline = null;
  if (t.pendingBot !== null) fx.push({ t: 'TIMER_CANCEL', id: botTimerId(t.pendingBot.reqId) });
  t.pendingBot = null; // asked again on reconnect
  if (t.hand?.street === 'RUNOUT') fx.push({ t: 'TIMER_CANCEL', id: runoutTimerId(t.hand.handId) });
  notice(fx, 'N-HOST-ISOLATED', {}, 'local');
  fx.push({ t: 'TIMER_START', id: ISOLATION_TIMER, ms: t.config.hostReconnectWaitMs });
  return true;
}

/** false -> true within DV7. Returns false when the host was not isolated. */
export function reconnect(t: TableState, fx: Effect[], ctx: ReduceCtx): boolean {
  const iso = t.isolation;
  if (iso === null) return false;
  t.isolation = null;
  fx.push({ t: 'TIMER_CANCEL', id: ISOLATION_TIMER });
  const hand = t.hand;
  const running = t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';
  if (running && hand !== null && hand.street === 'RUNOUT') {
    fx.push({ t: 'TIMER_START', id: runoutTimerId(hand.handId), ms: RUNOUT_DELAYS_MS[1] });
  } else if (running && hand !== null && hand.toAct !== null) {
    if (t.seats[hand.toAct]?.kind === 'human' && iso.turnMs !== null) {
      t.turnTimerId = turnTimerId(hand.handId, hand.turnSeq);
      t.turnDeadline = t.nowMs + iso.turnMs;
      fx.push({ t: 'TIMER_START', id: t.turnTimerId, ms: iso.turnMs });
    } else {
      scheduleTurn(t, fx, ctx); // a bot's turn: ask again (its request was dropped at the cut)
    }
  }
  if (t.phase === 'BETWEEN_HANDS' && iso.countdownMs !== null) {
    t.countdownDeadline = t.nowMs + iso.countdownMs;
    fx.push({ t: 'TIMER_START', id: NEXT_HAND_TIMER, ms: iso.countdownMs });
  }
  return true;
}

/** DV7 passed while isolated. */
export function isolationExpired(t: TableState, fx: Effect[]): void {
  t.isolation = null;
  voidRunningHand(t, fx);
  closeRoom(t, fx, 'host_lost');
}
