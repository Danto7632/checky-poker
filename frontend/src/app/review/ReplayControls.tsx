// ReplayControls (components.md 8): previous street · previous · play/pause · next · next street, the position slider
// ("Action i of n") and the 1× / 2× speed, plus an optional trailing control (SH-02 "Get an AI verdict").
// Keyboard (accessibility.md §3): ← / → step, Shift + ← / → jump a street, Space plays or pauses — on the page, not
// only on these buttons, so a keyboard user can review without hunting for focus. They are ignored while typing in a
// field (the slider handles its own arrows), while a sheet or dialog is open (1-3 review M2: ShareSheet,
// DeleteAllDialog, the K-01 sheet), and Space on a focused button or link is left to that control's own activation.
// Dragging the slider has button alternatives (WCAG 2.5.7). Positions are frame indexes: frame 0 is the table before
// the blinds, so "Action 0 of n" is the start.
import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useI18n } from '../i18n/useT';
import { formatInt } from '../table/format';
import { isTypingTarget, modalOpen } from '../table/useShortcuts';
import { IconButton } from '../ui/IconButton';
import type { Replay } from './useReplay';

const ACTIVATES = 'button, a, summary, [role="button"], [role="radio"], [role="switch"]';

export function ReplayControls({ replay, screen, extra = null }: { replay: Replay; screen: 'V-02' | 'SH-02'; extra?: ReactNode }) {
  const { t, lang } = useI18n();
  const latest = useRef(replay);
  latest.current = replay;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || modalOpen()) return;
      const r = latest.current;
      if (e.key === 'ArrowLeft') (e.shiftKey ? r.prevStreet : r.prev)();
      else if (e.key === 'ArrowRight') (e.shiftKey ? r.nextStreet : r.next)();
      else if (e.key === ' ' && !(e.target instanceof Element && e.target.closest(ACTIVATES))) r.togglePlay();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const last = replay.n - 1;
  const progress = t('replay.progress', { i: formatInt(replay.i, lang), n: formatInt(last, lang) });
  return (
    <div className="flex w-full flex-col gap-2" data-testid={`${screen}.controls`}>
      <div className="flex flex-wrap items-center gap-1">
        <IconButton label={t('replay.prevStreet')} icon={<SkipBack />} onClick={replay.prevStreet} disabled={replay.i === 0} data-testid={`${screen}.prevStreet`} />
        <IconButton label={t('replay.prev')} icon={<ChevronLeft />} onClick={replay.prev} disabled={replay.i === 0} data-testid={`${screen}.prev`} />
        <IconButton label={t(replay.playing ? 'replay.pause' : 'replay.play')} icon={replay.playing ? <Pause /> : <Play />} onClick={replay.togglePlay} variant="secondary" data-testid={`${screen}.play`} />
        <IconButton label={t('replay.next')} icon={<ChevronRight />} onClick={replay.next} disabled={replay.i >= last} data-testid={`${screen}.next`} />
        <IconButton label={t('replay.nextStreet')} icon={<SkipForward />} onClick={replay.nextStreet} disabled={replay.i >= last} data-testid={`${screen}.nextStreet`} />
        <button
          type="button"
          aria-pressed={replay.speed === 2}
          onClick={() => replay.setSpeed(replay.speed === 2 ? 1 : 2)}
          // Pressed = the Segmented selection mark (ink-700 + a 2 px --text bottom border, w5-r3-design-pre §12.1 ③):
          // ink-700 alone is about 1.6:1 against the page, under the 3:1 a state cue needs (WCAG 1.4.11).
          className="num inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border-strong px-2 text-small font-semibold text-muted-foreground aria-pressed:border-b-2 aria-pressed:border-b-foreground aria-pressed:bg-ink-700 aria-pressed:text-foreground"
          data-testid={`${screen}.speed`}
        >
          {`${formatInt(2, lang)}×`}
        </button>
        {extra !== null ? <div className="ml-auto">{extra}</div> : null}
      </div>
      <label className="flex items-center gap-3 text-small text-muted-foreground">
        <span className="num shrink-0" aria-hidden="true">
          {progress}
        </span>
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={replay.i}
          aria-label={progress}
          aria-valuetext={progress}
          onChange={(e) => replay.go(Number(e.currentTarget.value))}
          className="min-h-11 w-full accent-foreground"
          data-testid={`${screen}.progress`}
        />
      </label>
    </div>
  );
}
