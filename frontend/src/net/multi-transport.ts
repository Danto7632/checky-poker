// Several signaling strategies as one transport (ADR-0005: Nostr + MQTT at once, W2-R1). The same peer reached over
// two strategies is ONE peer: one onPeerJoin, and this side SENDS to it over the strategy that announced it first; a
// duplicate join on the other strategy is not reported, and if the sending strategy loses the peer while the other
// still has it, sending moves over without a leave event [interpretation — story AC-16: "uses the first" = sends].
// Frames are RECEIVED from a known peer on any strategy: each side picks its own first strategy, and the two sides can
// see the joins in different orders, so a receive filter by this side's pick would drop everything the other side
// sends (review R1-2 N1). The sender uses one strategy per peer, so each frame arrives once; one still in flight on
// the old strategy during a hand-over may arrive late, and the guest's order check on s drops it (G.ACT is
// idempotent on the host). Peer ids are shared across strategies because Trystero's selfId is one core constant
// (W2-R1: one @trystero-p2p/core in the bundle), so no alias table.
import type { JoinErrorCode } from './errors';
import type { RoomConnection, SignalingTransport } from './transport';

export function createMultiTransport(strategies: readonly SignalingTransport[]): SignalingTransport {
  return {
    join(roomId) {
      const conns = strategies.map((s) => s.join(roomId));
      const present = conns.map(() => new Set<string>()); // peers each strategy currently has
      const route = new Map<string, number>(); // peer -> index of the strategy this side sends to it on
      const joins: ((peerId: string) => void)[] = [];
      const leaves: ((peerId: string) => void)[] = [];
      const messages: ((peerId: string, bytes: Uint8Array) => void)[] = [];
      const joinErrors: ((code: JoinErrorCode, peerId: string) => void)[] = [];

      conns.forEach((c, i) => {
        c.onPeerJoin((peer) => {
          present[i]!.add(peer);
          if (route.has(peer)) return; // already reached over another strategy
          route.set(peer, i);
          for (const cb of [...joins]) cb(peer);
        });
        c.onPeerLeave((peer) => {
          present[i]!.delete(peer);
          if (route.get(peer) !== i) return;
          const other = present.findIndex((s) => s.has(peer));
          if (other >= 0) {
            route.set(peer, other); // hand over, the peer never "left"
            return;
          }
          route.delete(peer);
          for (const cb of [...leaves]) cb(peer);
        });
        c.onMessage((peer, bytes) => {
          // Any strategy, but only a peer some strategy has announced (Trystero delivers only after its own join).
          if (route.has(peer)) for (const cb of [...messages]) cb(peer, bytes);
        });
        c.onJoinError((code, peer) => {
          // A failed attempt on one strategy means nothing while another strategy carries that peer.
          if (!route.has(peer)) for (const cb of [...joinErrors]) cb(code, peer);
        });
      });

      const conn: RoomConnection = {
        selfId: conns[0]!.selfId,
        onPeerJoin: (cb) => void joins.push(cb),
        onPeerLeave: (cb) => void leaves.push(cb),
        onMessage: (cb) => void messages.push(cb),
        onJoinError: (cb) => void joinErrors.push(cb),
        send(bytes, to) {
          const byStrategy = new Map<number, string[]>();
          for (const peer of Array.isArray(to) ? to : [to]) {
            const i = route.get(peer);
            if (i !== undefined) byStrategy.set(i, [...(byStrategy.get(i) ?? []), peer]);
          }
          for (const [i, peers] of byStrategy) conns[i]!.send(bytes, peers);
        },
        relayStatus() {
          let open = 0;
          let total = 0;
          for (const c of conns) {
            const r = c.relayStatus();
            open += r.open;
            total += r.total;
          }
          return { open, total };
        },
        leave: () => Promise.all(conns.map((c) => c.leave())).then(() => undefined),
      };
      return conn;
    },
  };
}
