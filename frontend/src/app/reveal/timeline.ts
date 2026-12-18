// M-REVEAL (motion-spec section 3) as CSS delays built from motion tokens only, so the reduced-motion values in
// tokens.css (every duration 140 ms, --stagger 0) apply without a JS branch, and no timer runs: every piece is in the
// DOM in the render that brought the result (SC9) and simply waits for its delay (animation-fill-mode both).
//   flip i     starts at --dur-base + i x gap, lasts --dur-reveal      (bot seat cards, seat order of the reveals)
//   panel      starts when the last card has landed, lasts --dur-slow  (RevealPanel)
//   headline i starts with the panel + i x gap, lasts --dur-base       (each RevealBotCard headline, fade + 8 px rise)
// gap = --stagger (90 ms), two thirds of it from 5 bots (60 ms). The start is --dur-base (220 ms: the HandResult fade
// it follows) rather than motion-spec's literal 200 ms, to stay on tokens; the totals still fit the budget, which
// revealTotalMs computes from the same formulas for the test (3 bots 1,280 <= 1,400 · 4 bots 1,460 <= 1,540 · 5 bots
// 1,400 · 6 bots 1,520 <= 1,600; reduced motion 420).
import type { CSSProperties } from 'react';

const gap = (bots: number) => (bots >= 5 ? 'calc(var(--stagger) * 2 / 3)' : 'var(--stagger)');
const landed = (bots: number) => `calc(var(--dur-base) + ${Math.max(0, bots - 1)} * ${gap(bots)} + var(--dur-reveal))`;

/** Seat card flip of the i-th revealed bot. */
export function flipStyle(i: number, bots: number): CSSProperties {
  return { animationDelay: `calc(var(--dur-base) + ${i} * ${gap(bots)})` };
}

/** RevealPanel entrance. */
export function panelStyle(bots: number): CSSProperties {
  return { animationDelay: landed(bots) };
}

/** Headline of the i-th RevealBotCard. */
export function headlineStyle(i: number, bots: number): CSSProperties {
  return { animationDelay: `calc(${landed(bots)} + ${i} * ${gap(bots)})` };
}

export interface MotionTokens {
  base: number;
  reveal: number;
  slow: number;
  stagger: number;
}

/** When the last piece of the reveal has finished, in ms — the same formulas as the styles above. */
export function revealTotalMs(bots: number, m: MotionTokens): number {
  const g = bots >= 5 ? (m.stagger * 2) / 3 : m.stagger;
  const land = m.base + Math.max(0, bots - 1) * g + m.reveal;
  return Math.max(land + m.slow, land + Math.max(0, bots - 1) * g + m.base);
}
