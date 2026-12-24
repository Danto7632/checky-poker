// ArenaMiniOdds (components.md 8, ui-spec A-02; PH-13, Q2-009): a small panel next to a bot's seat (<= 112 wide) with
// that bot's LAST decision's win chance — "Win chance" (micro, muted) + the value (small, 600, tabular). Same SC4 rule
// as CalcChips (reveal/CalcChips WinValue -> table/format.equityDisplay): an estimate is "≈" + the warn "Estimate ±x%"
// badge (hw null -> "Estimate"), the samples tooltip only when `samples` is known; exact is the value alone. The data
// is the metrics of the bot's newest decision in this hand (arena/thoughts: ArenaView.bots[].thoughts during the hand,
// result.botReveals at its end — R2-L2, so the panel does not blank when the hand ends) — the numbers the bot itself
// was given; nothing is computed here. Below 768 px it is as wide as the seat (72): the value and the bare "Estimate". No decision yet, or a decision without metrics (a fallback): nothing is drawn.
import type { PlayerView } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { WinValue } from '../reveal/CalcChips';
import { handThoughts } from './thoughts';

/** The metrics of `seat`'s newest decision in this hand, or null. */
export function lastMetrics(view: PlayerView, seat: number) {
  return handThoughts(view).filter((th) => th.seat === seat).at(-1)?.metrics ?? null;
}

export function ArenaMiniOdds({ view, seat }: { view: PlayerView; seat: number }) {
  const t = useT();
  const metrics = lastMetrics(view, seat);
  if (metrics === null) return null;
  return (
    <div className="num flex w-18 flex-col items-center rounded-sm bg-raised/90 px-1 py-0.5 shadow-e1 md:w-28 md:px-2 md:py-1" data-testid={`A-02.odds${seat}`}>
      <span aria-hidden="true" className="hidden text-micro text-muted-foreground md:inline">
        {t('calc.win')}
      </span>
      <span className="flex flex-wrap items-center justify-center gap-x-1 text-small leading-ui md:gap-1 md:leading-normal">
        <WinValue metrics={metrics} testId={`A-02.oddsValue${seat}`} tight />
      </span>
    </div>
  );
}
