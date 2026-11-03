// Story 2-1 AC-16 with real clients (review R1-2 N1): the host and a guest over two Loopback networks standing in for
// Nostr + MQTT, merged by createMultiTransport as the release TrysteroMultiTransport does (K8: no relay). The guest
// hears the Nostr join 50 ms after the MQTT one, so the host sends to it on Nostr and it sends to the host on MQTT.
// It must still take its seat, and stay seated while either strategy drops it (hand-over, no leave).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork, createMultiTransport } from '@/net/loopback';
import { friendRig, settle, until } from './testing';
import type { Ack, TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

async function asymmetricRoom() {
  const nostr = createLoopbackNetwork();
  const mqtt = createLoopbackNetwork();
  nostr.delayJoins('g', 50);
  const rig = friendRig(
    () => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }),
    (id) => createMultiTransport([nostr.transport(id), mqtt.transport(id)]),
  );
  const { client: host } = await rig.host({ settings: { turnSeconds: 60 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const g = rig.guest(host.invite().code, { selfId: 'g' }).client;
  const stages: string[] = [];
  g.subscribe(() => {
    const s = g.getSnapshot().conn.stage;
    if (stages.at(-1) !== s) stages.push(s);
  });
  await until(() => ['ready', 'failed'].includes(g.getSnapshot().conn.stage), 30_000);
  return { nostr, mqtt, host, g, stages };
}

const passive = (c: TableClient) => {
  const legal = c.getSnapshot().view!.me.legal!;
  return legal.check ? ({ seat: 0, type: 'check' } as const) : ({ seat: 0, type: 'call' } as const);
};

/** The host plays its turns until it is the guest's; the guest's own act is answered with H.ACK (both ways work). */
async function guestActs(t: Awaited<ReturnType<typeof asymmetricRoom>>): Promise<void> {
  await until(() => {
    if (t.host.getSnapshot().view?.me.legal) void t.host.act(passive(t.host));
    return t.g.getSnapshot().view?.me.legal != null;
  }, 120_000, 100);
  let ack: Ack | null = null;
  void t.g.act(passive(t.g)).then((a) => (ack = a));
  await until(() => ack !== null, 10_000);
  expect(ack).toEqual({ ok: true });
}

describe('AC-16 asymmetric strategy order with real clients (review R1-2 N1)', () => {
  it('the guest hears Nostr late: the host sends on Nostr, the guest on MQTT, and the guest is seated with a view', async () => {
    const t = await asymmetricRoom();
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'ready', error: null });
    await until(() => t.g.getSnapshot().view !== null);
    expect(t.stages).not.toContain('failed');
    // The case really is asymmetric: neither side ever sent on the other side's pick.
    expect(t.nostr.sent.some((f) => f.from === 'host' && f.to === 'g')).toBe(true);
    expect(t.mqtt.sent.filter((f) => f.from === 'host' && f.to === 'g')).toEqual([]);
    expect(t.mqtt.sent.some((f) => f.from === 'g' && f.to === 'host')).toBe(true);
    expect(t.nostr.sent.filter((f) => f.from === 'g' && f.to === 'host')).toEqual([]);
  });

  it('hand-over: Nostr drops the guest (the host moves to MQTT), it is back, then MQTT drops it (the guest moves to Nostr) — seated throughout', async () => {
    const t = await asymmetricRoom();
    expect(t.g.getSnapshot().conn.stage).toBe('ready'); // fail here, not on a timeout below
    await until(() => t.g.getSnapshot().view !== null);
    await expect(t.host.start()).resolves.toEqual({ ok: true });

    t.nostr.disconnect('g'); // the host's sending strategy for g
    await settle(100);
    await guestActs(t);
    expect(t.mqtt.sent.some((f) => f.from === 'host' && f.to === 'g')).toBe(true);

    t.nostr.reconnect('g');
    await settle(100); // past the guest's late Nostr join
    t.mqtt.disconnect('g'); // the guest's sending strategy for the host, and the host's since the first hand-over
    await settle(100);
    const nostrFromG = t.nostr.sent.filter((f) => f.from === 'g').length;
    await guestActs(t);
    expect(t.nostr.sent.filter((f) => f.from === 'g').length).toBeGreaterThan(nostrFromG);

    expect(t.stages.filter((s) => s !== 'finding_room' && s !== 'connecting_host' && s !== 'taking_seat')).toEqual(['ready']);
    t.host.dispose();
    t.g.dispose();
  });
});
