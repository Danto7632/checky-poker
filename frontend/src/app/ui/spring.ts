// Springs for motion that takes over from a finger (motion-spec M-DRAG). Apple's two parameters: `damping` 1 settles
// without passing the target, below 1 it passes it a little; `response` is how fast it gets there, in seconds. A spring
// starts from any position with any velocity, so letting go has no seam (method: "Designing Fluid Interfaces", WWDC
// 2018, by way of the apple-design skill of emilkowalski/skills, MIT).
export interface Spring {
  damping: number;
  response: number;
}

/** Follows a drag: quick, with the small overshoot a flick has earned. */
export const DRAG_SPRING: Spring = { damping: 0.86, response: 0.32 };

/** Distance left to the target `t` seconds after letting go `from` px away from it at `velocity` px/s. */
export function springAt(from: number, velocity: number, { damping, response }: Spring, t: number): number {
  const w = (2 * Math.PI) / response;
  if (damping >= 1) return Math.exp(-w * t) * (from + (velocity + w * from) * t);
  const wd = w * Math.sqrt(1 - damping * damping);
  return Math.exp(-damping * w * t) * (from * Math.cos(wd * t) + ((velocity + damping * w * from) / wd) * Math.sin(wd * t));
}

const FRAME = 1 / 60;
const REST = 0.5; // px
const MAX_SECONDS = 1.2;

/** The whole way to the target, one position per 1/60 s, for Element.animate() with a linear easing. Ends at 0. */
export function springFrames(from: number, velocity: number, spring: Spring): number[] {
  const all: number[] = [];
  let last = 0;
  for (let i = 0; i * FRAME <= MAX_SECONDS; i += 1) {
    const x = springAt(from, velocity, spring, i * FRAME);
    all.push(x);
    if (Math.abs(x) > REST) last = i;
  }
  return [...all.slice(0, last + 1), 0];
}

/** Where something let go at `velocity` (px/s) would come to rest: scroll deceleration, distance from here in px. */
export function project(velocity: number, deceleration = 0.998): number {
  return ((velocity / 1000) * deceleration) / (1 - deceleration);
}

/** Past an edge the finger gets less and less way: `over` px of finger become this many px of movement. */
export function rubberBand(over: number, size: number): number {
  return (over * size * 0.55) / (size + 0.55 * Math.abs(over));
}
