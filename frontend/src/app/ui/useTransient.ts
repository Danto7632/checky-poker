// A live region's text that empties itself after it has been read (3-3 AC-22 ③, accessibility.md 4.1.3). An
// assertive region that keeps "…within 30 seconds" would be found again by a screen reader's virtual cursor long after
// the number changed; the banner and the countdown already show the current second, so the region only needs to hold
// a sentence long enough to be announced. Each new sentence is kept for `ms`, then the region is empty again.
// ponytail: 1,000 ms is chosen, not measured with a screen reader (announcements are queued when the text is inserted,
// so emptying later does not cut them); tune it in the W6 screen-reader pass if a reader drops the sentence.
import { useEffect, useState } from 'react';

export const TRANSIENT_MS = 1000;

export function useTransient(text: string | null, ms: number = TRANSIENT_MS): string | null {
  const [shown, setShown] = useState<string | null>(text);
  useEffect(() => {
    setShown(text);
    if (text === null) return undefined;
    const id = setTimeout(() => setShown(null), ms);
    return () => clearTimeout(id);
  }, [text, ms]);
  return shown;
}
