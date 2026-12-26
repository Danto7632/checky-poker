// What /join does with a room request while this tab may already hold a guest client (w5-r2-design-pre section 4.2,
// lead kickoff L2 (b)). A request is a new invite fragment (`hashchange` on /join) or a code typed on H-01 while a
// "still seated" banner is up. The rule: "opening another room's link in this tab = leave this table, then join that
// room" — and leaving follows T-01 Leave exactly (a confirmation only while my cards are live), never silently.
//   current                                     new code      action
//   none                                        valid         join (like a first load)
//   none                                        invalid       missing (-> /app + "joinIncomplete", like a first load)
//   live (joining, seated, queued, host_lost)   same room     ignore (no new client)
//   failed (R-04/R-05) / closed (R-07)          valid         join (= Try again / a new join)
//   joining (no view yet, R-03)                 other room    join now (nothing to lose, no question)
//   R-06 up (host_lost)                         other room    leave now (R-06 Leave), then join
//   T-01, my cards live (inLiveHand)            other room    confirm (leave.* dialog: Stay keeps the table)
//   T-01 otherwise                              other room    leave (queued: cancelWait), then join
//   live or ended                               invalid       toast "joinIncomplete", stay
// Pure: JoinScreen performs the action; join-request.test.ts covers the table.
import type { ClientSnapshot } from '@/session';
import { inLiveHand } from '../table/format';

export type JoinAction =
  | { kind: 'join' }
  | { kind: 'missing' }
  | { kind: 'ignore' }
  | { kind: 'invalid' }
  | { kind: 'leave'; via: 'leave' | 'cancelWait' }
  | { kind: 'confirm' };

/** `next` is the normalised code, or null when it does not parse. */
export function decideJoin(current: { code: string; snap: ClientSnapshot } | null, next: string | null): JoinAction {
  if (current === null) return next === null ? { kind: 'missing' } : { kind: 'join' };
  if (next === null) return { kind: 'invalid' };
  const { snap } = current;
  const ended = snap.conn.stage === 'failed' || snap.closed !== null;
  if (ended) return { kind: 'join' };
  if (next === current.code) return { kind: 'ignore' };
  if (snap.view === null) return { kind: 'join' };
  if (snap.conn.stage === 'host_lost') return { kind: 'leave', via: 'leave' };
  // Watching or waiting for a hand: not dealt in, nothing to lose — no question (retire() sends the leave).
  if (snap.view.me.seat === null || snap.view.me.status === 'WAITING_NEXT' || snap.view.me.status === 'WAITING_BB') return { kind: 'leave', via: 'cancelWait' };
  if (inLiveHand(snap.view)) return { kind: 'confirm' };
  return { kind: 'leave', via: 'leave' };
}

/** A guest client that is still in its room: the H-01 "still seated" rule and the P-01 skip (section 1.2, 4.2). */
export function liveGuest(snap: ClientSnapshot): boolean {
  return snap.closed === null && snap.conn.stage !== 'failed';
}
