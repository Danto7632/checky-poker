// SpectatorBar (components.md 8, ui-spec A-02 "spectator controls"; SS30 action 3, US47 AC5, Q-002, D30): the arena's bottom
// slot. Left, a status line ("Hand #12" + the state); right, Pause/Resume (secondary lg — primary only for Resume
// after my own pause) and Stop watching (ghost). Below 768 the two buttons split the width (xl).
//   running                     Pause
//   pausing  (paused ∧ phase ≠ PAUSED)  Pause aria-disabled + "Pausing…" (read once)  — no cancel: the wait is the one
//                               bot request already out (<= 10 s, DV9) and the contract has no cancel (F-JN-02)
//   paused by me (PAUSED)       Resume (primary) + "Paused" in the status line (read once). The arena has no pill on
//                               the felt.
//   paused while away           Resume (secondary) — PausedAwayCard on the felt holds the primary one
// pauseState() is table/format's (1-3). The app never pauses or resumes by itself; P toggles (ArenaTable).
// It is the arena's bottom slot, so table toasts float above it and are click-through (BottomSlot useToastsAbove).
import { useRef } from 'react';
import type { PlayerView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { useToastsAbove } from '../table/BottomSlot';
import { pauseState } from '../table/format';
import { Button } from '../ui/Button';

export interface SpectatorBarProps {
  view: PlayerView;
  /** PAUSED because the tab was hidden while play ran (PausedAwayCard is up). */
  away: boolean;
  onPause: () => void;
  onResume: () => void;
  onLeave: () => void;
  /** Play comfort 3: between hands, deal at once. */
  onDealNow?: (() => void) | undefined;
}

export function SpectatorBar({ view, away, onPause, onResume, onLeave, onDealNow }: SpectatorBarProps) {
  const { t, lang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useToastsAbove(ref);
  const state = pauseState(view.room.paused, view.room.phase);
  const status = state === 'pending' ? t('arena.pausing') : state === 'paused' && !away ? t('table.paused.self') : null;
  return (
    <div ref={ref} className="flex min-h-29 flex-col justify-center gap-2 border-t border-border bg-surface px-3 pt-3 pb-[max(var(--s-3),env(safe-area-inset-bottom))] md:min-h-28 md:flex-row md:items-center md:justify-between md:px-6" data-testid="A-02.spectatorBar" data-state={away && state === 'paused' ? 'away' : state}>
      <p className="num flex items-center gap-2 text-small text-muted-foreground">
        {view.hand !== null ? <span>{t('reveal.hand', { no: new Intl.NumberFormat(lang).format(view.hand.no) })}</span> : null}
        <span role="status" data-testid="A-02.status">
          {status}
        </span>
      </p>
      <div className="grid grid-cols-2 gap-2 md:flex">
        {onDealNow !== undefined && state === 'running' && view.room.phase === 'BETWEEN_HANDS' ? (
          <Button variant="primary" size="lg" className="col-span-2 max-md:min-h-15" onClick={onDealNow} data-testid="T-01.dealNow">
            {t('comfort.dealNow')}
          </Button>
        ) : null}
        {state === 'paused' ? (
          <Button variant={away ? 'secondary' : 'primary'} size="lg" className="max-md:min-h-15" onClick={onResume} data-testid="A-02.resume">
            {t('table.resume')}
          </Button>
        ) : (
          <Button variant="secondary" size="lg" className="max-md:min-h-15" disabled={state === 'pending'} onClick={onPause} data-testid="A-02.pause">
            {t('table.pause')}
          </Button>
        )}
        <Button variant="ghost" size="lg" className="max-md:min-h-15" onClick={onLeave} data-testid="A-02.leave">
          {t('arena.leave')}
        </Button>
      </div>
    </div>
  );
}
