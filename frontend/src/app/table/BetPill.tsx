// BetPill (components.md 3.7): the chips a seat has in front of it this street, numbers only (G-6); en shortens
// from 10,000 ("12.5k"), ja prints full numbers. In BB: "2.5 BB".
import { useChipFormat } from './chips';

/** Also the look of the chips TableMotion sends across the felt. */
export const BET_PILL = 'num inline-flex h-6 items-center rounded-pill bg-raised px-2 text-small font-semibold text-foreground shadow-e1';

export function BetPill({ amount }: { amount: number }) {
  const chips = useChipFormat();
  if (amount <= 0) return null;
  return (
    <span className={BET_PILL} data-bet-pill="">
      {chips.format(amount, { compact: true })}
    </span>
  );
}
