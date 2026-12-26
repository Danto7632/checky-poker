import { describe, expect, it } from 'vitest';
import { DRAG_SPRING, project, rubberBand, springAt, springFrames } from './spring';

describe('spring', () => {
  it.each([DRAG_SPRING, { damping: 1, response: 0.4 }])('starts where the finger let go, at its speed (%o)', (spring) => {
    expect(springAt(120, 900, spring, 0)).toBeCloseTo(120);
    const dt = 1e-5;
    expect((springAt(120, 900, spring, dt) - 120) / dt).toBeCloseTo(900, -1);
  });

  it('critically damped, it never passes the target; the drag spring passes it only a little', () => {
    const passes = (damping: number) => Math.min(...springFrames(300, 0, { damping, response: 0.32 }));
    expect(passes(1)).toBeGreaterThanOrEqual(0);
    expect(passes(DRAG_SPRING.damping)).toBeLessThan(0);
    expect(passes(DRAG_SPRING.damping)).toBeGreaterThan(-300 * 0.02);
  });

  it('ends at rest, on the target, within a second', () => {
    const frames = springFrames(400, 2000, DRAG_SPRING);
    expect(frames[frames.length - 1]).toBe(0);
    expect(Math.abs(frames[frames.length - 2]!)).toBeLessThan(3);
    expect(frames.length).toBeLessThan(60);
  });

  it('project: a flick goes on, a finger at rest does not', () => {
    expect(project(0)).toBe(0);
    expect(project(1000)).toBeCloseTo(499);
    expect(project(-1000)).toBeCloseTo(-499);
  });

  it('rubberBand: follows less and less and never runs away', () => {
    const steps = [20, 40, 80, 160, 5000].map((over) => rubberBand(over, 500));
    expect(steps[0]).toBeLessThan(20);
    for (let i = 1; i < steps.length; i += 1) expect(steps[i]!).toBeGreaterThan(steps[i - 1]!);
    expect(steps[4]!).toBeLessThan(500);
    expect(rubberBand(-40, 500)).toBeCloseTo(-steps[1]!);
  });
});
