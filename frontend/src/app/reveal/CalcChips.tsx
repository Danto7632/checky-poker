// CalcChips (components.md 5.3; SC4 · Q-001 · D30 · T2-005 · F-JN-01): a bot's numbers at one decision, drawn only
// from its MetricsLite — never parsed from the thought sentence, never computed here. Order: ① Win (always) ② "vs n
// random hands" (n = metrics.opponents) ③ pot odds ④ needed ⑤ SPR ⑥ position; `compact` (arena feed rows) = ① and ②.
// ① follows ui-spec 0.5 through table/format.equityDisplay (shared with LiveOdds, ArenaMiniOdds and 4-3's CalcGrid):
// exact -> the value only, no badge, no tooltip; anything else (mc, or an old record without `method`) -> "≈" + the
// warn "Estimate ±x%" badge (hw null -> "Estimate"), with the samples tooltip only when `samples` is known. The
// visible value and badge are aria-hidden and one hidden sentence (calc.win + odds.sr.*) is read instead, so "≈" is
// never the only carrier of "estimate".
// Expected render: {method:'mc', equity:0.241, halfWidth95:0.0237, opponents:2} -> "Win chance ≈24.1% [Estimate ±2.4%]
// · vs 2 random hands".
import type { MetricsLite } from '@checky/engine/protocol';
import { countKey } from '../i18n/plural';
import { useI18n } from '../i18n/useT';
import { equityDisplay, formatInt, formatPercent1, formatPotOdds } from '../table/format';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';

const CHIP = 'num inline-flex min-h-6 items-center gap-1 rounded-sm border border-border px-2 text-small';

/** The Win chip's value + badge, also used by ArenaMiniOdds (same rules, smaller frame). `tight`: below 768 px the badge is the bare word, without its box. */
export function WinValue({ metrics, testId, tight = false }: { metrics: Pick<MetricsLite, 'equity' | 'method' | 'halfWidth95' | 'samples'>; testId?: string; tight?: boolean }) {
  const { t, lang } = useI18n();
  // `method` is optional on old records (rule 1: no method = estimate); the contract type always has it.
  const d = equityDisplay({ method: (metrics as { method?: MetricsLite['method'] }).method ?? null, value: metrics.equity, halfWidth95: metrics.halfWidth95, samples: metrics.samples }, lang);
  const label = d.badgeKey ? t(d.badgeKey, d.vars) : '';
  const word = t('odds.estimate.noHw');
  const badge = d.badgeKey ? (
    <Badge tone="warn" caps={false} className={tight ? 'max-md:h-auto max-md:bg-transparent max-md:px-0 max-md:leading-ui' : undefined} aria-hidden="true" data-testid={testId ? `${testId}Badge` : undefined}>
      {tight && label.startsWith(word) ? (
        <>
          {word}
          <span className="whitespace-pre max-md:hidden">{label.slice(word.length)}</span>
        </>
      ) : (
        label
      )}
    </Badge>
  ) : null;
  return (
    <>
      <span aria-hidden="true" className="font-semibold text-foreground" data-testid={testId}>
        {t(d.valueKey, d.vars)}
      </span>
      {badge && d.tipKey ? (
        <Tooltip content={t(d.tipKey, d.vars)}>
          <span className="inline-flex" data-testid={testId ? `${testId}Tip` : undefined}>
            {badge}
          </span>
        </Tooltip>
      ) : (
        badge
      )}
      <span className="sr-only">{`${t('calc.win')} ${t(d.srKey, d.vars)}`}</span>
    </>
  );
}

/** `testId` (a prefix) only where one CalcChips is on screen — panels repeat it once per decision. */
export function CalcChips({ metrics, compact = false, testId }: { metrics: MetricsLite; compact?: boolean; testId?: string }) {
  const { t, lang } = useI18n();
  const pct = (r: number) => t('odds.value.exact', { v: formatPercent1(r, lang) });
  return (
    <ul className="flex flex-wrap gap-2" data-testid={testId}>
      <li className={CHIP}>
        <span aria-hidden="true" className="text-muted-foreground">{t('calc.win')}</span>
        <WinValue metrics={metrics} {...(testId !== undefined ? { testId: `${testId}Win` } : {})} />
      </li>
      <li className={`${CHIP} text-muted-foreground`}>{t(countKey(lang, 'calc.vs', metrics.opponents), { n: formatInt(metrics.opponents, lang) })}</li>
      {compact ? null : (
        <>
          {metrics.potOdds !== null ? (
            <li className={CHIP}>
              <span className="text-muted-foreground">{t('calc.potOdds')}</span> {formatPotOdds(metrics.potOdds[0], metrics.potOdds[1], lang)}
            </li>
          ) : null}
          {metrics.required !== null ? (
            <li className={CHIP}>
              <span className="text-muted-foreground">{t('calc.needed')}</span> {pct(metrics.required)}
            </li>
          ) : null}
          {metrics.spr !== null ? (
            <li className={CHIP}>
              <span className="text-muted-foreground">{t('calc.spr')}</span> {new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(metrics.spr)}
            </li>
          ) : null}
          <li className={CHIP}>
            {metrics.position}
            {metrics.inPosition === null ? null : <span className="text-muted-foreground">{t(metrics.inPosition ? 'calc.inPosition' : 'calc.outOfPosition')}</span>}
          </li>
        </>
      )}
    </ul>
  );
}
