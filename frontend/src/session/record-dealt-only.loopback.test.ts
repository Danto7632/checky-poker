// Design-pre W5 R3 §3 (MS run 2 O-3 — Jonnathan's decision, story 4-1): a friend-room device keeps a record only of
// hands its person was dealt into. A guest who takes a seat between hands or during one, or sits out is shown
// the finished hand, and its device saves nothing for it; the next hand it is dealt adds exactly one record.
// Loopback, real shell, fake clock; every device has its own hand store.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, playPassively, settle, testDeps, until } from './testing';
import type { TableClient } from './types';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

const no = (c: TableClient): number => c.getSnapshot().view?.hand?.no ?? 0;
const ended = (c: TableClient, n: number): boolean => {
  const v: PlayerView | null = c.getSnapshot().view;
  return v?.hand?.no === n && v.hand.street === 'COMPLETE' && v.result !== null;
};

async function room() {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { turnSeconds: 30 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const code = host.invite().code;
  const gDeps = testDeps('device-g');
  const g = rig.guest(code, { selfId: 'g', deps: gDeps }).client;
  await until(() => g.getSnapshot().conn.stage === 'ready');
  await expect(host.start()).resolves.toEqual({ ok: true });
  return { rig, host, code, g, gDeps };
}

describe('O-3: only hands this device was dealt into are saved (practice/friend)', () => {
  it('seated between hands: the finished hand it is shown saves 0; the next hand it is dealt saves 1', async () => {
    const { rig, host, code, g } = await room();
    await playPassively([host, g], () => ended(host, 1));
    const qDeps = testDeps('device-q');
    const q = rig.guest(code, { selfId: 'q', deps: qDeps }).client;
    await until(() => q.getSnapshot().view?.hand?.no === 1 && q.getSnapshot().view?.me.seat !== null);
    expect(q.getSnapshot().view!.result).not.toBeNull(); // it was shown hand 1's result ...
    await settle(200);
    expect(qDeps.hands.saved).toHaveLength(0); // ... and saved nothing for it
    await playPassively([host, g, q], () => ended(host, 2));
    await settle(200);
    expect(qDeps.hands.saved.map((r) => r.no)).toEqual([2]);
    expect(qDeps.hands.saved[0]!.me.seat).toBe(q.getSnapshot().view!.me.seat);
  }, 60_000);

  it('seated during a hand: that hand saves 0 on its device; the next (dealt) hand saves 1', async () => {
    const { rig, host, code, g } = await room();
    await until(() => no(host) === 1);
    const qDeps = testDeps('device-q');
    const q = rig.guest(code, { selfId: 'q', deps: qDeps }).client;
    await until(() => q.getSnapshot().view?.me.status === 'WAITING_NEXT');
    await playPassively([host, g], () => ended(q, 1));
    await settle(200);
    expect(qDeps.hands.saved).toHaveLength(0);
    await playPassively([host, g, q], () => ended(host, 2));
    await settle(200);
    expect(qDeps.hands.saved.map((r) => r.no)).toEqual([2]);
  }, 60_000);

  it('sitting out: the hand played without it saves 0; after sitting in, the next dealt hand saves 1', async () => {
    const { rig, host, code, g, gDeps } = await room();
    const r = rig.guest(code, { selfId: 'r' }).client; // joins mid-hand 1, dealt from hand 2: the table goes on without g
    await until(() => r.getSnapshot().view?.me.status === 'WAITING_NEXT');
    await playPassively([host, g], () => ended(host, 1));
    await settle(200);
    expect(gDeps.hands.saved.map((x) => x.no)).toEqual([1]);
    g.sit('out');
    await until(() => g.getSnapshot().view?.me.status === 'SITTING_OUT');
    await playPassively([host, r], () => ended(g, 2));
    expect(g.getSnapshot().view!.hand!.startStacks.some((x) => x.seat === g.getSnapshot().view!.me.seat)).toBe(false);
    await settle(200);
    expect(gDeps.hands.saved.map((x) => x.no)).toEqual([1]); // shown hand 2, not dealt in it: nothing saved
    g.sit('in');
    await playPassively([host, g, r], () => ended(host, 3));
    await settle(200);
    expect(gDeps.hands.saved.map((x) => x.no)).toEqual([1, 3]);
  }, 60_000);
});
