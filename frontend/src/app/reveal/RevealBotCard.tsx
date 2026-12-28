// RevealBotCard (components.md 5.2): one BotReveal as it came — nothing here reads a live view. Collapsed: avatar,
// name, BotBadge (AI bots only: every card here is a bot's), the two hole cards, the headline (the LAST decision's thought, two lines) and the result chip.
// Expanded ("Show every decision", aria-expanded): every decision (ThoughtLine). At the bottom the native
// <details> "What this bot could see" states the input rule (D7) in words. A bot without decisions (dealt in, never
// asked — e.g. everyone folded to its big blind) shows no headline and no expand button.
// The headline fades in and rises 8 px on its M-REVEAL slot (reveal/timeline.ts); reduced motion keeps the fade only.
import { useId, useState } from 'react';
import type { BotReveal } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { BotBadge } from '../bots/BotBadge';
import { PlayingCard } from '../cards/PlayingCard';
import { useI18n } from '../i18n/useT';
import { useChipFormat } from '../table/chips';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { outcomeText, type RevealOutcome } from './format';
import { ThoughtLine } from './ThoughtLine';
import { headlineStyle } from './timeline';

export interface RevealBotCardProps {
  reveal: BotReveal;
  outcome: RevealOutcome;
  /** Position in the panel and panel size: the M-REVEAL slot of the headline. */
  index: number;
  count: number;
}

const OUTCOME_TONE = { won: 'good', split: 'good', lost: 'neutral', folded: 'neutral' } as const;

export function RevealBotCard({ reveal, outcome, index, count }: RevealBotCardProps) {
  const { t, lang } = useI18n();
  const chips = useChipFormat();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const last = reveal.decisions.at(-1);
  return (
    <article aria-label={reveal.name} className="flex flex-col gap-3 rounded-md bg-raised p-3" data-testid={`T-02.bot${reveal.seat}`}>
      <div className="flex items-start gap-3">
        <BotAvatar seat={reveal.seat} size={32} engine={reveal.engine} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="truncate text-body font-semibold">{reveal.name}</span>
            {reveal.engine === 'llm' ? <BotBadge engine="llm" provider={reveal.provider} /> : null}
          </p>
          <Badge tone={OUTCOME_TONE[outcome.kind]} caps={false} wrap className="num self-start" data-testid={`T-02.outcome${reveal.seat}`}>
            {outcomeText(outcome, t, lang, chips)}
          </Badge>
        </div>
        <div className="flex shrink-0 gap-0.5" data-testid={`T-02.cards${reveal.seat}`}>
          <PlayingCard card={reveal.holeCards[0]} size="mini" />
          <PlayingCard card={reveal.holeCards[1]} size="mini" />
        </div>
      </div>
      {last !== undefined ? (
        <p data-motion="move" style={headlineStyle(index, count)} className="motion-reveal-rise line-clamp-2 text-small break-words text-muted-foreground" data-testid={`T-02.headline${reveal.seat}`}>
          {last.thought}
        </p>
      ) : null}
      {reveal.decisions.length > 0 ? (
        <>
          <Button variant="ghost" size="sm" className="-ml-3 self-start" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)} data-testid={`T-02.expand${reveal.seat}`}>
            {t(open ? 'reveal.collapse' : 'reveal.expand')}
          </Button>
          <ol id={listId} hidden={!open} className="flex flex-col gap-3">
            {open ? reveal.decisions.map((d) => <ThoughtLine key={d.actionIndex} decision={d} />) : null}
          </ol>
        </>
      ) : null}
      <details className="text-small text-muted-foreground">
        <summary className="flex min-h-11 cursor-pointer items-center">{t('reveal.couldSee')}</summary>
        <p>{t('reveal.couldSee.body')}</p>
      </details>
    </article>
  );
}
