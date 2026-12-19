// /history (routes.v1): V-01 the list, or V-02 the review of one hand when the fragment is `#h=<id>` (a local id, not
// a secret — boot keeps it, strip_on_boot false). Moving between the two is a fragment change, so Back works and a
// reload reopens the same hand. Both screens share this lazy chunk (history/load.ts), fetched after the gate.
import { useLocation } from 'react-router';
import { ReviewScreen } from '../review/ReviewScreen';
import { AppShell } from '../shell/AppShell';
import { HistoryScreen } from './HistoryScreen';

/** The hand id in `#h=<id>`, or null for the list. A malformed escape is used as written (then "not found"). */
export function reviewId(hash: string): string | null {
  const m = /^#h=(.+)$/.exec(hash);
  if (m === null) return null;
  try {
    return decodeURIComponent(m[1]!);
  } catch {
    return m[1]!;
  }
}

export default function HistoryRoute() {
  const { hash } = useLocation();
  const id = reviewId(hash);
  return <AppShell>{id !== null ? <ReviewScreen key={id} id={id} /> : <HistoryScreen />}</AppShell>;
}
