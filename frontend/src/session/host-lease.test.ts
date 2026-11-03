// Story 2-1 AC-20 (R0-L12 / L31 / L34 — the friend host on the tab's shared dealer Worker): one Worker for practice
// and friend rooms in turn, the W.DISPOSE boundary on the friend path (late local and guest-bound messages injected
// inside it), revoke by a newer room, settings checked before the Worker is taken, crashes and W.FATAL (live room and
// disposed room), and the 2000 ms W.DISPOSED watchdog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotSpec, WorkerInbound, WorkerOutbound } from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import type { HostPort } from '@/host';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { createHostClientWith } from './host';
import { relayOut } from './host-relay';
import { createPracticeClientWith } from './practice';
import { FRIEND_SETTINGS, friendRig, playPassively, profileOf, settle, testDeps, until } from './testing';
import type { ClientSnapshot } from './types';

// relayOut stays the real one-liner; the spy only counts what the host main thread relays (AC-20 ②).
vi.mock('./host-relay', async (importOriginal) => {
  const real = await importOriginal<typeof import('./host-relay')>();
  return { relayOut: vi.fn(real.relayOut) };
});

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const BOTS: BotSpec[] = [{ engine: 'rule', style: 'balanced', provider: null, model: null, label: 'Bot' }];

type TestPort = InProcessHostPort & {
  posted: WorkerInbound[];
  /** A message "from the Worker" (async, like postMessage), next to the real shell's own. */
  emit(msg: WorkerOutbound): void;
  /** Hand the posts held since a held W.DISPOSE to the shell, in order. */
  flush(): void;
};

/**
 * In-process Workers that log what they were posted. `muteDispose` makes them ignore W.DISPOSE (hung); `holdDispose`
 * keeps a W.DISPOSE and every later post until flush(), so a test can put messages inside the room boundary (between
 * the W.DISPOSE and its W.DISPOSED) while the next room already holds the lease.
 */
function workers() {
  const made: TestPort[] = [];
  const opts = { muteDispose: false, holdDispose: false };
  const spawn = (): HostPort => {
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } }) as TestPort;
    const post = port.post.bind(port);
    const terminate = port.terminate.bind(port);
    const onMessage = port.onMessage.bind(port);
    const listeners = new Set<(msg: unknown) => void>();
    const held: WorkerInbound[] = [];
    port.posted = [];
    let terminated = false;
    port.onMessage = (l) => {
      listeners.add(l);
      const off = onMessage(l);
      return () => {
        listeners.delete(l);
        off();
      };
    };
    port.emit = (msg) => {
      const copy: unknown = structuredClone(msg);
      queueMicrotask(() => {
        if (!terminated) for (const l of [...listeners]) l(copy);
      });
    };
    port.flush = () => {
      for (const m of held.splice(0)) post(m);
    };
    port.post = (m) => {
      port.posted.push(m);
      if (opts.muteDispose && m.t === 'W.DISPOSE') return;
      if (held.length > 0 || (opts.holdDispose && m.t === 'W.DISPOSE')) {
        held.push(m); // FIFO kept: nothing overtakes the held W.DISPOSE
        return;
      }
      post(m);
    };
    port.terminate = () => {
      terminated = true;
      terminate();
    };
    Object.defineProperty(port, 'terminated', { get: () => terminated });
    made.push(port);
    return port;
  };
  return { made, spawn, opts };
}
const count = (p: { posted: WorkerInbound[] }, t: string): number => p.posted.filter((m) => m.t === t).length;
const practiceOpts = () => ({ settings: { ...FRIEND_SETTINGS, turnSeconds: 60 as const }, bots: BOTS, profile: profileOf('Pia'), deps: testDeps('p') });

describe('AC-20 friend host on the shared Worker', () => {
  it('① practice -> friend room (2 guests, 2 hands, close after hand) -> practice: one Worker, never terminated; each room INIT/DISPOSE once; guests get H.CLOSED; the next room starts at s = 1', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    await rig.shared.prewarm();
    const p1 = createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await until(() => p1.getSnapshot().view?.hand !== null);
    await p1.leave();
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const guests = ['g1', 'g2'].map((id) => rig.guest(host.invite().code, { selfId: id }));
    await until(() => guests.every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    await host.start();
    await playPassively([host, ...guests.map((g) => g.client)], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2);
    host.close('after_hand');
    await playPassively([host, ...guests.map((g) => g.client)], () => guests.every((g) => g.client.getSnapshot().closed !== null));
    expect(guests.every((g) => g.client.getSnapshot().closed?.reason === 'host_closed')).toBe(true);
    const views: number[] = [];
    const p2 = createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await until(() => p2.getSnapshot().view !== null);
    views.push(p2.getSnapshot().view!.room.handsPlayed);
    expect(w.made).toHaveLength(1);
    expect(w.made[0]!.posted.filter((m) => m.t === 'W.INIT').map((m) => (m as { config: { kind: string } }).config.kind)).toEqual(['practice', 'friend', 'practice']);
    expect(count(w.made[0]!, 'W.DISPOSE')).toBe(3); // probe + practice + friend
    expect(views).toEqual([0]);
    // The new practice room's first local view is s = 1 (a fresh room — nothing of the friend room's sequence).
    const local = w.made[0]!.captured.filter((c) => c.msg.t === 'W.OUT' && c.msg.to === 'local').map((c) => (c.msg as { env: { s: number } }).env.s);
    expect(local.lastIndexOf(1)).toBeGreaterThan(0);
  }, 60_000);

  it('② dispose mid-hand, then late messages of that room inside the W.DISPOSE boundary (local H.VIEW, H.CLOSED, guest bytes) while the next friend room holds the lease: no client, relayOut or transport gets them', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    await host.start();
    await until(() => g.client.getSnapshot().view?.hand !== null);
    const port = w.made[0]!;
    // Real messages of this room, replayed late: its own local view and one guest-bound frame to g1 (the Worker's
    // buffer was transferred away, so the copy the wire carried stands in for it — the same bytes).
    const oldView = host.getSnapshot().view!;
    const lastToG1 = net.sent.filter((f) => f.from === 'host' && f.to === 'g1').at(-1)!;
    const guestBytes: WorkerOutbound = { t: 'W.OUT', to: ['g1'], bytes: lastToG1.bytes.slice().buffer };
    expect(lastToG1.bytes.byteLength).toBeGreaterThan(0);

    w.opts.holdDispose = true;
    host.dispose();
    const disposed = host.getSnapshot();
    const { client: next, deps: nextDeps } = await rig.host({ selfId: 'host2' }); // acquires inside the boundary
    const seen: ClientSnapshot[] = [];
    next.subscribe(() => seen.push(next.getSnapshot()));
    vi.mocked(relayOut).mockClear();
    const sentBefore = net.sent.length;
    port.emit({ t: 'W.OUT', to: 'local', env: { v: 1, t: 'H.VIEW', s: 1, b: { view: oldView } } }); // s = 1, like the next room's first
    port.emit({ t: 'W.OUT', to: 'local', env: { v: 1, t: 'H.CLOSED', s: 2, b: { summary: { reason: 'host_closed_now', voidedHandId: null, handsPlayed: 0, seats: [], settings: FRIEND_SETTINGS } } } });
    port.emit(guestBytes);
    await settle(100);
    w.opts.holdDispose = false;
    port.flush(); // W.DISPOSE reaches the shell; its W.DISPOSED closes the boundary, then the next room's W.INIT runs
    await until(() => next.getSnapshot().conn.stage === 'ready' && next.getSnapshot().view !== null);

    expect(vi.mocked(relayOut)).not.toHaveBeenCalled();
    expect(net.sent.slice(sentBefore).filter((f) => f.to === 'g1')).toEqual([]); // no old bytes on any transport
    expect(host.getSnapshot()).toBe(disposed);
    expect(seen.every((sn) => sn.view === null || sn.view.room.handsPlayed === 0)).toBe(true);
    expect(seen.some((sn) => sn.view?.hand != null)).toBe(false); // the old room's mid-hand view never showed
    expect(next.getSnapshot()).toMatchObject({ closed: null, conn: { stage: 'ready', error: null } });
    expect(next.getSnapshot().notices).toEqual([]);
    // W.DISPOSED is a boundary marker, not a client message: the next client never saw it (nor anything malformed).
    expect(nextDeps.logged.map((l) => l.code).filter((c) => c === 'E-PROTO-MALFORMED' || c === 'E-ROOM-BAD-TRANSITION')).toEqual([]);
    expect(count(port, 'W.DISPOSE')).toBe(1);
  });

  it('③ a newer room takes the Worker: the friend client is disposed (pending Ack E-ACT-STALE), its transport closed — guests see the host leave', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    const pending = host.addBot(null, BOTS[0]!);
    createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await expect(pending).resolves.toEqual({ ok: false, code: 'E-ACT-STALE' });
    await until(() => g.client.getSnapshot().conn.stage === 'host_lost', 10_000);
    expect(w.made).toHaveLength(1);
  });

  it('④ turnSeconds null while practice runs: rejected E-ENG-INVALID-INIT before acquire; practice keeps the same Worker, no W.FATAL', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const p = createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await until(() => p.getSnapshot().view?.hand !== null);
    const acquire = vi.fn((r: () => void) => rig.shared.acquire(r));
    const err = await createHostClientWith({ settings: { ...FRIEND_SETTINGS, turnSeconds: null }, profile: profileOf('Hana'), deps: testDeps('h') }, acquire, net.transport('host')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CheckyError);
    expect((err as CheckyError).code).toBe('E-ENG-INVALID-INIT');
    expect(acquire).not.toHaveBeenCalled();
    expect(w.made[0]!.captured.some((c) => c.msg.t === 'W.FATAL')).toBe(false);
    expect(p.getSnapshot().conn.error).toBeNull();
  });

  it('⑤ a Worker error during a friend room: E-WORKER-CRASH, terminated; the guests go the host-lost way; the next host room spawns a fresh Worker', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    w.made[0]!.crash();
    await settle(50);
    expect(host.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-WORKER-CRASH' });
    expect((w.made[0] as unknown as { terminated: boolean }).terminated).toBe(true);
    await until(() => g.client.getSnapshot().conn.stage === 'host_lost', 10_000);
    const { client: again } = await rig.host({ selfId: 'host2' });
    await until(() => again.getSnapshot().conn.stage === 'ready' && again.getSnapshot().view !== null);
    expect(w.made).toHaveLength(2);
  });

  it('⑤ W.FATAL of the live friend room: conn.error = that code, terminated; the guests go the host-lost way; the next host room spawns a fresh Worker', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    w.made[0]!.emit({ t: 'W.FATAL', code: 'E-ENG-INVALID-INIT' });
    await settle(50);
    expect(host.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-ENG-INVALID-INIT' });
    expect((w.made[0] as unknown as { terminated: boolean }).terminated).toBe(true);
    await until(() => g.client.getSnapshot().conn.stage === 'host_lost', 10_000);
    const { client: again } = await rig.host({ selfId: 'host2' });
    await until(() => again.getSnapshot().conn.stage === 'ready' && again.getSnapshot().view !== null);
    expect(w.made).toHaveLength(2);
  });

  it('⑤ W.FATAL of an already disposed friend room, inside its boundary: the next createHostClient fails E-WORKER-CRASH (the stopped shell ignored its W.INIT); the one after spawns a fresh Worker', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    w.opts.holdDispose = true;
    host.dispose();
    const { client: next } = await rig.host({ selfId: 'host2' });
    w.opts.holdDispose = false;
    // The fatal belongs to the disposed room, so the next room hears a crash (its W.INIT was never run), not the
    // fatal's own code: E-WORKER-CRASH, not E-ENG-INVALID-INIT (shared-host.ts boundary rule).
    w.made[0]!.emit({ t: 'W.FATAL', code: 'E-ENG-INVALID-INIT' });
    await settle(50);
    expect(host.getSnapshot().conn.error).toBeNull(); // the disposed client hears nothing
    expect(next.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-WORKER-CRASH' });
    expect((w.made[0] as unknown as { terminated: boolean }).terminated).toBe(true);
    const { client: third } = await rig.host({ selfId: 'host3' });
    await until(() => third.getSnapshot().conn.stage === 'ready' && third.getSnapshot().view !== null);
    expect(w.made).toHaveLength(2);
  });

  it('⑥ the Worker ignores the friend room\'s W.DISPOSE: 2000 ms later the next room fails E-WORKER-CRASH; the one after gets a new Worker', async () => {
    const w = workers();
    const net = createLoopbackNetwork();
    const rig = friendRig(w.spawn, (id) => net.transport(id));
    const { client: host } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    w.opts.muteDispose = true;
    host.dispose();
    w.opts.muteDispose = false;
    const next = createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await settle(1_900);
    expect(next.getSnapshot().conn.error).toBeNull();
    await settle(200);
    expect(next.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-WORKER-CRASH' });
    const third = createPracticeClientWith(practiceOpts(), (r) => rig.shared.acquire(r));
    await until(() => third.getSnapshot().view?.hand !== null);
    expect(w.made).toHaveLength(2);
  });
});
