// A-ENG-LEGAL: what the seat to act may do (types.core.v1 LegalActions). The UI builds its buttons and amount
// ranges from this object only — it never computes betting rules itself (B-E4).
//
// Rules: min bet = BB, min raise increment = last FULL raise increment of the street (R3); an under-raise all-in
// does not reopen raising for a player who already acted unless the total raise they now face is a full raise
// (R4, TDA); with nobody else able to respond, betting and raising are closed (only call/fold make sense).
// `reopened` therefore means "raising is open for me" (R4 and someone can still respond).
// Every action this object advertises is accepted by applyAction ("advertised => accepted", property-tested).
// So `allIn.to` is the whole stack only while raising is open; when `reopened` is false it is capped at the
// call (or at my current bet when nothing is owed): min(maxTo, call?.to ?? myBet). Consumers draw a separate
// All-in control only when `allIn.to > (call?.to ?? myBet)` (lead decision R0 M2; the contract keeps
// `allIn: {to}` non-null).
// Readings fixed with 1-2/1-3 (impl-notes 0.1): fold always true on my turn; all-in call when stack <= call;
// bet null when stack < BB; raise null when maxTo < minTo (allIn remains) or when not reopened.
import type { EngineAction, LegalActions, SeatIndex } from '../protocol/view-types';
import { canAct, isBettingStreet, type HandSeatState, type HandState } from './state';

export function isReopened(s: HandState, p: HandSeatState): boolean {
  return p.actedLevel === null || s.currentBet - p.actedLevel >= s.lastRaiseSize;
}

export function othersCanAct(s: HandState, seat: SeatIndex): boolean {
  return s.seats.some((p) => p.seat !== seat && canAct(p));
}

export function legalActions(s: HandState, seat: SeatIndex): LegalActions | null {
  if (!isBettingStreet(s.street) || s.toAct !== seat) return null;
  const p = s.seats.find((x) => x.seat === seat);
  if (p === undefined || !canAct(p)) return null;

  const toCall = Math.max(0, s.currentBet - p.bet);
  const callAmount = Math.min(toCall, p.stack);
  const reopened = isReopened(s, p) && othersCanAct(s, seat);
  const maxTo = p.bet + p.stack;

  const call = toCall > 0 ? { amount: callAmount, to: p.bet + callAmount } : null;
  let bet: LegalActions['bet'] = null;
  let raise: LegalActions['raise'] = null;
  if (reopened && s.currentBet === 0 && p.stack >= s.bb) bet = { min: s.bb, max: maxTo };
  if (reopened && s.currentBet > 0) {
    const minTo = s.currentBet + s.lastRaiseSize;
    if (maxTo >= minTo) raise = { minTo, maxTo };
  }
  return {
    fold: true,
    check: toCall === 0,
    call,
    bet,
    raise,
    // Closed raising: only the all-in that is (at most) a call is still possible.
    allIn: { to: reopened ? maxTo : Math.min(maxTo, call?.to ?? p.bet) },
    reopened,
  };
}

/** A bot's wish as it arrives (bot.io.v1 BotDecision.action / amount). `action` is a string: anything else is "other". */
export interface BotChoice {
  action: string;
  amount: number | null;
}

/** An all-in that puts in more than the call is open to me (raising open and chips beyond the call). */
const allInRaises = (l: LegalActions): boolean => l.reopened && (l.call === null || l.allIn.to > l.call.to);

/**
 * The closest action `legal` accepts to a bot's decision (bot.io.v1 worker_rules; SS15-AC3). Rule bots and LLM bots
 * both go through it, so applyAction never rejects a bot. Ported from the original backend's normalizeBotAction
 * (game.service.ts:182-254) for its direction only: every limit comes from `legal` — the minimum raise is never
 * recomputed here (B-E4) and a closed raise is respected (B-E6). Amounts are street totals ("to"), floored to whole
 * chips; a missing or non-finite amount means the minimum.
 *
 *   fold    check when free, else fold          check  check, else call, else all-in
 *   call    call, else check, else all-in       allin  all-in at legal.allIn.to (capped to the call when raising is
 *                                                      closed, so it is logged as call/check — P-M2)
 *   bet     bet (clamped; at the whole stack -> all-in); no bet but a raise -> the raise rule
 *   raise   raise (clamped; at the whole stack -> all-in); no raise but a bet -> the bet rule
 *   bet/raise with neither open: all-in when it still raises (a stack below the minimum), else call, else check
 *   other   check when free, else fold
 * Examples (BB 100, facing 200, raise.minTo 300): {raise, 1} -> raise to 300 · {check} -> call · {bet, 250} -> raise to 300.
 */
export function nearestLegal(decision: BotChoice, legal: LegalActions): Omit<EngineAction, 'seat'> {
  const want = typeof decision.amount === 'number' && Number.isFinite(decision.amount) ? Math.floor(decision.amount) : null;
  const passive = (): Omit<EngineAction, 'seat'> => (legal.call !== null ? { type: 'call' } : legal.check ? { type: 'check' } : { type: 'allin', to: legal.allIn.to });
  const sized = (type: 'bet' | 'raise', min: number, max: number): Omit<EngineAction, 'seat'> => {
    const to = Math.min(max, Math.max(min, want ?? min));
    return to >= legal.allIn.to ? { type: 'allin', to: legal.allIn.to } : { type, to };
  };
  const aggressive = (first: 'bet' | 'raise'): Omit<EngineAction, 'seat'> => {
    const bet = legal.bet;
    const raise = legal.raise;
    if (first === 'bet' && bet !== null) return sized('bet', bet.min, bet.max);
    if (raise !== null) return sized('raise', raise.minTo, raise.maxTo);
    if (bet !== null) return sized('bet', bet.min, bet.max);
    return allInRaises(legal) ? { type: 'allin', to: legal.allIn.to } : passive();
  };
  switch (decision.action) {
    case 'fold':
      return legal.check ? { type: 'check' } : { type: 'fold' };
    case 'check':
      return legal.check ? { type: 'check' } : passive();
    case 'call':
      return passive();
    case 'bet':
      return aggressive('bet');
    case 'raise':
      return aggressive('raise');
    case 'allin':
      return { type: 'allin', to: legal.allIn.to };
    default:
      return legal.check ? { type: 'check' } : { type: 'fold' };
  }
}
