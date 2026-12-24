// BetPill (components.md 3.7): the chips a seat has in front of it this street, a pile and its amount; en shortens from
// 10,000 ("12.5k"), ja prints full numbers. In BB: "2.5 BB".
import { ChipStack } from './ChipStack';
import { useBigBlind, useChipFormat } from './chips';
import { chipLevel } from './format';

/** The pile and its label; TableMotion builds the same two pieces for the chips it sends across the felt. */
export const BET_PILL = 'inline-flex items-center gap-1';
export const BET_LABEL = 'num inline-flex h-6 items-center rounded-pill bg-raised px-2 text-small font-semibold whitespace-nowrap text-foreground shadow-e1';

export function BetPill({ amount }: { amount: number }) {
  const chips = useChipFormat();
  const bigBlind = useBigBlind();
  if (amount <= 0) return null;
  return (
    <span className={BET_PILL} data-bet-pill="">
      <ChipStack level={chipLevel(amount, bigBlind)} />
      <span className={BET_LABEL}>{chips.format(amount, { compact: true })}</span>
    </span>
  );
}
