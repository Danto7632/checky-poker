// R2 kickoff L1 (a): when a friend room ends (Close room now / after the hand, or Leave), the host and every guest
// leave their room connection — which, on the release transport, also closes the RTCPeerConnections and DataChannels
// (net/trystero.ts leaveAndClose, unit-tested there). Measured here over Loopback: every RoomConnection that was opened
// has been left exactly once, so no peer link stays open after the RoomSummary went out (K8: no external network).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import type { RoomConnection, SignalingTransport } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

/** A transport that records each connection it opened and how often it was left. */
function counting(inner: SignalingTransport, opened: { id: string; left: number }[], id: string): SignalingTransport {
  return {
    join(roomId) {
      const conn = inner.join(roomId);
      const entry = { id, left: 0 };
      opened.push(entry);
      const wrapped: RoomConnection = {
        ...conn,
        selfId: conn.selfId,
        leave() {
          entry.left += 1;
          conn.leave();
        },
      };
      return wrapped;
    },
  };
}

async function room() {
  const net = createLoopbackNetwork();
  const opened: { id: string; left: number }[] = [];
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => counting(net.transport(id), opened, id));
  const { client: host } = await rig.host();
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const guests = ['g1', 'g2'].map((id) => rig.guest(host.invite().code, { selfId: id }).client);
  await until(() => guests.every((g) => g.getSnapshot().conn.stage === 'ready'));
  return { host, guests, opened };
}

const stillOpen = (opened: { left: number }[]): number => opened.filter((c) => c.left === 0).length;

describe('L1 (a) room end closes every peer link', () => {
  it.each(['now', 'after_hand'] as const)('host Close room (%s): host and both guests leave their connection once; 0 still open', async (mode) => {
    const { host, guests, opened } = await room();
    await expect(host.start()).resolves.toEqual({ ok: true });
    await settle(100);
    expect(opened.map((c) => c.id).sort()).toEqual(['g1', 'g2', 'host']);
    expect(stillOpen(opened)).toBe(3);
    host.close(mode);
    if (mode === 'after_hand') {
      // The hand plays out (everyone checks or calls), then the room closes.
      await until(() => {
        for (const c of [host, ...guests]) {
          const l = c.getSnapshot().view?.me.legal;
          if (l) void c.act(l.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
        }
        return host.getSnapshot().closed !== null;
      }, 120_000, 100);
    }
    await until(() => [host, ...guests].every((c) => c.getSnapshot().closed !== null));
    await settle(1500); // the host leaves 1,000 ms after relaying H.CLOSED (CLOSE_GRACE_MS)
    expect(opened.map((c) => c.left)).toEqual([1, 1, 1]);
    expect(stillOpen(opened)).toBe(0);
  }, 180_000);

  it('a guest that leaves closes its own link at once (after its G.LEAVE grace); the host link to it goes too', async () => {
    const { host, guests, opened } = await room();
    const left = guests[0]!.leave(); // resolves after its 500 ms G.LEAVE grace (fake time)
    await settle(600);
    await left;
    expect(opened.find((c) => c.id === 'g1')!.left).toBe(1);
    host.dispose();
    await settle(100);
    expect(opened.find((c) => c.id === 'host')!.left).toBe(1);
    guests[1]!.dispose();
    expect(stillOpen(opened)).toBe(0);
  }, 60_000);
});
