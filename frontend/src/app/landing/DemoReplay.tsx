// L-01 DemoReplay (SS31, US46, motion-spec §4 M-DEMO, story 5-3 AC-5·AC-6): the landing's demo hand, played by the
// replay pieces of the review screens — loadDemo(lang) (same-origin /demo/<lang>.txt, en when the language has no
// file) -> replayFrames -> ReplayStage, then the bots' RevealPanel at the end. No storage, key, session or network
// module is reachable from here; the only request is the demo file (DemoReplay.test.tsx spies on fetch and storage).
//
// It mounts over the static poster, inside the same 16:10 box (layer `.lp-demo-live`; the stage is laid out on a fixed
// canvas scaled to that box — landing.css `.lp-demo-canvas`, useFitCanvas), so the page does not move when the demo
// starts or ends. Until the hand has loaded — and for good when it cannot load — the poster and the caption are all
// there is: no error text (L-01 "error" state, first impression). While the live stage is drawn the poster gets
// aria-hidden="true": it is covered, and its alt (the opening scene, land.demo.alt) would keep describing a picture
// nobody sees; the stage's own seat and board names say what is on the table now (w5-r4-design-pre §10.6).
//
// States (`Phase`):
//   loading                     poster only, no control
//   failed                      poster only, no control (missing or broken demo file)
//   ready, not started          reduced motion (prefers-reduced-motion: reduce): poster + "Play demo" (US46 AC7)
//   ready, playing / paused     the live stage; the Pause / Play control is always visible (WCAG 2.2.2)
//   ended                       last frame + RevealPanel (M-REVEAL), then 3 s later the CTA overlay (220 ms fade):
//                               Play with friends · Practice · (arena flag) Watch bots play · Watch again. No loop.
// Tempo = M-DEMO: the review's stepDelay (900 ms, +1,200 ms with a bot thought, +600 ms on a deal frame). The pointer
// over the stage, or keyboard focus inside it, holds the clock and lets go when it leaves; the control shows what the
// viewer chose (Pause while playing, held or not), the WAI carousel pattern. No sound.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { replayFrames, type HandRecordV1, type ReplayFrame } from '@checky/engine/record';
import { flags } from '@/config';
import { loadDemo } from '@/share';
import { I18nProvider, useT } from '../i18n/useT';
import { outcomesFromRecord } from '../reveal/format';
import { RevealPanel } from '../reveal/RevealPanel';
import { stepDelay } from '../review/record';
import { ReplayStage } from '../review/ReplayStage';
import { prefersReducedMotion } from '../review/useReplay';
import { TooltipProvider } from '../ui/Tooltip';

export type DemoLang = 'en' | 'ja';

/** motion-spec §4: the CTA overlay appears this long after the last frame. */
export const CTA_DELAY_MS = 3000;

type Phase = { s: 'loading' } | { s: 'failed' } | { s: 'ready'; record: HandRecordV1; frames: readonly ReplayFrame[] };

async function load(lang: DemoLang): Promise<Phase> {
  try {
    const record = await loadDemo(lang);
    const frames = replayFrames(record);
    return frames.length > 0 ? { s: 'ready', record, frames } : { s: 'failed' };
  } catch {
    return { s: 'failed' }; // no file, a broken file or a record the replay refuses: the poster stays
  }
}

/** The demo clock: frame index, the viewer's play / pause choice, the hover / focus hold, and the end. */
function useDemoClock(frames: readonly ReplayFrame[], autoplay: boolean) {
  const n = frames.length;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(autoplay && n > 1);
  const [started, setStarted] = useState(autoplay);
  const [held, setHeld] = useState(false);
  const ended = started && i >= n - 1;
  useEffect(() => {
    if (!playing || held || i >= n - 1) return undefined;
    const id = setTimeout(() => setI((k) => Math.min(n - 1, k + 1)), stepDelay(frames[i + 1]!, 1));
    return () => clearTimeout(id);
  }, [playing, held, i, n, frames]);
  useEffect(() => {
    if (ended) setPlaying(false); // the last frame stops the clock; Watch again starts over
  }, [ended]);
  return {
    i,
    playing,
    started,
    ended,
    setHeld,
    toggle: () => {
      setStarted(true);
      if (playing) return setPlaying(false);
      if (i >= n - 1) setI(0);
      setPlaying(n > 1);
    },
    restart: () => {
      setStarted(true);
      setI(0);
      setPlaying(n > 1);
    },
  };
}

/**
 * Scales the fixed-size canvas (landing.css .lp-demo-canvas) to fit its box, centred: measured before the first paint
 * and again whenever the box resizes. Without ResizeObserver (old browsers) it is measured once.
 */
function useFitCanvas(box: RefObject<HTMLDivElement | null>, canvas: RefObject<HTMLDivElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = canvas.current;
    if (!active || outer === null || inner === null) return undefined;
    const fit = () => inner.style.setProperty('--lp-demo-scale', String(Math.min(outer.clientWidth / inner.offsetWidth, outer.clientHeight / inner.offsetHeight) || 1));
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [box, canvas, active]);
}

function EndOverlay({ onReplay }: { onReplay: () => void }) {
  const t = useT();
  return (
    <div className="lp-demo-cta motion-fade-in-base" data-testid="L-01.demoEnd">
      <a className="lp-cta" href="/app" data-testid="L-01.demoFriends">
        {t('land.cta.friends')}
      </a>
      <a className="lp-cta lp-cta-secondary" href="/practice" data-testid="L-01.demoPractice">
        {t('land.cta.practice')}
      </a>
      {flags.FEATURE_ARENA ? (
        <a className="lp-cta lp-cta-secondary" href="/arena" data-testid="L-01.demoArena">
          {t('home.arena.title')}
        </a>
      ) : null}
      <button type="button" className="lp-cta lp-cta-ghost" onClick={onReplay} data-testid="L-01.demoReplay">
        {t('land.demo.replay')}
      </button>
    </div>
  );
}

interface Slots {
  /** Where the Pause / Play control goes (the caption bar's [data-demo-control]). */
  control: HTMLElement;
  /** The static poster under the live layer, hidden from screen readers while the stage covers it; null = none. */
  poster: HTMLElement | null;
}

function Live({ record, frames, control, poster }: { record: HandRecordV1; frames: readonly ReplayFrame[] } & Slots) {
  const t = useT();
  const autoplay = useMemo(() => !prefersReducedMotion(), []);
  const clock = useDemoClock(frames, autoplay);
  const [cta, setCta] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  useFitCanvas(stageRef, canvasRef, clock.started);
  useEffect(() => {
    if (!clock.started || poster === null) return undefined;
    poster.setAttribute('aria-hidden', 'true');
    return () => poster.removeAttribute('aria-hidden');
  }, [clock.started, poster]);
  useEffect(() => {
    setCta(false);
    if (!clock.ended) return undefined;
    const id = setTimeout(() => setCta(true), CTA_DELAY_MS);
    return () => clearTimeout(id);
  }, [clock.ended]);
  const label = clock.playing ? 'land.demo.pause' : clock.ended ? 'land.demo.replay' : 'land.demo.play';
  const button = (
    <button type="button" className="lp-demo-toggle" onClick={clock.ended ? clock.restart : clock.toggle} data-testid="L-01.demoToggle">
      {t(label)}
    </button>
  );
  const reveals = clock.ended && record.botReveals.length > 0 ? <RevealPanel reveals={record.botReveals} outcomes={outcomesFromRecord(record)} handLabel={null} /> : null;
  const live: ReactNode = clock.started ? (
    <div
      ref={stageRef}
      className="lp-demo-live"
      data-testid="L-01.demoLive"
      data-frame={clock.i}
      onPointerEnter={() => clock.setHeld(true)}
      onPointerLeave={() => clock.setHeld(false)}
      onFocus={() => clock.setHeld(true)}
      onBlur={(e) => {
        if (!stageRef.current?.contains(e.relatedTarget as Node | null)) clock.setHeld(false);
      }}
    >
      <div ref={canvasRef} className="lp-demo-canvas">
        <ReplayStage record={record} frame={frames[clock.i]!} />
      </div>
      {reveals !== null ? <div className="lp-demo-reveal">{reveals}</div> : null}
      {cta ? <EndOverlay onReplay={clock.restart} /> : null}
    </div>
  ) : null;
  return (
    <>
      {live}
      {createPortal(button, control)}
    </>
  );
}

export function DemoReplay({ lang, control, poster }: { lang: DemoLang } & Slots) {
  const [phase, setPhase] = useState<Phase>({ s: 'loading' });
  useEffect(() => {
    let live = true;
    void load(lang).then((p) => live && setPhase(p));
    return () => {
      live = false;
    };
  }, [lang]);
  return phase.s === 'ready' ? <Live record={phase.record} frames={phase.frames} control={control} poster={poster} /> : null;
}

/** Wraps the demo in the providers its pieces read (i18n in the page language, tooltips) — no app services. */
export function DemoRoot({ lang, control, poster = null }: { lang: DemoLang; control: HTMLElement; poster?: HTMLElement | null }) {
  return (
    <I18nProvider lang={lang}>
      <TooltipProvider>
        <DemoReplay lang={lang} control={control} poster={poster} />
      </TooltipProvider>
    </I18nProvider>
  );
}

/** Mounts the demo into a new layer over the poster (entry.ts); the poster is pages.ts' `img.lp-poster`, if drawn. */
export function mountDemo(stage: HTMLElement, control: HTMLElement, lang: DemoLang): void {
  const poster = stage.querySelector<HTMLElement>('.lp-poster');
  const layer = document.createElement('div');
  layer.className = 'lp-demo-layer';
  stage.append(layer);
  createRoot(layer).render(<DemoRoot lang={lang} control={control} poster={poster} />);
}
