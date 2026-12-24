// One decision in an expanded RevealBotCard (components.md 5.2): street tag, what the bot did, the THOUGHT label with
// its sentence (a thought trimmed for size already ends with "…" — the screen adds no marker, trimmed_note), the
// numbers it was given (CalcChips, only when metrics exist) and, for a decision house rules made because the AI did
// not answer in time, the warn "Backup move" tag. Text nodes only: a thought is model output (C-AC2).
import type { BotRevealDecision } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { useChipFormat } from '../table/chips';
import { Badge } from '../ui/Badge';
import { CalcChips } from './CalcChips';
import { decisionText, streetLabel } from './format';

export function ThoughtLine({ decision }: { decision: BotRevealDecision }) {
  const t = useT();
  const chips = useChipFormat();
  const street = streetLabel(decision.street, t);
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3" data-action-index={decision.actionIndex}>
      <p className="flex flex-wrap items-center gap-2 text-small">
        {street !== null ? <Badge tone="neutral">{street}</Badge> : null}
        <span className="num font-semibold text-foreground">{decisionText(decision.action, decision.amount, t, chips)}</span>
        {decision.fallback ? (
          <Badge tone="warn" caps={false} data-backup="">
            {t('reveal.backup')}
          </Badge>
        ) : null}
      </p>
      <p className="flex flex-col gap-0.5">
        <span className="label-caps text-primary">{t('reveal.thought')}</span>
        <span className="text-small break-words whitespace-pre-wrap text-foreground">{decision.thought}</span>
      </p>
      {decision.metrics !== null ? <CalcChips metrics={decision.metrics} /> : null}
    </li>
  );
}
