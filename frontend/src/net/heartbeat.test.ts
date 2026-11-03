// Story 2-1 unit (net) "heartbeat timing" (ADR-0008): the two liveness primitives guest.ts and host.ts run on —
// one beat per interval until stopped, and a silence watch that fires once `ms` after the last touch and re-arms.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startHeartbeat, watchSilence } from './heartbeat';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('heartbeat timing', () => {
  it('startHeartbeat: a beat at every 1,000 ms (none at 0), none after stop', () => {
    const beat = vi.fn();
    const stop = startHeartbeat(1_000, beat);
    vi.advanceTimersByTime(999);
    expect(beat).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(beat).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    expect(beat).toHaveBeenCalledTimes(3);
    stop();
    vi.advanceTimersByTime(5_000);
    expect(beat).toHaveBeenCalledTimes(3);
  });

  it('watchSilence: fires once exactly `ms` after the last touch; a touch restarts the wait, also after it fired', () => {
    const silent = vi.fn();
    const watch = watchSilence(3_500, silent);
    vi.advanceTimersByTime(3_000);
    watch.touch(); // heard something at 3,000
    vi.advanceTimersByTime(3_499);
    expect(silent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(silent).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(silent).toHaveBeenCalledTimes(1); // once, not periodic
    watch.touch(); // re-armed after firing
    vi.advanceTimersByTime(3_500);
    expect(silent).toHaveBeenCalledTimes(2);
  });

  it('watchSilence: stop() cancels the wait; a later touch() arms it again', () => {
    const silent = vi.fn();
    const watch = watchSilence(5_000, silent);
    vi.advanceTimersByTime(4_000);
    watch.stop();
    vi.advanceTimersByTime(10_000);
    expect(silent).not.toHaveBeenCalled();
    watch.touch();
    vi.advanceTimersByTime(5_000);
    expect(silent).toHaveBeenCalledTimes(1);
  });
});
