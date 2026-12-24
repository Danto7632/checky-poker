// Display summaries for the bot reveal (components.md 5.1-5.2, ui-spec T-02). Pure functions of contract values: the
// result chip is a DISPLAY summary of who got chips (result.pots winners/shares) and where a bot folded (the public
// action log) — not a poker rule. Live tables build the outcomes from view.result + hand.actions; 4-3's history and
// share screens build the same map from a record (outcomesFromRecord, R3), so RevealPanel never needs a PlayerView.
import type { ActionLogEntry, ActionType, HandResult, Lang, SeatIndex, Street } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import type { MessageKey, TFunction } from '../i18n/useT';
import type { ChipFormat } from '../table/format';

export interface RevealOutcome {
  kind: 'won' | 'split' | 'lost' | 'folded';
  /** Chips won (won / split). */
  amount?: number;
  /** The street of the fold (folded). */
  foldedOn?: Street;
}

/**
 * One outcome per revealed bot seat. First match wins: the seat folded (its first fold in the log) -> folded; it won
 * chips -> split when any pot it won was shared, else won (the sum of its shares); otherwise it lost at showdown.
 * Example: pots [{winners:[1], shares:[1250]}, {winners:[3], shares:[1000]}], seat 4 folded preflop ->
 * {3: won 1000, 4: folded PREFLOP} (seat 1 is a person: not in `seats`, not in the map).
 */
export function outcomesFromResult(result: Pick<HandResult, 'pots'>, actions: readonly ActionLogEntry[], seats: readonly SeatIndex[]): Record<SeatIndex, RevealOutcome> {
  const out: Record<SeatIndex, RevealOutcome> = {};
  for (const seat of seats) {
    const fold = actions.find((a) => a.seat === seat && a.type === 'fold');
    if (fold !== undefined) {
      out[seat] = { kind: 'folded', foldedOn: fold.street };
      continue;
    }
    let amount = 0;
    let shared = false;
    for (const pot of result.pots) {
      const i = pot.winners.indexOf(seat);
      if (i < 0) continue;
      amount += pot.shares[i] ?? 0;
      if (pot.winners.length > 1) shared = true;
    }
    out[seat] = amount > 0 ? { kind: shared ? 'split' : 'won', amount } : { kind: 'lost' };
  }
  return out;
}

/** The same map for a hand record (V-02 history, SH-02 shared replay): its pots, its log, its revealed bot seats. */
export function outcomesFromRecord(record: Pick<HandRecordV1, 'pots' | 'actions' | 'botReveals'>): Record<SeatIndex, RevealOutcome> {
  return outcomesFromResult(record, record.actions, record.botReveals.map((r) => r.seat));
}

const STREET_KEY: Partial<Record<Street, MessageKey>> = {
  PREFLOP: 'street.preflop',
  FLOP: 'street.flop',
  TURN: 'street.turn',
  RIVER: 'street.river',
};

/** "Preflop" / "Flop"…; null for the non-betting streets (SHOWDOWN, RUNOUT…), which no decision is made on. */
export function streetLabel(street: Street, t: TFunction): string | null {
  const key = STREET_KEY[street];
  return key === undefined ? null : t(key);
}

/** The result chip: "Won 2,400", "Folded before the flop", "Folded on the turn", "Lost at showdown". */
export function outcomeText(o: RevealOutcome, t: TFunction, lang: Lang, chips: ChipFormat): string {
  if (o.kind === 'won' || o.kind === 'split') return t('reveal.won', { n: chips.format(o.amount ?? 0) });
  if (o.kind === 'lost') return t('reveal.lost');
  if (o.foldedOn === undefined || o.foldedOn === 'PREFLOP') return t('reveal.foldedPre');
  // The street name sits mid-sentence ("Folded on the flop"); ja has no case, so lowercasing changes nothing there.
  const street = streetLabel(o.foldedOn, t);
  return street === null ? t('reveal.foldedPre') : t('reveal.foldedOn', { street: street.toLocaleLowerCase(lang) });
}

const ACTION_KEY: Partial<Record<ActionType, MessageKey>> = {
  fold: 'action.fold',
  check: 'action.check',
  call: 'action.call',
  bet: 'action.bet',
  raise: 'action.raise',
  allin: 'action.allIn',
};

/**
 * "Raised to 1,200" for one decision. `amount` is BotReveal's decision amount, the street total the action reached
 * (the action log's `to`), so a call reads as the total called to.
 */
export function decisionText(action: ActionType, amount: number, t: TFunction, chips: ChipFormat): string {
  const key = ACTION_KEY[action];
  return key === undefined ? '' : t(key, { n: chips.format(amount) });
}
