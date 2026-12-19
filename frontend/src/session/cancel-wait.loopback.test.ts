// Story 4-1 AC-12 ④ (Thomas 3-3 review 3 O-11, lead R3 kickoff L2): a guest queued for the next hand who gives its
// place up (cancelWait, then dispose — the H-01 "Leave table" queued path and TableSessionProvider retire()) also
// forgets the room in cp.session.v1, the same as leave(): a /join without a fragment (Back) must not walk it into the
// room it left. Only its own entry: when the app has already made the client of the next room (T-01 "queued, other
// room": join, then retire the old one), that newer entry stays. Loopback, real shell, fake clock.
// Review 4-1 m-3 O4: a ready client also tells the host (p6a cancelWait: "if ready, send G.CANCEL_WAIT").
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { getActiveGuestRoom } from './active-room';
import { friendRig, settle, until } from './testing';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

/** Host + seated guest g in a running hand, then q arrives mid-hand and is queued (WAITING_NEXT). */
async function queued() {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { turnSeconds: 60 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const code = host.invite().code;
  const g = rig.guest(code, { selfId: 'g' });
  await until(() => g.client.getSnapshot().conn.stage === 'ready');
  await expect(host.start()).resolves.toEqual({ ok: true });
  await until(() => g.client.getSnapshot().view?.hand !== null);
  const q = rig.guest(code, { selfId: 'q' });
  await until(() => q.client.getSnapshot().view?.me.role === 'waiting');
  expect(q.client.getSnapshot().conn.stage).toBe('ready');
  // How the app recognises a queued guest (retire(), T-01, H-01, TableScreen): the status its H.WELCOME gave it.
  expect(q.client.getSnapshot().view!.me).toMatchObject({ role: 'waiting', seat: null, status: 'WAITING_NEXT', holeCards: null });
  return { net, rig, host, code, g, q };
}

describe('AC-12 ④ O-11: leaving the queue forgets the room (cp.session.v1)', () => {
  it('cancelWait() then dispose(): getActiveGuestRoom() is null — a fragment-less /join does not rejoin', async () => {
    const t = await queued();
    expect(getActiveGuestRoom()).toEqual({ code: t.code }); // what a refresh while queued would use
    const mark = t.net.sent.length;
    t.q.client.cancelWait();
    // Sent at once (ready), before dispose() — the host frees the place now, not when it notices the peer is gone.
    const fromQ = t.net.sent.slice(mark).filter((f) => f.from === 'q').map((f) => (JSON.parse(new TextDecoder().decode(f.bytes)) as { t: string }).t);
    expect(fromQ).toEqual(['G.CANCEL_WAIT']);
    t.q.client.dispose();
    expect(getActiveGuestRoom()).toBeNull();
    // the host took the place back: the next hand deals only host and g
    await settle(70_000);
    const hv = t.host.getSnapshot().view!;
    expect(hv.hand!.startStacks.map((x) => x.seat).sort()).toEqual([0, t.g.client.getSnapshot().view!.me.seat!].sort());
  }, 30_000);

  it('T-01 queued, other room: the next room\'s client is made first, then the old one gives its place up — the new entry stays', async () => {
    const t = await queued();
    const next = t.rig.guest('ABCDE23456', { selfId: 'q-next' }); // writes cp.session.v1 for the next room
    expect(getActiveGuestRoom()).toEqual({ code: 'ABCDE23456' });
    t.q.client.cancelWait();
    t.q.client.dispose();
    expect(getActiveGuestRoom()).toEqual({ code: 'ABCDE23456' });
    next.client.dispose();
  }, 30_000);

  it('control: a queued guest that only refreshes (dispose, no cancelWait) keeps the entry for the reconnect', async () => {
    const t = await queued();
    t.q.client.dispose();
    expect(getActiveGuestRoom()).toEqual({ code: t.code });
  }, 30_000);
});
