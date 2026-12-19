// CalcGrid (components.md 8, ui-spec V-02 / §0.5): the numbers of one decision, every one read from DecisionMetrics —
// never computed here and never parsed from a coaching sentence.
//   Win chance  WinValue (the CalcChips piece shared with ArenaMiniOdds): exact -> the value only; an estimate -> "≈" +
//               the warn "Estimate ±x%" badge (hw rounded up), its samples tooltip only when samples is known; value and
//               badge aria-hidden, one hidden sentence read instead. Under it the basis "vs n random hands" (n =
//               equity.opponents, en singular for 1 — w5-r3-design-pre §2), always shown (basis 'vs_random_hands').
//   Pot odds    "2.5 : 1" (table/format.formatPotOdds) · Needed to call (requiredEquity) — omitted when null (no call
//               was faced) · SPR, preflop null -> "Not shown before the flop" · Position + in / out (omitted when null).
// Loading is a skeleton in place of the numbers (budget p95 <= 500 ms); `metrics === 'hidden'` (the Worker answered
// with a malformed reply or failed) hides the numbers and keeps the labels' frame out too — nothing wrong is shown.
// Expected render: {equity: {value: .241, method: 'mc', halfWidth95: .0237, opponents: 3}, potOdds: {pot: 6000, call:
// 2400}, spr: null} -> "Win chance ≈24.1% [Estimate ±2.4%] · vs 3 random hands · Pot odds 2.5 : 1 · … · SPR Not shown
// before the flop".
import type { DecisionMetrics } from '@checky/analysis';
import { countKey } from '../i18n/plural';
import { useI18n } from '../i18n/useT';
import { WinValue } from '../reveal/CalcChips';
import { formatInt, formatPercent1, formatPotOdds } from '../table/format';
import { Skeleton } from '../ui/Skeleton';

const ROW = 'flex min-h-8 items-baseline justify-between gap-4 border-b border-border py-1 last:border-b-0';

export function CalcGrid({ metrics, testId }: { metrics: DecisionMetrics | null | 'hidden'; testId: string }) {
  const { t, lang } = useI18n();
  if (metrics === 'hidden') return null;
  if (metrics === null) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" data-testid={`${testId}Loading`}>
        {[0, 1, 2, 3].map((k) => (
          <Skeleton key={k} className="h-6 w-full" />
        ))}
      </div>
    );
  }
  const { equity } = metrics;
  return (
    <dl className="num flex flex-col text-small" data-testid={testId}>
      <div className={ROW}>
        <dt className="text-muted-foreground">{t('calc.win')}</dt>
        <dd className="flex flex-col items-end gap-0.5">
          <span className="flex flex-wrap items-center justify-end gap-2">
            <WinValue metrics={{ equity: equity.value, method: equity.method, halfWidth95: equity.halfWidth95, samples: equity.samples }} testId={`${testId}Win`} />
          </span>
          <span className="text-micro text-muted-foreground" data-testid={`${testId}Basis`}>
            {t(countKey(lang, 'calc.vs', equity.opponents), { n: formatInt(equity.opponents, lang) })}
          </span>
        </dd>
      </div>
      {metrics.potOdds !== null ? (
        <div className={ROW}>
          <dt className="text-muted-foreground">{t('calc.potOdds')}</dt>
          <dd>{formatPotOdds(metrics.potOdds.pot, metrics.potOdds.call, lang)}</dd>
        </div>
      ) : null}
      {metrics.requiredEquity !== null ? (
        <div className={ROW}>
          <dt className="text-muted-foreground">{t('calc.needed')}</dt>
          <dd>{t('odds.value.exact', { v: formatPercent1(metrics.requiredEquity, lang) })}</dd>
        </div>
      ) : null}
      <div className={ROW}>
        <dt className="text-muted-foreground">{t('calc.spr')}</dt>
        <dd>{metrics.spr === null ? t('calc.spr.pre') : new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(metrics.spr)}</dd>
      </div>
      <div className={ROW}>
        <dt className="text-muted-foreground">{t('calc.position')}</dt>
        <dd>
          {metrics.position.label}
          {metrics.position.inPosition === null ? null : <span className="ml-2 text-muted-foreground">{t(metrics.position.inPosition ? 'calc.inPosition' : 'calc.outOfPosition')}</span>}
        </dd>
      </div>
    </dl>
  );
}
