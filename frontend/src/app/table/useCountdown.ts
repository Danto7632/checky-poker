// Local countdown for values the contract sends as "remaining ms at send time" (turnMs, countdownMs): count down from
// the moment the value arrived and re-sync whenever a new value (or key) comes in. `frozen` stops it in place —
// a paused room keeps the number it stopped at instead of pretending to count (motion-spec M-PAUSE).
// The count remembers the value and key it was counted from. In the render where a new value or key arrives (before
// the effect re-syncs) the new value is returned, never the last count of the previous turn: a stale "3 s" would
// otherwise reach the 5-second warning of a fresh 60 s turn (TableAnnouncer, R0-L26) and flash in the timers.
import { useEffect, useRef, useState } from 'react';

const TICK_MS = 250;

export function useCountdown(remainingMs: number | null, key: string, frozen = false): number | null {
  const [count, setCount] = useState({ from: remainingMs, key, left: remainingMs });
  useEffect(() => {
    setCount((c) => (c.from === remainingMs && c.key === key && c.left === remainingMs ? c : { from: remainingMs, key, left: remainingMs }));
    if (remainingMs === null || frozen) return undefined;
    const start = Date.now();
    const id = setInterval(() => setCount({ from: remainingMs, key, left: Math.max(0, remainingMs - (Date.now() - start)) }), TICK_MS);
    return () => clearInterval(id);
  }, [remainingMs, key, frozen]);
  return count.from === remainingMs && count.key === key ? count.left : remainingMs;
}

/** Whole seconds for display: 23.2 s left reads "24" until it really drops below 24 (ceil, like a kitchen timer). */
export function secondsOf(ms: number): number {
  return Math.ceil(ms / 1000);
}

/**
 * The spoken checkpoints of a countdown (R-06 and N-HOST-ISOLATED: "{s} seconds left" at 10 s and 5 s): the threshold
 * of `at` (descending, a module constant) that `seconds` last reached, each one once. Thresholds at or above the count
 * it started from are skipped — the entry announcement already said that much (opening at 6 s reads "5", never "10").
 * A throttled tab may jump past one: the smallest crossed threshold is the one returned.
 */
export function useThresholdReached(seconds: number, at: readonly number[]): number | null {
  const said = useRef(new Set<number>(at.filter((w) => w >= seconds)));
  const [reached, setReached] = useState<number | null>(null);
  useEffect(() => {
    const due = [...at].reverse().find((w) => seconds <= w && !said.current.has(w));
    if (due === undefined) return;
    for (const w of at) if (w >= due) said.current.add(w);
    setReached(due);
  }, [seconds, at]);
  return reached;
}
