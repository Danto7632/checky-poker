// RevealPanel (components.md 5.1, ui-spec T-02, ★MM1): the bots' cards and thoughts after a hand. Props are separate
// from the live view so 4-3 (history, shared replay) and 5-3 (landing demo) render the same panel from a record:
//   reveals   BotReveal[] as given (people's cards are not in the input at all, D16)
//   outcomes  the result chip per seat (format.outcomesFromResult / 4-3 outcomesFromRecord)
//   handLabel "Hand #12", or null when a record has no number (the line is omitted — M43-04)
//   onShare   "Share this hand" is drawn only with it (SH-01 is 4-3's: no dead button in R2)
//   footer    whatever the host screen adds under the cards
// It is in the DOM in the same render as the result that carries the reveals — no skeleton, no request, no timer
// (SC9); its entrance and the cards' headlines wait for their M-REVEAL slot in CSS (timeline.ts). No countdown and no
// Pause here: those live once, in the bottom slot pill or the < 1024 sheet's top block (W5 R0-2, R0-L25).
import { useId, type ReactNode } from 'react';
import type { BotReveal, SeatIndex } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import type { RevealOutcome } from './format';
import { RevealBotCard } from './RevealBotCard';
import { panelStyle } from './timeline';

export interface RevealPanelProps {
  reveals: readonly BotReveal[];
  outcomes: Readonly<Record<SeatIndex, RevealOutcome>>;
  handLabel: string | null;
  onShare?: () => void;
  footer?: ReactNode;
}

const LOST: RevealOutcome = { kind: 'lost' };

export function RevealPanel({ reveals, outcomes, handLabel, onShare, footer = null }: RevealPanelProps) {
  const t = useT();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} style={panelStyle(reveals.length)} className="motion-reveal-panel flex flex-col gap-3" data-testid="T-02.revealPanel">
      <header className="flex items-baseline justify-between gap-2">
        <h2 id={titleId} className="text-title-sm font-semibold">
          {t('reveal.title')}
        </h2>
        {handLabel !== null ? <p className="num text-small text-muted-foreground">{handLabel}</p> : null}
      </header>
      <ul className="flex flex-col gap-3">
        {reveals.map((r, i) => (
          <li key={r.seat}>
            <RevealBotCard reveal={r} outcome={outcomes[r.seat] ?? LOST} index={i} count={reveals.length} />
          </li>
        ))}
      </ul>
      {onShare !== undefined ? (
        <Button onClick={onShare} data-testid="T-02.share">
          {t('reveal.share')}
        </Button>
      ) : null}
      {footer}
    </section>
  );
}
