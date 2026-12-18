// Bot badge (components.md section 6, ui-spec T-04): a neutral tag — "House" for a rule bot, "AI · Claude" for an llm
// bot with a provider, plain "AI" without one (share decode, M17S-08). AI badges carry the "Runs on the host's AI key"
// tooltip (SS18 rule 6); the tooltip is extra, never the only place a fact is stated (the badge text already says AI).
// `tip` is off where the badge sits inside another control or a list that repeats it (chat lines).
import type { BotEngine, ProviderId } from '@checky/engine/protocol';
import { useT, type TFunction } from '../i18n/useT';
import { Badge } from '../ui/Badge';
import { Tooltip } from '../ui/Tooltip';
import { providerName } from './provider';

export interface BotBadgeProps {
  /** Absent = a rule bot ("House"), also the fallback where a bot's engine is not known (R-07 without its BotInfo). */
  engine?: BotEngine | undefined;
  provider?: ProviderId | null | undefined;
  tip?: boolean;
}

/** The badge's words, also used in a seat's accessible name. */
export function botBadgeText(engine: BotEngine, provider: ProviderId | null, t: TFunction): string {
  if (engine === 'rule') return t('bot.badge.house');
  return provider === null ? t('bot.badge.aiOnly') : t('bot.badge.ai', { provider: providerName(provider, t) });
}

export function BotBadge({ engine = 'rule', provider = null, tip = true }: BotBadgeProps) {
  const t = useT();
  if (engine === 'rule') return <Badge tone="neutral">{t('bot.badge.house')}</Badge>;
  const text = botBadgeText(engine, provider, t);
  const badge = (
    <Badge tone="neutral" caps={false}>
      {text}
    </Badge>
  );
  if (!tip) return badge;
  // Pointer hover only, like LiveOdds' estimate badge: the tooltip adds detail the badge text already implies, so it
  // gets no tab stop of its own (one per bot seat would lengthen every keyboard path round the table).
  return (
    <Tooltip content={t('seat.aiTip')}>
      <span className="inline-flex">{badge}</span>
    </Tooltip>
  );
}
