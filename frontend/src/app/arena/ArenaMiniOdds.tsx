// ArenaMiniOdds (components.md 8, ui-spec A-02; PH-13, Q2-009): the last line of a bot's name plate at a bot-only table
// (Seat `foot`), with that bot's LAST decision's win chance. Same SC4 rule as CalcChips (reveal/CalcChips WinValue ->
// table/format.equityDisplay): an estimate is "≈" + the warn word "Estimate" (its margin is in the tooltip, in the
// hidden sentence and beside the decision in the thought feed); exact is the value alone. The data is the metrics of the
// bot's newest decision in this hand (arena/thoughts: ArenaView.bots[].thoughts during the hand, result.botReveals at
// its end — R2-L2, so the line does not blank when the hand ends) — the numbers the bot itself was given; nothing is
// computed here. No decision yet, or one without metrics (a fallback): a dash, so the plate keeps its height
// (layout.ts TALL.aFoot 20 in one line; below 768 px bFoot 30 in two; on a phone held sideways one small line, the
// value with its "≈" alone — the word has no room in a plate lying down, and the feed beside the table says it).
// It used to be a box hanging under the seat, where it met the bet, the pot, the board and the result, and was cut off
// under the bottom seat.
import type { PlayerView } from '@checky/engine/protocol';
import { WinValue } from '../reveal/CalcChips';
import { handThoughts } from './thoughts';

/** The metrics of `seat`'s newest decision in this hand, or null. */
export function lastMetrics(view: PlayerView, seat: number) {
  return handThoughts(view).filter((th) => th.seat === seat).at(-1)?.metrics ?? null;
}

/** The line itself; the "Refilled" tag takes the same room while it shows. */
export const FOOT = 'num flex h-7.5 w-full flex-col items-center justify-center text-small leading-ui md:h-5 md:flex-row md:gap-1 flat:h-3.5 flat:text-micro';

export function ArenaMiniOdds({ view, seat }: { view: PlayerView; seat: number }) {
  const metrics = lastMetrics(view, seat);
  if (metrics === null) {
    return (
      <div aria-hidden="true" className={`${FOOT} text-subtle`}>
        —
      </div>
    );
  }
  return (
    <div className={FOOT} data-testid={`A-02.odds${seat}`}>
      <WinValue metrics={metrics} testId={`A-02.oddsValue${seat}`} tight />
    </div>
  );
}
