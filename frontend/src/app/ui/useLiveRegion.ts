// A live region that re-reads a line it already showed (R0-L26 — moved here from table/TableAnnouncer.tsx so the
// profile form's "hidden characters were removed" line uses the same rule, w5-r4-design-pre §3.1).
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * How long a region stays empty before lines it already showed go back in. Clearing and refilling in the same frame
 * is not enough for every browser + screen reader pair (Angular CDK's LiveAnnouncer clears and waits 100 ms for the
 * same reason: NVDA and JAWS on Chrome skip an identical message otherwise).
 * ponytail: fixed 100 ms from that precedent, not measured here with a screen reader; raise it if NVDA, JAWS or
 * VoiceOver testing (W6 a11y pass) finds a refill that is still skipped.
 */
export const REFILL_MS = 100;
const NONE: readonly string[] = [];

/**
 * One live region's lines. announce(lines) shows them at once when none of them is on screen; when any is, the region
 * is emptied now and filled REFILL_MS later, so the repeat is a real removal + insertion. A newer announce() replaces
 * a refill still waiting (newest wins, like the action throttle). announce([]) empties the region.
 */
export function useLiveRegion(): [readonly string[], (lines: readonly string[]) => void] {
  const [lines, setLines] = useState(NONE);
  // What the DOM holds: updated after commit, so two announce() calls in one effect pass compare with the screen.
  const shown = useRef(NONE);
  const refill = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    shown.current = lines;
  }, [lines]);
  const announce = useCallback((next: readonly string[]) => {
    if (refill.current !== null) clearTimeout(refill.current);
    refill.current = null;
    if (next.some((line) => shown.current.includes(line))) {
      setLines(NONE);
      refill.current = setTimeout(() => {
        refill.current = null;
        setLines(next);
      }, REFILL_MS);
    } else {
      setLines(next.length === 0 ? NONE : next);
    }
  }, []);
  useEffect(
    () => () => {
      if (refill.current !== null) clearTimeout(refill.current);
    },
    [],
  );
  return [lines, announce];
}
