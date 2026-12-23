// Story 2-1 AC-7 ② / AC-8 / AC-9 with the device's network flapping (review R1 M1, exceptions 2.3 E-NET-OFFLINE):
// `online` re-runs the proof or the G.HELLO and nothing else. The phase under the offline banner keeps its deadlines
// (DV19 join timers, the fixed 30 s void), and `ready` comes only from H.WELCOME (or, in host_lost, a host frame
// that passes the order check — review R1-2 N2).
// Real guest / host clients over Loopback; only navigator.onLine and the window events are injected.
// Tests that step many seconds of fake time carry a 60 s limit: every step runs real event-loop turns, so their run time
// measures the machine (2 to 4.7 s here, more on a CI runner) and not the product.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { loadNetRuntime } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { getActiveGuestRoom } from './active-room';
import { createGuestClientWith } from './guest';
import { friendRig, profileOf, settle, testDeps, until } from './testing';

let online = true;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
});
afterEach(() => vi.useRealTimers());

const goOffline = (): void => {
  online = false;
  window.dispatchEvent(new Event('offline'));
};
const goOnline = (): void => {
  online = true;
  window.dispatchEvent(new Event('online'));
};
const decoded = (f: { bytes: Uint8Array }): Envelope => JSON.parse(new TextDecoder().decode(f.bytes)) as Envelope;

/** A host page H holding a real room key that answers every G.PROBE with H.PROOF and nothing else (no seat). */
async function proverOnly(net: ReturnType<typeof createLoopbackNetwork>) {
  const rt = await loadNetRuntime();
  const key = await rt.createHostIdentity();
  const H = net.transport('H').join(`cp1-${key.code}`);
  const heard: Envelope[] = [];
  H.onMessage((peer, frame) => {
    const env = JSON.parse(new TextDecoder().decode(frame)) as Envelope;
    heard.push(env);
    if (env.t === 'G.PROBE') void rt.signHostProof(key, peer, env.b.n).then((b) => H.send(encodeEnvelope({ v: 1, t: 'H.PROOF', s: 0, b }), peer));
  });
  return { code: key.code, H, heard };
}

async function seatedTable() {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { turnSeconds: 60 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const g = rig.guest(host.invite().code, { selfId: 'g' });
  await until(() => g.client.getSnapshot().conn.stage === 'ready' && g.client.getSnapshot().view !== null);
  return { net, host, g: g.client };
}

describe('M1 offline while joining: the join stage and its DV19 deadline survive the flap', () => {
  it('no host in the room, 1 s offline: back to connecting_host (view null), then E-NET-HOST-NOT-FOUND at T0 + 20 s', async () => {
    const net = createLoopbackNetwork();
    const nobody = await (await loadNetRuntime()).createHostIdentity(); // a valid code nobody hosts
    const t0 = Date.now();
    const g = createGuestClientWith({ code: nobody.code, profile: profileOf('Gina'), deps: testDeps('g') }, net.transport('g'));
    await settle(1_000);
    expect(g.getSnapshot().conn.stage).toBe('connecting_host');
    goOffline();
    await settle(50);
    expect(g.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', error: 'E-NET-OFFLINE', reconnecting: true });
    await settle(1_000);
    goOnline();
    await settle(50);
    expect(g.getSnapshot()).toMatchObject({ conn: { stage: 'connecting_host', error: null, reconnecting: false }, view: null });
    await until(() => g.getSnapshot().conn.stage === 'failed', 25_000);
    expect(g.getSnapshot().conn.error).toBe('E-NET-HOST-NOT-FOUND');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(20_000);
    expect(Date.now() - t0).toBeLessThan(20_100);
  }, 60_000);

  it('still offline at T0 + 20 s: the deadline is not paused — E-NET-HOST-NOT-FOUND then, never `ready`', async () => {
    const net = createLoopbackNetwork();
    const nobody = await (await loadNetRuntime()).createHostIdentity();
    const g = createGuestClientWith({ code: nobody.code, profile: profileOf('Gina'), deps: testDeps('g') }, net.transport('g'));
    const stages = new Set<string>();
    g.subscribe(() => stages.add(g.getSnapshot().conn.stage));
    await settle(1_000);
    goOffline();
    await settle(19_200);
    expect(g.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-NET-HOST-NOT-FOUND' });
    expect(stages.has('ready')).toBe(false);
  }, 60_000);

  it('taking_seat (proof ok, no H.WELCOME), 500 ms offline: back to taking_seat with the HELLO sent again, then E-NET-SEAT-TIMEOUT 5 s after the proof', async () => {
    const net = createLoopbackNetwork();
    const H = await proverOnly(net);
    const g = createGuestClientWith({ code: H.code, profile: profileOf('Gina'), deps: testDeps('g') }, net.transport('g'));
    await until(() => g.getSnapshot().conn.stage === 'taking_seat');
    const pinnedAt = Date.now();
    goOffline();
    await settle(500);
    const hellos = H.heard.filter((e) => e.t === 'G.HELLO').length;
    goOnline();
    await settle(50);
    expect(g.getSnapshot()).toMatchObject({ conn: { stage: 'taking_seat', error: null }, view: null });
    expect(H.heard.filter((e) => e.t === 'G.HELLO').length).toBe(hellos + 1); // the seat request runs again
    await until(() => g.getSnapshot().conn.stage === 'failed', 10_000);
    expect(g.getSnapshot().conn.error).toBe('E-NET-SEAT-TIMEOUT');
    expect(Date.now() - pinnedAt).toBeLessThan(5_300);
  });

  it('an H.PROOF lost while joining: `online` probes the same peer again with the same nonce, and the join goes on', async () => {
    const net = createLoopbackNetwork();
    const H = await proverOnly(net);
    net.dropNext('H', 'g', 1); // the answer to the first probe never arrives
    const g = createGuestClientWith({ code: H.code, profile: profileOf('Gina'), deps: testDeps('g') }, net.transport('g'));
    await until(() => H.heard.some((e) => e.t === 'G.PROBE'));
    await settle(1_000);
    expect(g.getSnapshot().conn.stage).toBe('connecting_host');
    goOffline();
    await settle(200);
    goOnline();
    await until(() => g.getSnapshot().conn.stage === 'taking_seat', 1_000);
    const probes = H.heard.filter((e): e is Envelope<'G.PROBE'> => e.t === 'G.PROBE');
    expect(probes).toHaveLength(2);
    expect(probes[1]!.b.n).toBe(probes[0]!.b.n);
  });
});

describe('M1 offline while seated: `ready` only from H.WELCOME', () => {
  it('online while the link is still down: stays reconnecting (error null), host_lost 3.5 s later; healed -> H.WELCOME -> ready', async () => {
    const t = await seatedTable();
    t.net.cut('g');
    goOffline();
    await settle(1_000);
    goOnline();
    await settle(50);
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', error: null, reconnecting: true, hostLost: null });
    await settle(3_300); // 3.35 s after `online`
    expect(t.g.getSnapshot().conn.stage).toBe('reconnecting');
    await settle(250);
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'host_lost', error: 'E-NET-HOST-LOST', reconnecting: false });
    await settle(2_000); // the link has been down > 5 s: the host forgot this conn, so only a re-admission seats me
    t.net.heal('g');
    const welcomes = () => t.net.sent.filter((f) => f.from === 'host' && f.to === 'g' && decoded(f).t === 'H.WELCOME').length;
    const before = welcomes();
    await until(() => t.g.getSnapshot().conn.stage === 'ready', 5_000);
    expect(welcomes()).toBe(before + 1);
    expect(t.g.getSnapshot().conn).toMatchObject({ error: null, hostLost: null, reconnecting: false });
  });

  it('the host leaves while I am offline (onPeerLeave): no host_lost while offline; it comes back and re-proves -> same seat, ready', async () => {
    const t = await seatedTable();
    const seat = t.g.getSnapshot().view!.me.seat;
    goOffline();
    await settle(100);
    t.net.disconnect('host');
    await settle(5_000); // > 3.5 s: offline is never host_lost
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', error: 'E-NET-OFFLINE', hostLost: null });
    goOnline();
    await settle(50);
    expect(t.g.getSnapshot().conn.stage).toBe('reconnecting'); // no host to re-admit me yet
    t.net.reconnect('host');
    await until(() => t.g.getSnapshot().conn.stage === 'ready', 3_000);
    expect(t.g.getSnapshot().view!.me.seat).toBe(seat);
  });

  it('host_lost, then 1 s offline at +20 s: host_lost again with the SAME deadline, and the local void exactly then', async () => {
    const t = await seatedTable();
    await expect(t.host.start()).resolves.toEqual({ ok: true });
    await until(() => t.g.getSnapshot().view?.hand !== null);
    t.net.cut('host'); // the host goes silent (no leave event)
    await until(() => t.g.getSnapshot().conn.stage === 'host_lost', 10_000);
    const lost = t.g.getSnapshot().conn.hostLost!;
    await settle(20_000);
    goOffline();
    await settle(1_000);
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', error: 'E-NET-OFFLINE', hostLost: lost });
    goOnline();
    await settle(50);
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'host_lost', error: 'E-NET-HOST-LOST', hostLost: lost });
    await settle(lost.deadlineMs - Date.now() - 100);
    expect(t.g.getSnapshot().conn.stage).toBe('host_lost');
    await settle(200);
    expect(t.g.getSnapshot().conn).toMatchObject({ stage: 'closed', error: 'E-NET-HOST-GONE', hostLost: null });
    expect(t.g.getSnapshot().closed?.reason).toBe('host_lost');
  }, 60_000);

  it('a lost H.VIEW after a re-admission is still recovered by G.RESYNC (H.HB.vs counts from the new H.WELCOME — m2)', async () => {
    const t = await seatedTable();
    for (let i = 0; i < 20; i += 1) {
      t.host.lock(i % 2 === 0); // each change is one H.VIEW: my last view s is well above the next count
      await settle(20);
    }
    goOffline();
    await settle(500);
    goOnline();
    await until(() => t.g.getSnapshot().conn.stage === 'ready', 5_000);
    const resyncs = () => t.net.sent.filter((f) => f.from === 'g' && decoded(f).t === 'G.RESYNC').length;
    const before = resyncs();
    t.net.dropNext('host', 'g', 1); // the view of the change below is lost
    t.host.lock(true);
    await settle(3_000);
    expect(resyncs() - before).toBeGreaterThanOrEqual(1);
    expect(t.g.getSnapshot().view!.room.locked).toBe(true);
  });
});

describe('the local void with no view (welcomed, the first H.VIEW never came)', () => {
  it('ends failed + E-NET-HOST-GONE (R-04) instead of closed with closed: null; the saved room is forgotten', async () => {
    const net = createLoopbackNetwork();
    const H = await proverOnly(net);
    H.H.onMessage((peer, frame) => {
      const env = JSON.parse(new TextDecoder().decode(frame)) as Envelope;
      if (env.t === 'G.HELLO') H.H.send(encodeEnvelope({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } }), peer);
    });
    const g = createGuestClientWith({ code: H.code, profile: profileOf('Gina'), deps: testDeps('g') }, net.transport('g'));
    await until(() => g.getSnapshot().conn.stage === 'ready');
    expect(g.getSnapshot().view).toBeNull();
    net.cut('H');
    await until(() => g.getSnapshot().conn.stage === 'host_lost', 5_000);
    await settle(30_100);
    expect(g.getSnapshot()).toMatchObject({ conn: { stage: 'failed', error: 'E-NET-HOST-GONE' }, closed: null });
    expect(getActiveGuestRoom()).toBeNull();
  }, 60_000);
});

describe('host_lost ends only on a host frame taken in order (review R1-2 N2)', () => {
  it('the H.WELCOME answering a host_lost G.HELLO is lost: the next H.HB (new count, s <= my last) is dropped and keeps host_lost; G.HELLO goes on and re-admits me', async () => {
    const t = await seatedTable();
    for (let i = 0; i < 40; i += 1) {
      t.host.lock(i % 2 === 0); // each change is one H.VIEW: my last s is well above the count the host restarts
      await settle(20);
    }
    await settle(200);
    expect(t.g.getSnapshot().view!.room.locked).toBe(false);
    t.net.cutOneWay('host', 'g'); // host -> g lost; my G.HB / G.HELLO still reach the host, so it never forgets me
    await until(() => t.g.getSnapshot().conn.stage === 'host_lost', 10_000);
    const lost = t.net.sent.length;
    const toG = (since: number) => t.net.sent.slice(since).filter((f) => f.from === 'host' && f.to === 'g').map(decoded);
    await until(() => toG(lost).some((e) => e.t === 'H.WELCOME'), 5_000); // my G.HELLO beat restarted the count: lost
    t.net.heal('host', 'g');
    t.net.dropNext('g', 'host', 2); // the next two G.HELLO beats are lost too, so no new H.WELCOME for 2 s
    const healed = t.net.sent.length;
    await until(() => toG(healed).some((e) => e.t === 'H.HB'), 5_000);
    await settle(50);
    // That H.HB is from the restarted count (s far below my last): dropped, so it is no proof the host has me.
    expect(toG(healed).find((e) => e.t === 'H.HB')!.s).toBeLessThan(10);
    expect(t.g.getSnapshot().conn.stage).toBe('host_lost');
    await until(() => t.g.getSnapshot().conn.stage === 'ready', 5_000);
    const fromG = t.net.sent.slice(healed).filter((f) => f.from === 'g').map((f) => decoded(f).t);
    expect(fromG.filter((x) => x === 'G.HELLO').length).toBeGreaterThanOrEqual(3); // two lost, one answered
    expect(fromG).not.toContain('G.HB');
    t.host.lock(true); // a real change after the re-admission reaches me
    await settle(3_000);
    expect(t.g.getSnapshot().view!.room.locked).toBe(true);
  });
});
