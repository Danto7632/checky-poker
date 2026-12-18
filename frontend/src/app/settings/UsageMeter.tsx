// UsageMeter (components.md 6, ui-spec T-05 "AI usage"; US22 AC3, FS-HOST-8): this room's AI calls against the cap
// (DV10) — "AI calls in this room 12 / 300" with a bar that turns --warn from 80 % — and the tokens the provider
// reported (input + output), or "Token count not reported" when it reported none. Counted per room by the room's own
// decider, so a new table starts again from 0. No decider yet: "—" in the number places. The host's (or the practice
// player's) menu only: a guest's screen has no decider and never draws this (ADR-0009 — no key or usage facts).
import type { BotDecider } from '@/session';
import { useI18n } from '../i18n/useT';
import { nearCap, useDeciderUsage } from '../bots/useDeciderUsage';

export function UsageMeter({ decider }: { decider: BotDecider | null }) {
  const { t, lang } = useI18n();
  const usage = useDeciderUsage(decider);
  const n = (v: number) => new Intl.NumberFormat(lang).format(v);
  const text = t('usage.calls', { n: usage === null ? '—' : n(usage.calls), cap: usage === null ? '—' : n(usage.cap) });
  const tokens = usage === null ? null : usage.inputTokens === null && usage.outputTokens === null ? null : (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
  const ratio = usage === null || usage.cap <= 0 ? 0 : Math.min(1, usage.calls / usage.cap);
  return (
    <div className="flex flex-col gap-2" data-testid="T-05.usageMeter">
      <p className="num text-body">{text}</p>
      <div
        role="meter"
        aria-label={text}
        aria-valuemin={0}
        aria-valuemax={usage?.cap ?? 0}
        aria-valuenow={usage?.calls ?? 0}
        className="h-2 w-full overflow-hidden rounded-pill bg-input"
      >
        <div className={`h-full ${usage !== null && nearCap(usage) ? 'bg-warn' : 'bg-foreground'}`} style={{ width: `${ratio * 100}%` }} data-testid="T-05.usageBar" />
      </div>
      <p className="num text-small text-muted-foreground" data-testid="T-05.usageTokens">
        {usage === null ? '—' : tokens === null ? t('usage.noTokens') : t('usage.tokens', { n: n(tokens) })}
      </p>
    </div>
  );
}
