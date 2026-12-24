// DecisionPanel (components.md 8, ui-spec V-02 / SH-02): one decision of the recording seat — title, VerdictTag,
// CalcGrid, "How is this calculated?", then whatever the screen adds (CoachPanel). No key is needed for any of it (SC3).
//   title    V-02 "Your decision: Called 300 on the preflop" (review.decision) · SH-02 "Hero's decision: …"
//            (replay.decision — the viewer is not Hero)
//   numbers  computeMetricsAt(record, actionIndex) (A-AI-METRICS-AT-ASYNC, metrics Worker), memoized per record and
//            decision, so going back to a decision asks nothing again. A superseded request rejects with AbortError —
//            not an error, the newer request is already on its way; any other rejection (Error('metrics reply
//            malformed'), a Worker that failed) hides the numbers rather than show a wrong or stale one (lead R0 S-m2).
//   verdict  only call_ok / call_short get a tag (good / critical); null (a bet or raise) says "No verdict when you bet
//            or raise" without a tag (US33 AC3). Nothing else is judged here.
import { useEffect, useState, type ReactNode } from 'react';
import type { DecisionMetrics } from '@checky/analysis';
import type { ActionLogEntry, HandRecordV1 } from '@checky/engine/record';
import { countKey } from '../i18n/plural';
import { useI18n } from '../i18n/useT';
import { decisionText, streetLabel } from '../reveal/format';
import { useChipFormat } from '../table/chips';
import { formatInt } from '../table/format';
import { Badge } from '../ui/Badge';
import { CalcGrid } from './CalcGrid';

export type ComputeMetricsAt = (record: HandRecordV1, actionIndex: number) => Promise<DecisionMetrics>;

// Per record object: the screen keeps one record for as long as it shows it, so a remount of the panel (the verdict
// panel folding, a breakpoint change) reuses what was computed. Entries go with the record.
const memo = new WeakMap<HandRecordV1, Map<number, DecisionMetrics>>();

const isAbort = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';

/** The decision's metrics: null while computing, 'hidden' after a failure, the value once known. */
function useDecisionMetrics(record: HandRecordV1, actionIndex: number, compute: ComputeMetricsAt | null): DecisionMetrics | null | 'hidden' {
  const known = memo.get(record)?.get(actionIndex) ?? null;
  const [state, setState] = useState<{ key: string; value: DecisionMetrics | 'hidden' } | null>(null);
  const key = `${record.id}:${actionIndex}`;
  useEffect(() => {
    if (known !== null || compute === null) return undefined;
    let live = true;
    compute(record, actionIndex).then(
      (m) => {
        const cache = memo.get(record) ?? new Map<number, DecisionMetrics>();
        cache.set(actionIndex, m);
        memo.set(record, cache);
        if (live) setState({ key, value: m });
      },
      (e: unknown) => {
        if (live && !isAbort(e)) setState({ key, value: 'hidden' });
      },
    );
    return () => {
      live = false;
    };
  }, [record, actionIndex, compute, known, key]);
  if (known !== null) return known;
  return state !== null && state.key === key ? state.value : null;
}

function VerdictTag({ verdict, testId }: { verdict: DecisionMetrics['verdict']; testId: string }) {
  const { t } = useI18n();
  if (verdict === null) return <p className="text-small text-muted-foreground" data-testid={testId}>{t('verdict.none')}</p>;
  return (
    <Badge tone={verdict === 'call_ok' ? 'good' : 'critical'} caps={false} data-testid={testId}>
      {t(verdict === 'call_ok' ? 'verdict.ok' : 'verdict.short')}
    </Badge>
  );
}

export interface DecisionPanelProps {
  record: HandRecordV1;
  decision: ActionLogEntry;
  heading: 'review.decision' | 'replay.decision';
  /** null while the review services load (the numbers show their skeleton meanwhile). */
  compute: ComputeMetricsAt | null;
  screen: 'V-02' | 'SH-02';
  children?: ReactNode;
}

export function DecisionPanel({ record, decision, heading, compute, screen, children = null }: DecisionPanelProps) {
  const { t, lang } = useI18n();
  const chips = useChipFormat();
  const metrics = useDecisionMetrics(record, decision.i, compute);
  const street = (streetLabel(decision.street, t) ?? '').toLocaleLowerCase(lang);
  const ready = metrics !== null && metrics !== 'hidden' ? metrics : null;
  return (
    <section aria-labelledby={`${screen}-decision`} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4" data-testid={`${screen}.decisionPanel`}>
      <h2 id={`${screen}-decision`} className="text-body font-semibold">
        {t(heading, { action: decisionText(decision.type, decision.to, t, chips), street })}
      </h2>
      {ready !== null ? <VerdictTag verdict={ready.verdict} testId={`${screen}.verdict`} /> : null}
      <CalcGrid metrics={metrics} testId={`${screen}.calcGrid`} />
      {ready !== null ? (
        <details className="text-small" data-testid={`${screen}.calcHow`}>
          <summary className="min-h-11 cursor-pointer py-2 text-info">{t('calc.how')}</summary>
          <p className="text-muted-foreground">{t(countKey(lang, 'calc.how.body', ready.equity.opponents), { n: formatInt(ready.equity.opponents, lang) })}</p>
        </details>
      ) : null}
      {children}
    </section>
  );
}
