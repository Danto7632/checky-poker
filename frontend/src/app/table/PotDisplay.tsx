// PotDisplay (components.md 3.6, W5 R1-pre F-JN-B1): ONE line — "POT" (label-caps), the displayed total on the same
// baseline and, with side pots, the side amounts after it in --fs-micro ("19,268 · 7,804"); it wraps only when wider
// than the board (FeltCentre caps it at the board's width). Height A <= 40, B <= 36. The total is settled pots + bets
// in front (display arithmetic, not a rule). Placement and "only while a hand is played" belong to FeltCentre.
import { useI18n } from '../i18n/useT';
import { formatChips } from './format';

export function PotDisplay({ total, pots }: { total: number; pots: readonly { amount: number }[] }) {
  const { t, lang } = useI18n();
  if (total <= 0) return null;
  return (
    <div className="flex flex-wrap items-baseline justify-center gap-x-2" data-testid="T-01.pot">
      <span className="label-caps text-muted-foreground">{t('table.pot')}</span>
      <span className="num text-title leading-tight font-bold whitespace-nowrap text-foreground">{formatChips(total, lang)}</span>
      {pots.length > 1 ? (
        <span className="num text-micro whitespace-nowrap text-muted-foreground">{pots.map((p) => formatChips(p.amount, lang)).join(' · ')}</span>
      ) : null}
    </div>
  );
}
