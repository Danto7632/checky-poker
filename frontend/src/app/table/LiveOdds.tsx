// LiveOdds for practice (components.md 3.12, ui-spec 0.5, US20). Shows only DecisionMetrics from the metrics Worker
// (computeMetricsAsync(view, 'display')) — the screen computes no equity.
//
// When: once per new turn of mine (hand id + turnSeq with toAct = me); snapshots that only move the clock do not
// recompute, and a result for an older turn is dropped. Off (PR-01 / menu toggle) = zero calls.
// Look: the win chance is the big number, with a bar under it whose mark is what a call needs, so "enough or not" is seen
// before any number is read. Then the figures: needed, pot odds (from 768 px and where the table has the height; the mark
// already says it) and the assumption, "vs n random hands".
// States: nothing for the first 300 ms, then "—" in the number slot (no shimmer, so it does not blink every turn);
// the mark and the call figures only when there is something to call; failure or slowness (E-ANL-SLOW) hides the panel
// until the next turn (silent). An AbortError is not a failure: computeMetricsAsync rejects a request with it when a
// newer request replaces it (Stephen, ml.md D-ML-9), so the panel keeps its state and waits for that newer result.
// SC4: exact -> value only (T2-005); estimate -> "≈" + "Estimate ±x%" next to the label. The visible value and that tag
// are aria-hidden and one hidden sentence (odds.sr.*) is read instead of relying on "≈".
// Size: 176 x 108 at most below 768 (beside my cards, no taller than they are: layout.ts FELT.bHero), 208 x 142 from 768
// (FELT.aHero), every line on one row in en and ja. Layout C (a phone held sideways, `flat`): 144 wide beside my seat —
// the number, the bar and what a call needs; the label, the estimate tag and the assumption are read out, not drawn.
import { useEffect, useRef, useState } from 'react';
import type { DecisionMetrics, MetricsView } from '@checky/analysis';
import type { PlayerView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { countKey } from '../i18n/plural';
import { Tooltip } from '../ui/Tooltip';
import { equityDisplay, formatInt, formatPercent1, formatPotOdds } from './format';

export type ComputeMetrics = (view: MetricsView) => Promise<DecisionMetrics>;

const PLACEHOLDER_MS = 300;

// DOMException('AbortError') from the metrics client; matched by name so a plain Error named AbortError counts too.
const isAbortError = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';

const percent = (share: number) => `${Math.min(1, Math.max(0, share)) * 100}%`;

type State = { kind: 'idle' } | { kind: 'loading'; showDash: boolean } | { kind: 'ready'; metrics: DecisionMetrics } | { kind: 'failed' };

export function LiveOdds({ view, compute, enabled }: { view: PlayerView; compute: ComputeMetrics | undefined; enabled: boolean }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const hand = view.hand;
  const myTurn = hand !== null && view.me.seat !== null && hand.toAct === view.me.seat && view.me.legal !== null;
  const turnKey = myTurn ? `${hand.handId}:${hand.turnSeq}` : null;
  // The latest view, read when a new turn starts; not a dependency so clock-only updates never recompute.
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    if (!enabled || compute === undefined || turnKey === null) {
      setState({ kind: 'idle' });
      return undefined;
    }
    let current = true;
    setState({ kind: 'loading', showDash: false });
    const dash = setTimeout(() => current && setState((s) => (s.kind === 'loading' ? { kind: 'loading', showDash: true } : s)), PLACEHOLDER_MS);
    compute(viewRef.current).then(
      (metrics) => current && setState({ kind: 'ready', metrics }),
      (e: unknown) => current && !isAbortError(e) && setState({ kind: 'failed' }),
    );
    return () => {
      current = false; // a late result for this turn is dropped
      clearTimeout(dash);
    };
  }, [enabled, compute, turnKey]);

  if (!enabled || state.kind === 'idle' || state.kind === 'failed') return null;
  if (state.kind === 'loading' && !state.showDash) return null;

  const m = state.kind === 'ready' ? state.metrics : null;
  const d = m ? equityDisplay({ method: m.equity.method, value: m.equity.value, halfWidth95: m.equity.halfWidth95, samples: m.equity.samples }, lang) : null;
  const estimate = d?.badgeKey ? (
    <span aria-hidden="true" className="num flat:hidden" data-testid="T-01.oddsBadge">
      {t(d.badgeKey, d.vars)}
    </span>
  ) : null;
  const needed = m?.potOdds ? m.requiredEquity : null;
  return (
    <section aria-label={t('menu.liveOdds')} className="flex w-44 flex-col rounded-md bg-raised/90 px-3 py-2 text-micro leading-ui whitespace-nowrap shadow-e1 md:w-52 md:py-2.5 flat:w-36 flat:px-2 flat:py-1" data-testid="T-01.liveOdds">
      <dl className="flex flex-col">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-muted-foreground">
          <dt className="flat:sr-only">{t('odds.win')}</dt>
          <dd className="contents">
            {estimate && d?.tipKey ? (
              <Tooltip content={t(d.tipKey, d.vars)}>
                <span>{estimate}</span>
              </Tooltip>
            ) : (
              estimate
            )}
            <span aria-hidden="true" className="num w-full text-title leading-tight font-bold text-foreground md:text-h2 flat:text-body" data-testid="T-01.oddsValue">
              {d ? t(d.valueKey, d.vars) : '—'}
            </span>
            {d ? <span className="sr-only">{t(d.srKey, d.vars)}</span> : null}
            <span aria-hidden="true" className="relative my-1 h-1.5 w-full rounded-pill bg-input md:my-1.5 flat:my-1" data-testid="T-01.oddsBar">
              {m ? <span className="absolute inset-y-0 left-0 rounded-pill bg-info" style={{ width: percent(m.equity.value) }} /> : null}
              {needed !== null ? <span className="absolute -inset-y-0.75 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: percent(needed) }} data-testid="T-01.oddsNeeded" /> : null}
            </span>
          </dd>
        </div>
        {m?.potOdds ? (
          <>
            {needed !== null ? (
              <div className="flex justify-between gap-2 md:text-small flat:text-micro">
                <dt className="text-muted-foreground">{t('odds.needed')}</dt>
                <dd className="num font-semibold">{t('odds.value.exact', { v: formatPercent1(needed, lang) })}</dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-2 max-md:sr-only md:text-small short:sr-only flat:sr-only">
              <dt className="text-muted-foreground">{t('odds.potOdds')}</dt>
              <dd className="num">{formatPotOdds(m.potOdds.pot, m.potOdds.call, lang)}</dd>
            </div>
          </>
        ) : null}
      </dl>
      {m ? <p className="truncate text-muted-foreground flat:sr-only">{t(countKey(lang, 'odds.vs', m.equity.opponents), { n: formatInt(m.equity.opponents, lang) })}</p> : null}
    </section>
  );
}
