// LoopbackTransport (api.net.v1 implementations): an in-memory "network" of pages for tests — several clients in one
// test process, no relay, no WebRTC, no external traffic (K8). Not exported from the net index; only *.test.ts files
// import it (`@/net/loopback`, a lint test-only exception like `@/host/testing`).
//
// Semantics mirror what session relies on from Trystero:
//   - join(roomId): every other page in the room and the newcomer hear onPeerJoin of each other (async, so the
//     caller can register its callbacks right after join()).
//   - send(bytes, to): each target receives its own copy as a Uint8Array, asynchronously, in send order (a
//     DataChannel is ordered). A frame already sent is delivered even if the sender leaves right after (in flight);
//     a page that left receives nothing.
//   - Faults: cut (silent link — frames lost, nobody "leaves"; one direction only with cutOneWay), dropNext (lose
//     the next n frames of one link), delayJoins (one page hears onPeerJoin late), disconnect/reconnect (peer leave /
//     rejoin events), joinError (onJoinError for one peer), setRelays.
// Two networks in createMultiTransport stand in for Nostr + MQTT; it is re-exported here because session tests may
// import only the net index and this file (lint, Q-008).
import type { JoinErrorCode } from './errors';
import type { RoomConnection, SignalingTransport } from './transport';

export { createMultiTransport } from './multi-transport';

interface Page {
  readonly selfId: string;
  room: string | null;
  connected: boolean;
  relays: { open: number; total: number };
  readonly joins: ((peerId: string) => void)[];
  readonly leaves: ((peerId: string) => void)[];
  readonly messages: ((peerId: string, bytes: Uint8Array) => void)[];
  readonly joinErrors: ((code: JoinErrorCode, peerId: string) => void)[];
}

export interface LoopbackNetwork {
  /** One page's transport. Ids default to 'peer-1', 'peer-2', ... */
  transport(selfId?: string): SignalingTransport;
  /** Relay sockets reported by that page's relayStatus() (default 8 of 8). */
  setRelays(selfId: string, open: number, total?: number): void;
  /** Frames between a and b (or a and everyone) are lost until heal(); no leave events. */
  cut(a: string, b?: string): void;
  /** Frames from -> to only are lost until heal(from, to); the other direction still works (an uplink-only stall). */
  cutOneWay(from: string, to: string): void;
  /** Ends cut(a, b) or cut(a); heal(a, b) also ends both one-way cuts between a and b. */
  heal(a: string, b?: string): void;
  /** Lose the next n frames sent from -> to. */
  dropNext(from: string, to: string, n?: number): void;
  /**
   * From now on this page hears every onPeerJoin `ms` late (a slower relay or a later DataChannel open on this
   * strategy for this page only); frames are not delayed. With two networks in a MultiTransport this makes the two
   * pages see the strategies' joins in different orders.
   */
  delayJoins(selfId: string, ms: number): void;
  /** The page drops off the room: the others hear onPeerLeave(it), it hears onPeerLeave(each). */
  disconnect(selfId: string): void;
  /** The page is back in its room: onPeerJoin both ways. */
  reconnect(selfId: string): void;
  joinError(at: string, peerId: string, code?: JoinErrorCode): void;
  /** Every frame handed to send(), before faults (tests count frames or decode them in the harness). */
  readonly sent: { from: string; to: string; bytes: Uint8Array }[];
}

export function createLoopbackNetwork(opts: { latencyMs?: number } = {}): LoopbackNetwork {
  const pages = new Map<string, Page>();
  const cuts = new Set<string>();
  const oneWay = new Set<string>(); // 'from>to'
  const drops = new Map<string, number>();
  const joinDelays = new Map<string, number>();
  const sent: LoopbackNetwork['sent'] = [];
  let made = 0;
  const link = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const later = (fn: () => void): void => {
    if (opts.latencyMs) setTimeout(fn, opts.latencyMs);
    else queueMicrotask(fn);
  };
  const members = (room: string, except: string): Page[] =>
    [...pages.values()].filter((p) => p.room === room && p.connected && p.selfId !== except);
  /** onPeerJoin(peer) at page `p`, late when delayJoins is set for it. */
  const hear = (p: Page, peer: string): void => {
    const run = (): void => {
      for (const cb of [...p.joins]) cb(peer);
    };
    const ms = joinDelays.get(p.selfId) ?? 0;
    if (ms > 0) setTimeout(run, ms);
    else run();
  };
  const announce = (a: Page, b: Page): void => {
    later(() => {
      if (a.room === null || b.room !== a.room || !a.connected || !b.connected) return;
      hear(a, b.selfId);
      hear(b, a.selfId);
    });
  };
  const goodbye = (a: Page, b: Page): void => {
    later(() => {
      for (const cb of [...a.leaves]) cb(b.selfId);
      for (const cb of [...b.leaves]) cb(a.selfId);
    });
  };

  function connection(page: Page): RoomConnection {
    return {
      selfId: page.selfId,
      onPeerJoin: (cb) => void page.joins.push(cb),
      onPeerLeave: (cb) => void page.leaves.push(cb),
      onMessage: (cb) => void page.messages.push(cb),
      onJoinError: (cb) => void page.joinErrors.push(cb),
      send(bytes, to) {
        if (page.room === null) return;
        const room = page.room;
        const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        for (const id of Array.isArray(to) ? to : [to]) {
          const copy = src.slice(); // the wire copies; the receiver never shares the sender's buffer
          sent.push({ from: page.selfId, to: id, bytes: copy });
          const key = `${page.selfId}>${id}`;
          const left = drops.get(key) ?? 0;
          if (left > 0) {
            drops.set(key, left - 1);
            continue;
          }
          if (cuts.has(link(page.selfId, id)) || cuts.has(`${page.selfId}|*`) || cuts.has(`${id}|*`) || oneWay.has(`${page.selfId}>${id}`) || !page.connected) continue;
          later(() => {
            const target = pages.get(id);
            if (target === undefined || target.room !== room || !target.connected) return;
            for (const cb of [...target.messages]) cb(page.selfId, copy);
          });
        }
      },
      relayStatus: () => ({ ...page.relays }),
      leave() {
        if (page.room === null) return;
        const room = page.room;
        const others = page.connected ? members(room, page.selfId) : [];
        page.room = null;
        for (const o of others) later(() => o.leaves.forEach((cb) => cb(page.selfId)));
      },
    };
  }

  return {
    sent,
    transport(selfId) {
      made += 1;
      const id = selfId ?? `peer-${made}`;
      return {
        join(roomId) {
          // The same page joining again (one tab, a new client) first leaves its old room, as Trystero would.
          const prev = pages.get(id);
          if (prev !== undefined && prev.room !== null) connection(prev).leave();
          const page: Page = {
            selfId: id,
            room: roomId,
            connected: true,
            relays: pages.get(id)?.relays ?? { open: 8, total: 8 },
            joins: [],
            leaves: [],
            messages: [],
            joinErrors: [],
          };
          pages.set(id, page);
          for (const other of members(roomId, id)) announce(page, other);
          return connection(page);
        },
      };
    },
    setRelays(selfId, open, total = 8) {
      const p = pages.get(selfId);
      if (p) p.relays = { open, total };
      else pages.set(selfId, { selfId, room: null, connected: true, relays: { open, total }, joins: [], leaves: [], messages: [], joinErrors: [] });
    },
    cut: (a, b) => void cuts.add(b === undefined ? `${a}|*` : link(a, b)),
    cutOneWay: (from, to) => void oneWay.add(`${from}>${to}`),
    heal(a, b) {
      cuts.delete(b === undefined ? `${a}|*` : link(a, b));
      if (b !== undefined) {
        oneWay.delete(`${a}>${b}`);
        oneWay.delete(`${b}>${a}`);
      }
    },
    dropNext: (from, to, n = 1) => void drops.set(`${from}>${to}`, (drops.get(`${from}>${to}`) ?? 0) + n),
    delayJoins: (selfId, ms) => void joinDelays.set(selfId, ms),
    disconnect(selfId) {
      const p = pages.get(selfId);
      if (p === undefined || p.room === null || !p.connected) return;
      const others = members(p.room, selfId);
      p.connected = false;
      for (const o of others) goodbye(p, o);
    },
    reconnect(selfId) {
      const p = pages.get(selfId);
      if (p === undefined || p.room === null || p.connected) return;
      p.connected = true;
      for (const o of members(p.room, selfId)) announce(p, o);
    },
    joinError(at, peerId, code = 'E-NET-ICE-FAILED') {
      const p = pages.get(at);
      if (p) later(() => p.joinErrors.forEach((cb) => cb(code, peerId)));
    },
  };
}
