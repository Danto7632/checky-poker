// decideRuleBot (A-ANL-RULEBOT, SS14): the key-free opponent and the LLM bot's fallback decider.
//
// Inputs are only the BotInput (that bot's own projected view, its metrics, its legal actions and style), so a
// rule bot cannot see another seat's cards (SS14 rule 1). Randomness comes only from the injected Rng: same input
// and same seed give the same decision (rule 4).
//
// Preflop: the hand's combo percentile (preflop.ts) against the style's open / call / 3-bet ranges, opened up by the
// number of opponents and by a draw (REACH), so tables of every size have hands that end before the flop and hands
// that go on; calls also need equity >= required - callSlack, which keeps junk from calling big all-ins. Postflop:
// strength = equity x (N + 1) against value / raise thresholds, pot odds plus a drawn doubt for calls, a
// style-dependent bluff chance when checked to.
//
// Amounts are always picked inside `legal` (bet.min..max, raise.minTo..maxTo, allIn.to) and never recomputed
// from the betting rules (B-E4). A bet or raise to the range max is the same chips as an all-in, so 'allin' is
// sent only where no raise is offered: an opening hand in an unopened pot whose stack is below a min-raise. It is
// sent only as its own action, i.e. allIn.to above the call and raising open (consumer rule, lead review R0 3.1
// M2); otherwise a closed raise leaves call / check / fold, with the same call test as facing a raise (R0 3.2 M1:
// before this, an unopened pot with raise null folded every hand, AA included).
//
// reason: a template sentence in the room language built only from input.metrics, rounded like the UI (one
// decimal). Monte Carlo equity gets "about" / 「約」, exact equity does not (ui-spec 0.5 rule 7, SC4). Pot odds
// and required equity are exact arithmetic, so they never get the qualifier. No hand names (no i18n here), no
// "GTO". lang 'ko' gets Korean in the operator's local builds (reason-ko.ts) and en everywhere else (D-S5).
import type { EngineActionType } from '@checky/engine/protocol';
import type { Rng } from '@checky/engine/util';
import { potSize } from '../metrics/pot-odds';
import type { BotDecision, BotInput, DecisionMetrics } from './contract';
import { preflopPercentile } from './preflop';
import { reasonKo } from './reason-ko';
import { STYLES, type StyleParams } from './styles';

interface Choice {
  action: EngineActionType;
  amount: number | null;
  /** How far the deciding number is past its threshold; feeds confidence. */
  edge: number;
}

/** Uniform in [0, 1) from one 32-bit draw. */
const unit = (rng: Rng): number => rng.nextUint32() / 0x1_0000_0000;

function clampTo(target: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(target)));
}

/**
 * How far a preflop range opens up, by opponents still in the hand (index 0 = one opponent): the range is the style's
 * own share times a number drawn between `from` and `to` for every decision. Few opponents leave more hands worth
 * playing; the draw is what makes one hand end before the flop and the next one a fight. The style's own share is
 * always played (from >= 1). Design values, checked by test/sim/hand-shape.test.ts.
 */
const REACH: readonly { from: number; to: number }[] = [
  { from: 2.1, to: 4.6 },
  { from: 1.2, to: 2.5 },
  { from: 1.1, to: 2.2 },
  { from: 1, to: 1.3 },
  { from: 1, to: 1.1 },
];
/** The worst hands stay out whatever the draw says. */
const WIDEST = 0.85;
/** A raise up to this many big blinds meets the whole range above; past it the extra part shrinks with the price. */
const SMALL_RAISE_BB = 3.5;
/** Of the hands only the draw let in, the share that limps instead of raising. */
const LIMP = 0.4;
/** Chance to only call with a re-raising hand. */
const TRAP = 0.25;
/**
 * After the flop a bet means more than a random hand: a hand below average asks for up to this much equity on top,
 * drawn every time. An average hand or better (strength >= 1, a board that everyone shares included) trusts the odds.
 */
const DOUBT = 0.2;

function preflop(input: BotInput, style: StyleParams, rng: Rng): Choice {
  const { legal, view, metrics } = input;
  const hand = view.hand!;
  const [a, b] = view.me.holeCards!;
  const p = preflopPercentile(a, b);
  const bb = view.room.settings.bb;
  const eq = metrics.equity.value;
  const required = metrics.requiredEquity ?? 0;
  const raised = hand.currentBet > bb;
  // Whoever answers a raise is up against a hand picked from the whole table, so the players who folded count half.
  const dealt = view.seats.filter((s) => (s.occupant?.inHand ?? null) !== null).length - 1;
  const rivals = raised ? Math.floor((metrics.equity.opponents + dealt) / 2) : metrics.equity.opponents;
  const { from, to } = REACH[Math.min(Math.max(rivals, 1), REACH.length) - 1]!;
  const drawn = unit(rng);
  /** A style's share `base`, opened up for this decision; `price` (0..1) shrinks the extra part. */
  const open = (base: number, price = 1): number => {
    const least = Math.min(WIDEST, base * from);
    return base + (least + (Math.min(WIDEST, base * to) - least) * drawn - base) * price;
  };
  /** The preflop call test: hand inside the `top` fraction and equity covering the price minus the style's slack. */
  const calls = (top: number): boolean => legal.call !== null && p <= top && eq >= required - style.callSlack;

  if (!raised) {
    // Unopened or limped. A free look (the big blind's option) is raised with the style's own range only; otherwise a
    // hand that only the draw let in raises or limps.
    const drawnIn = p > style.openTop;
    const top = legal.check ? style.openTop : open(style.openTop);
    if (p <= top && legal.raise !== null) {
      if (drawnIn && legal.call !== null && unit(rng) < LIMP) return { action: 'call', amount: null, edge: eq - required };
      const limpers = hand.actions.filter((x) => x.street === 'PREFLOP' && x.type === 'call').length;
      const size = clampTo((style.openSizeBb + limpers) * bb, legal.raise.minTo, legal.raise.maxTo);
      return { action: 'raise', amount: size, edge: top - p };
    }
    if (legal.raise === null) {
      // Raising is closed: a stack below a min-raise, or nobody left who could respond (a short BB all-in from
      // the blind). An opening hand goes all-in when that is its own action; with nothing to call, `call?.to`
      // falls back to the current bet, which then is my bet. Otherwise the opening range may still call: the
      // hand would have raised, so it is not a hand that folds to the price (the equity test still applies).
      const ownAllIn = legal.reopened && legal.allIn.to > (legal.call?.to ?? hand.currentBet);
      if (p <= style.openTop && ownAllIn) return { action: 'allin', amount: legal.allIn.to, edge: style.openTop - p };
      if (calls(Math.max(style.callTop, style.openTop))) return { action: 'call', amount: null, edge: eq - required };
    }
    if (legal.check) return { action: 'check', amount: null, edge: p - style.openTop };
    return { action: 'fold', amount: null, edge: p - style.openTop };
  }
  // Facing a raise. An all-in is never called wider than the style's own range: the extra part fades with the price.
  const top = open(style.callTop, Math.min(1, (SMALL_RAISE_BB * bb) / hand.currentBet));
  if (p <= style.threeBetTop && legal.raise !== null && !(calls(top) && unit(rng) < TRAP)) {
    return { action: 'raise', amount: clampTo(3 * hand.currentBet, legal.raise.minTo, legal.raise.maxTo), edge: style.threeBetTop - p };
  }
  if (calls(top)) return { action: 'call', amount: null, edge: eq - required };
  if (legal.check) return { action: 'check', amount: null, edge: 0 };
  return { action: 'fold', amount: null, edge: Math.max(p - top, required - eq) };
}

function postflop(input: BotInput, style: StyleParams, rng: Rng): Choice {
  const { legal, view, metrics } = input;
  const eq = metrics.equity.value;
  const strength = eq * (metrics.equity.opponents + 1);
  const pot = potSize(view);
  const size = style.sizes[Math.floor(unit(rng) * style.sizes.length)] ?? 0.5;

  if (legal.call === null) {
    if (legal.bet !== null && (strength >= style.valueStrength || unit(rng) < style.bluffFreq)) {
      return { action: 'bet', amount: clampTo(size * pot, legal.bet.min, legal.bet.max), edge: strength - style.valueStrength };
    }
    if (legal.check) return { action: 'check', amount: null, edge: style.valueStrength - strength };
    return { action: 'fold', amount: null, edge: 0 };
  }
  const required = metrics.requiredEquity ?? 0;
  if (legal.raise !== null && strength >= style.raiseStrength) {
    const to = clampTo(legal.call.to + size * (pot + legal.call.amount), legal.raise.minTo, legal.raise.maxTo);
    return { action: 'raise', amount: to, edge: strength - style.raiseStrength };
  }
  const needed = required - style.callSlack + (strength < 1 ? DOUBT * unit(rng) : 0);
  if (eq >= needed) return { action: 'call', amount: null, edge: eq - needed };
  return { action: 'fold', amount: null, edge: needed - eq };
}

const VERB_EN: Record<EngineActionType, string> = {
  fold: 'folding',
  check: 'checking',
  call: 'calling',
  bet: 'betting',
  raise: 'raising',
  allin: 'going all-in',
};
const VERB_JA: Record<EngineActionType, string> = {
  fold: 'フォールド',
  check: 'チェック',
  call: 'コール',
  bet: 'ベット',
  raise: 'レイズ',
  allin: 'オールイン',
};

/** Same rounding as the UI: x * 100 with one decimal (ui-spec 0.5 rule 2, CalcChips). */
const pct = (x: number): string => (x * 100).toFixed(1);

export function reasonText(m: DecisionMetrics, action: EngineActionType, lang: BotInput['lang']): string {
  const n = m.equity.opponents;
  const estimate = m.equity.method === 'mc';
  const win = pct(m.equity.value);
  const odds = m.potOdds === null || m.requiredEquity === null ? null : { ratio: (m.potOdds.pot / m.potOdds.call).toFixed(1), needed: pct(m.requiredEquity) };
  if (lang === 'ko' && reasonKo !== null) return reasonKo({ opponents: n, win, estimate, odds, action });
  if (lang === 'ja') {
    return `ランダムな${n}つの手札に対する勝率${estimate ? '約' : ''}${win}%${odds === null ? '' : `、ポットオッズ${odds.ratio} : 1で必要勝率${odds.needed}%`} — ${VERB_JA[action]}。`;
  }
  return `Win chance ${estimate ? 'about ' : ''}${win}% vs ${n} random hand${n === 1 ? '' : 's'}${odds === null ? '' : `; pot odds ${odds.ratio} : 1 needs ${odds.needed}%`} — ${VERB_EN[action]}.`;
}

export function decideRuleBot(input: BotInput, rng: Rng): BotDecision {
  if (input.view.hand === null || input.view.me.holeCards === null) throw new Error('decideRuleBot: needs a hand and hole cards');
  const style = STYLES[input.style];
  const choice = input.view.hand.street === 'PREFLOP' ? preflop(input, style, rng) : postflop(input, style, rng);
  // confidence = 0.5 + edge / 2, clamped so a rule bot never claims certainty, two decimals.
  const confidence = Math.round(Math.min(0.95, Math.max(0.05, 0.5 + choice.edge / 2)) * 100) / 100;
  return {
    action: choice.action,
    amount: choice.amount,
    reason: reasonText(input.metrics, choice.action, input.lang),
    confidence,
    chat: null,
    source: 'rule',
    fallbackCode: null,
    usage: null,
  };
}
