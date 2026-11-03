// Story 2-1 AC-1 (MS-R1-1 / SC1 in W5): host + 1 and host + 5 guests on the Loopback network (K8 — no relay),
// each device with its own device key and hand store. Guests join by link (exact code) and by typed code (mixed
// case, hyphen); every guest walks finding_room -> connecting_host -> taking_seat -> ready; the host starts; three
// hands are played to COMPLETE by the players' own actions; every device's view keeps the table's chip total.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, settle, until } from './testing';
import type { ClientSnapshot, TableClient } from './types';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const chips = (s: ClientSnapshot): number => (s.view?.seats ?? []).reduce((n, x) => n + (x.occupant?.stack ?? 0), 0);

/** Everyone whose turn it is checks, else calls (hands go to showdown); returns when the host saw `hands` complete. */
async function playHands(clients: TableClient[], host: TableClient, hands: number): Promise<void> {
  await until(() => {
    for (const c of clients) {
      const legal = c.getSnapshot().view?.me.legal;
      if (legal) void c.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
    }
    return (host.getSnapshot().view?.room.handsPlayed ?? 0) >= hands;
  }, 600_000, 100);
}

describe.each([1, 5])('AC-1 friend table: host + %i guest(s)', (guestCount) => {
  it('stages in order, everyone seated, 3 hands COMPLETE, chip total kept on every device', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const code = host.invite().code;
    expect(host.getSnapshot().host).toMatchObject({ invite: { code, display: `${code.slice(0, 5)}-${code.slice(5)}` }, selfOnline: true });

    const stages: string[][] = [];
    const guests = Array.from({ length: guestCount }, (_, i) => {
      // Odd guests use the link (exact code), even ones type it: lower case with the hyphen.
      const typed = i % 2 === 0 ? code : `${code.slice(0, 5).toLowerCase()}-${code.slice(5)}`;
      const { client } = rig.guest(typed);
      const seen = [client.getSnapshot().conn.stage as string];
      client.subscribe(() => {
        const st = client.getSnapshot().conn.stage;
        if (seen.at(-1) !== st) seen.push(st);
      });
      stages.push(seen);
      return client;
    });
    await until(() => guests.every((g) => g.getSnapshot().conn.stage === 'ready' && g.getSnapshot().view !== null));
    for (const seen of stages) expect(seen).toEqual(['finding_room', 'connecting_host', 'taking_seat', 'ready']);
    for (const g of guests) expect(g.inviteInfo()?.code).toBe(code);
    expect(host.getSnapshot().view!.seats.filter((s) => s.occupant !== null)).toHaveLength(guestCount + 1);

    await expect(host.start()).resolves.toEqual({ ok: true });
    const all = [host, ...guests];
    const total = (guestCount + 1) * 10000;
    await playHands(all, host, 3);
    await settle(200);
    for (const c of all) {
      const s = c.getSnapshot();
      expect(s.view!.room.handsPlayed).toBeGreaterThanOrEqual(3);
      expect(chips(s)).toBe(total);
      expect(s.conn.error).toBeNull();
    }
    // No frame ever went anywhere but to a room member (Loopback records every send).
    const members = new Set(['host', ...guests.map((_, i) => `g${i + 1}`)]);
    expect(net.sent.every((f) => members.has(f.from) && members.has(f.to))).toBe(true);
    for (const c of all) c.dispose();
  }, 60_000);
});
