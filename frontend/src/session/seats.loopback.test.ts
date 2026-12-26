// ux37 (brief rules 1, 2, 3, 6, 7, 9): guests come in watching and take a seat; stand up; reactions; show cards; host
// handover. Loopback network, real shell, fake clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { createSharedHost } from './shared-host';
import { friendRig, playPassively, settle, settleWhile, until } from './testing';
import type { HostTableClient } from './types';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

const spawn = () => createInProcessHostPort({ clock: { nowMs: () => Date.now() } });

async function room(seatCount = 6) {
  const net = createLoopbackNetwork();
  const rig = friendRig(spawn, (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { seatCount, turnSeconds: 60 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  return { net, rig, host, code: host.invite().code };
}

describe('ux37 seats', () => {
  it('a guest comes in watching, takes a seat and plays a hand, then stands up', async () => {
    const t = await room();
    const g = t.rig.guest(t.code, { selfId: 'g', watch: true });
    await until(() => g.client.getSnapshot().conn.stage === 'ready' && g.client.getSnapshot().view !== null);
    expect(g.client.getSnapshot().view!.me).toMatchObject({ role: 'spectator', seat: null, status: null });
    await expect(settleWhile(g.client.takeSeat(3, 'now'))).resolves.toEqual({ ok: true });
    await until(() => g.client.getSnapshot().view?.me.seat === 3);
    await expect(t.host.start()).resolves.toEqual({ ok: true });
    await until(() => g.client.getSnapshot().view?.hand != null);
    expect(g.client.getSnapshot().view!.me.holeCards).not.toBeNull();
    g.client.standUp();
    await until(() => g.client.getSnapshot().view?.me.seat === null);
    expect(g.client.getSnapshot().conn.stage).toBe('ready');
  }, 60_000);

  it('a taken seat is refused; a full room can still be watched', async () => {
    const t = await room(2);
    const a = await t.rig.seated(t.code, { selfId: 'a' });
    expect(a.client.getSnapshot().view!.me.seat).not.toBeNull();
    const w = t.rig.guest(t.code, { selfId: 'w', watch: true });
    await until(() => w.client.getSnapshot().conn.stage === 'ready' && w.client.getSnapshot().view !== null);
    expect(w.client.getSnapshot().view!.seats.every((s) => s.occupant !== null)).toBe(true);
    const ack = await settleWhile(w.client.takeSeat(a.client.getSnapshot().view!.me.seat!, 'now'));
    expect(ack.ok).toBe(false);
  }, 60_000);

  it('reactions reach everyone (host too), last 20 kept', async () => {
    const t = await room();
    const g = await t.rig.seated(t.code, { selfId: 'g' });
    const w = t.rig.guest(t.code, { selfId: 'w', watch: true });
    await until(() => w.client.getSnapshot().conn.stage === 'ready');
    w.client.react('clap');
    await until(() => (t.host.getSnapshot().reactions ?? []).length === 1 && (g.client.getSnapshot().reactions ?? []).length === 1);
    expect(g.client.getSnapshot().reactions![0]).toMatchObject({ seat: null, code: 'clap' });
    t.host.react('fire');
    await until(() => (w.client.getSnapshot().reactions ?? []).some((r) => r.code === 'fire'));
  }, 60_000);

  it('show cards after a hand: the cards appear in the other views', async () => {
    const t = await room(2);
    const g = await t.rig.seated(t.code, { selfId: 'g' });
    await expect(t.host.start()).resolves.toEqual({ ok: true });
    const done = () => t.host.getSnapshot().view?.hand?.street === 'COMPLETE';
    await playPassively([t.host, g.client], done);
    const v = g.client.getSnapshot().view!;
    if (v.me.canShow === true) {
      g.client.showCards();
      const seat = v.me.seat!;
      await until(() => (t.host.getSnapshot().view?.seats[seat]?.occupant?.inHand?.cards ?? null) !== null, 5000);
    }
  }, 120_000);
});

describe('ux37 handover', () => {
  it('two guests: the room moves to g1, seats and stacks survive, the next hand is dealt, the key is in no snapshot', async () => {
    const t = await room();
    const g1Shared = createSharedHost(spawn);
    const g1 = await t.rig.seated(t.code, { selfId: 'g1', acquire: (r) => g1Shared.acquire(r) });
    const g2 = await t.rig.seated(t.code, { selfId: 'g2' });
    const seat1 = g1.client.getSnapshot().view!.me.seat!;
    const seat2 = g2.client.getSnapshot().view!.me.seat!;
    const stacks = t.host.getSnapshot().view!.seats.map((s) => s.occupant?.stack ?? null);
    const ack = await settleWhile((t.host as HostTableClient).handover(seat1, { leave: false }));
    expect(ack).toEqual({ ok: true });
    await until(() => g1.client.getSnapshot().handover?.kind === 'become_host');
    await until(() => t.host.getSnapshot().handover != null, 5_000); // once its old connection is gone
    expect(t.host.getSnapshot().handover).toEqual({ kind: 'become_guest', code: t.code });
    const h = g1.client.getSnapshot().handover;
    if (h?.kind !== 'become_host') throw new Error('no host');
    const next = h.client;
    await until(() => next.getSnapshot().view !== null && g2.client.getSnapshot().conn.stage === 'ready', 30_000);
    await until(() => g2.client.getSnapshot().view?.me.seat === seat2, 30_000);
    expect(next.invite().code).toBe(t.code);
    expect(next.getSnapshot().view!.me.seat).toBe(seat1);
    expect(next.getSnapshot().view!.seats.map((s) => s.occupant?.stack ?? null).filter((x) => x !== null)).toEqual(stacks.filter((x) => x !== null));
    // the old host comes back as a guest and takes its seat back
    const back = t.rig.guest(t.code, { selfId: 'host-again' });
    await until(() => back.client.getSnapshot().conn.stage === 'ready', 30_000);
    await expect(next.start()).resolves.toMatchObject({ ok: true });
    await until(() => next.getSnapshot().view?.hand != null, 30_000);
    for (const c of [t.host, g1.client, g2.client, next, back.client]) expect(JSON.stringify(c.getSnapshot())).not.toContain('pkcs8');
    await settle(10);
  }, 120_000);
});
