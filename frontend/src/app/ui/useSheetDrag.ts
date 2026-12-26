// A bottom sheet (below 768 px) follows the finger that holds its header (motion-spec M-DRAG): one to one downwards,
// with growing resistance upwards, the page behind it lighting up as it goes. Let go, it closes or springs back,
// depending on where the movement was heading, and keeps the finger's speed. A sheet that is still moving can
// be caught. The close button, Esc and a tap outside stay (WCAG 2.5.7: dragging is never the only way). Nothing here
// under reduced motion, whose rule in tokens.css takes the transform away.
import { useRef, type PointerEvent, type RefObject } from 'react';
import { motionTokens, prefersReducedMotion } from './motion';
import { DRAG_SPRING, project, rubberBand, springFrames } from './spring';

/** Theme breakpoint md: from here on the sheet stands at the side or in the middle. */
const BOTTOM_SHEET = '(max-width: 47.99rem)';
/** Speed is measured over the last part of the movement only (ms), so a finger that stopped lets go at 0. */
const SPEED_WINDOW = 80;
/** It closes when the movement was heading past this share of its height: some sheets are as high as the screen. */
const CLOSE_AT = 0.35;
/** A flick closes in no less than this (ms). */
const MIN_EXIT = 140;

interface Grip {
  id: number;
  /** Finger position that means "fully open". */
  zero: number;
  height: number;
  y: number;
  trail: { y: number; t: number }[];
}

const isBottomSheet = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(BOTTOM_SHEET).matches;

/** How far down the sheet is on the screen right now, a running animation included. */
function shownY(el: HTMLElement): number {
  const { transform } = getComputedStyle(el);
  return transform === 'none' || transform === '' ? 0 : new DOMMatrixReadOnly(transform).m42;
}

/** From the last position at least SPEED_WINDOW ago (or the first one) to the last. */
const speedOf = (trail: Grip['trail']): number => {
  const last = trail[trail.length - 1]!;
  const first = trail.findLast((p) => last.t - p.t >= SPEED_WINDOW) ?? trail[0]!;
  return last.t === first.t ? 0 : ((last.y - first.y) / (last.t - first.t)) * 1000;
};

export interface SheetDrag {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
}

export function useSheetDrag(sheet: RefObject<HTMLElement | null>, overlay: RefObject<HTMLElement | null>, onClose: () => void): SheetDrag {
  const grip = useRef<Grip | null>(null);

  const place = (el: HTMLElement, y: number, height: number) => {
    el.style.transform = `translateY(${y}px)`;
    if (overlay.current !== null) overlay.current.style.opacity = String(1 - Math.max(0, y) / height);
  };

  const settle = (el: HTMLElement, y: number, velocity: number, height: number) => {
    const frames = springFrames(y, velocity, DRAG_SPRING);
    const timing = { duration: (frames.length - 1) * (1000 / 60), easing: 'linear' };
    el.style.transform = '';
    el.animate(frames.map((p) => ({ transform: `translateY(${p}px)` })), timing);
    if (overlay.current === null) return;
    overlay.current.style.opacity = '';
    overlay.current.animate(frames.map((p) => ({ opacity: 1 - Math.max(0, p) / height })), timing);
  };

  const release = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const g = grip.current;
    const el = sheet.current;
    if (g === null || g.id !== e.pointerId) return;
    grip.current = null;
    if (el === null) return;
    // The time since the last move counts: a finger that rested before it let go has no speed left.
    g.trail.push({ y: g.y, t: e.timeStamp });
    const velocity = cancelled ? 0 : speedOf(g.trail);
    if (cancelled || g.y + project(velocity) < g.height * CLOSE_AT) {
      settle(el, g.y, velocity, g.height);
      return;
    }
    // The exit animation (theme.css .motion-sheet) starts where the sheet is; a faster finger gets a shorter one.
    const { base } = motionTokens();
    const time = `${Math.min(base, Math.max(MIN_EXIT, ((g.height - g.y) / Math.max(velocity, 1)) * 2000))}ms`;
    el.style.animationDuration = time;
    if (overlay.current !== null) overlay.current.style.animationDuration = time;
    onClose();
    // Whoever owns the sheet may keep it open: then it goes back up.
    requestAnimationFrame(() => {
      if (el.isConnected && el.dataset.state === 'open') settle(el, g.y, 0, g.height);
    });
  };

  return {
    onPointerDown: (e) => {
      const el = sheet.current;
      if (el === null || grip.current !== null || e.button !== 0 || !isBottomSheet() || prefersReducedMotion()) return;
      if (e.target instanceof Element && e.target.closest('button, a') !== null) return;
      const y = shownY(el);
      const { height } = el.getBoundingClientRect();
      // From here the finger decides: stop what is running and hold the sheet where it is shown.
      for (const part of [el, overlay.current]) for (const a of part?.getAnimations() ?? []) a.cancel();
      place(el, y, height);
      e.currentTarget.setPointerCapture(e.pointerId);
      grip.current = { id: e.pointerId, zero: e.clientY - y, height, y, trail: [{ y, t: e.timeStamp }] };
    },
    onPointerMove: (e) => {
      const g = grip.current;
      const el = sheet.current;
      if (g === null || g.id !== e.pointerId || el === null) return;
      const way = e.clientY - g.zero;
      g.y = way < 0 ? rubberBand(way, g.height) : way;
      g.trail.push({ y: g.y, t: e.timeStamp });
      if (g.trail.length > 24) g.trail.shift();
      place(el, g.y, g.height);
    },
    onPointerUp: (e) => release(e, false),
    onPointerCancel: (e) => release(e, true),
  };
}
