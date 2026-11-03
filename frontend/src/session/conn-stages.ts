// Guest connection steps (SS13, ADR-0008, api.net.v1 join_error_rule — DV19 v1.2):
//
//   T0 createGuestClient          finding_room, join 'cp1-<CODE>'
//   a relay socket open           connecting_host; every new peer gets one G.PROBE
//   no relay socket by T0+10 s    failed E-NET-RELAY-UNREACHABLE
//   no valid proof by T0+20 s     failed E-NET-HOST-NOT-FOUND
//   proof valid                   taking_seat: that peer is THE host, G.HELLO
//   no answer 2.5 s after HELLO   G.HELLO once more (same rpk — idempotent on the host)
//   no answer 5 s after HELLO     failed E-NET-SEAT-TIMEOUT
//   H.WELCOME                     ready · H.REJECT{code} -> failed + code
//
// onJoinError arrives per peer, also for guest-to-guest links of the full mesh that the app never uses, so it is
// judged here instead of failing at once (PH-01):
//   before the host is pinned  -> collect failures; E-NET-ICE-FAILED once every peer seen so far has failed
//   after it is pinned         -> only the host's own failure counts (while still joining); others are logged
// The host side never shows onJoinError on screen (host.ts logs it).

export interface JoinErrorRule {
  /** A peer showed up (joined, or failed — a failed attempt is still a candidate host). */
  seen(peerId: string): void;
  /** True when this failure means E-NET-ICE-FAILED now. */
  failed(peerId: string, pinnedHost: string | null): boolean;
}

export function createJoinErrorRule(): JoinErrorRule {
  const seen = new Set<string>();
  const failed = new Set<string>();
  return {
    seen: (peerId) => void seen.add(peerId),
    failed(peerId, pinnedHost) {
      if (pinnedHost !== null) return peerId === pinnedHost;
      seen.add(peerId);
      failed.add(peerId);
      return [...seen].every((p) => failed.has(p));
    },
  };
}
