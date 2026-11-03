// Story 2-1 AC-10 (client and guest side of R0-L6, US7, US12 AC3): the host's pause in its four cases as two
// guests see it — views and notice scope (N-PAUSED / N-RESUMED go to everyone) — plus start's minimum, lock,
// blinds for the next hand and the live-equity option as guests receive them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, playPassively, settle, until } from './testing';
import type { TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const noticed = (c: TableClient, code: string): number => c.getSnapshot().notices.filter((n) => n.code === code).length;

async function room() {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { liveEquity: false } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  await expect(host.start()).resolves.toEqual({ ok: false, code: 'E-ROOM-START-MIN-PLAYERS' });
  const guests = ['g1', 'g2'].map((id) => rig.guest(host.invite().code, { selfId: id }).client);
  await until(() => guests.every((g) => g.getSnapshot().conn.stage === 'ready'));
  return { host, guests, all: [host, ...guests] };
}

describe('AC-10 host pause and settings, seen by guests', () => {
  it('in a hand: pause = pending (paused, the hand plays on); resume cancels it with no notice', async () => {
    const t = await room();
    await t.host.start();
    await until(() => t.guests.every((g) => g.getSnapshot().view?.hand !== null));
    t.host.pause();
    await until(() => t.guests.every((g) => g.getSnapshot().view!.room.paused));
    expect(t.guests.every((g) => g.getSnapshot().view!.room.phase === 'IN_HAND')).toBe(true);
    t.host.resume();
    await until(() => t.guests.every((g) => !g.getSnapshot().view!.room.paused));
    await playPassively(t.all, () => (t.host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2);
    expect(t.guests.map((g) => noticed(g, 'N-PAUSED') + noticed(g, 'N-RESUMED'))).toEqual([0, 0]);
  });

  it('pending pause at hand end: PAUSED, N-PAUSED to both guests, the hand and result stay; resume: next hand + N-RESUMED to all', async () => {
    const t = await room();
    await t.host.start();
    await until(() => t.guests.every((g) => g.getSnapshot().view?.hand !== null));
    t.host.pause();
    await playPassively(t.all, () => t.guests.every((g) => g.getSnapshot().view!.room.phase === 'PAUSED'));
    for (const g of t.guests) {
      expect(noticed(g, 'N-PAUSED')).toBe(1);
      expect(g.getSnapshot().view!.hand!.street).toBe('COMPLETE');
      expect(g.getSnapshot().view!.result).not.toBeNull();
    }
    const last = t.host.getSnapshot().view!.hand!.handId;
    t.host.resume();
    await until(() => t.guests.every((g) => noticed(g, 'N-RESUMED') === 1 && g.getSnapshot().view!.hand!.handId !== last));
  });

  it('between hands: pause stops at once (countdown cancelled) + N-PAUSED to all', async () => {
    const t = await room();
    await t.host.start();
    await playPassively(t.all, () => t.host.getSnapshot().view?.room.phase === 'BETWEEN_HANDS');
    t.host.pause();
    await until(() => t.guests.every((g) => g.getSnapshot().view!.room.phase === 'PAUSED' && noticed(g, 'N-PAUSED') === 1));
    expect(t.guests.every((g) => g.getSnapshot().view!.room.countdownMs === null)).toBe(true);
    await settle(10_000);
    expect(t.guests.every((g) => g.getSnapshot().view!.room.phase === 'PAUSED')).toBe(true);
  });

  it('lock, blinds for the next hand (N-BLINDS-NEXT), live equity (N-SETTINGS) reach every guest', async () => {
    const t = await room();
    t.host.lock(true);
    t.host.setOption({ liveEquity: true });
    await t.host.start();
    t.host.setBlinds(100, 200);
    await until(() => t.guests.every((g) => g.getSnapshot().view!.room.pendingSettings !== null));
    for (const g of t.guests) {
      const v = g.getSnapshot().view!;
      expect(v.room).toMatchObject({ locked: true, pendingSettings: { sb: 100, bb: 200 } });
      expect(v.room.settings.liveEquity).toBe(true);
      expect(noticed(g, 'N-BLINDS-NEXT')).toBe(1);
      expect(noticed(g, 'N-SETTINGS')).toBe(1);
    }
    await playPassively(t.all, () => (t.host.getSnapshot().view?.room.handsPlayed ?? 0) >= 1 && t.host.getSnapshot().view!.room.phase === 'IN_HAND');
    for (const g of t.guests) expect(g.getSnapshot().view!.room.settings).toMatchObject({ sb: 100, bb: 200 });
  });
});
