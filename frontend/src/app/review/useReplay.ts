// Replay position and autoplay for ReplayControls (V-02, SH-02; motion-spec §4 M-DEMO, w5-r3-design-pre §7.5).
//   - `i` is the frame shown; prev / next / street jumps clamp to the frames.
//   - Autoplay waits stepDelay(next frame) between steps (900 / +1,200 thought / +600 deal, halved at 2×) and stops on
//     the last frame — no loop. Pressing Play on the last frame starts again from frame 0.
//   - Reduced motion (prefers-reduced-motion: reduce): autoplay never starts by itself (SH-02 opens paused); Play still
//     works when pressed — the user asked for it, and the frames swap without animation anyway (tokens shorten motion).
//   - Any manual move pauses autoplay, so a step the user takes is not overwritten a moment later.
import { useCallback, useEffect, useState } from 'react';
import type { ReplayFrame } from '@checky/engine/record';
import { nextStreetFrame, prevStreetFrame, stepDelay } from './record';

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface Replay {
  i: number;
  n: number;
  playing: boolean;
  speed: 1 | 2;
  /** Jump to a frame (pauses autoplay). */
  go(i: number): void;
  prev(): void;
  next(): void;
  prevStreet(): void;
  nextStreet(): void;
  togglePlay(): void;
  setSpeed(s: 1 | 2): void;
}

export function useReplay(frames: readonly ReplayFrame[], initial: number, autoplay: boolean): Replay {
  const n = frames.length;
  const clamp = useCallback((k: number) => Math.max(0, Math.min(n - 1, k)), [n]);
  const [i, setI] = useState(() => clamp(initial));
  const [playing, setPlaying] = useState(() => autoplay && !prefersReducedMotion() && n > 1);
  const [speed, setSpeed] = useState<1 | 2>(1);

  useEffect(() => {
    if (!playing) return undefined;
    if (i >= n - 1) {
      setPlaying(false);
      return undefined;
    }
    const id = setTimeout(() => setI((k) => Math.min(n - 1, k + 1)), stepDelay(frames[i + 1]!, speed));
    return () => clearTimeout(id);
  }, [playing, i, n, frames, speed]);

  const go = useCallback(
    (k: number) => {
      setPlaying(false);
      setI(clamp(k));
    },
    [clamp],
  );
  return {
    i,
    n,
    playing,
    speed,
    go,
    prev: () => go(i - 1),
    next: () => go(i + 1),
    prevStreet: () => go(prevStreetFrame(frames, i)),
    nextStreet: () => go(nextStreetFrame(frames, i)),
    togglePlay: () => {
      if (playing) return setPlaying(false);
      if (i >= n - 1) setI(0);
      setPlaying(n > 1);
    },
    setSpeed,
  };
}
