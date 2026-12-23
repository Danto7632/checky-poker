// Story 2-1 AC-9 (SS13-AC1, US17, DV19 v1.2 — fake timers): the guest's connection failures and their timing, the
// onJoinError rule (PH-01), and the host's relay registration failure. Every failure leaves the room and logs
// numbers only (elapsed ms, relays open / total).
// Tests that step many seconds of fake time carry a 60 s limit: every step runs real event-loop turns, so their run time
// measures the machine (2 to 4.7 s here, more on a CI runner) and not the product.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckyError } from '@checky/engine/util';
import { encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { loadNetRuntime, type SignalingTransport } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { createGuestClientWith } from './guest';
import { createJoinErrorRule } from './conn-stages';
import { friendRig, profileOf, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const CODE = 'MU9YTB22JY';

function guestOn(net: ReturnType<typeof createLoopbackNetwork>, code = CODE) {
  const deps = testDeps('g');
  const client = createGuestClientWith({ code, profile: profileOf('Gil'), deps }, net.transport('g'));
  const failAt = { ms: -1 };
  const t0 = Date.now();
  client.subscribe(() => {
    if (client.getSnapshot().conn.stage === 'failed' && failAt.ms < 0) failAt.ms = Date.now() - t0;
  });
  return { client, deps, failAt, t0 };
}

describe('AC-9 guest connection failures', () => {
  it('① no relay socket opens: failed E-NET-RELAY-UNREACHABLE at T0 + 10 s, logged with numbers only, room left', async () => {
    const net = createLoopbackNetwork();
    net.setRelays('g', 0, 8);
    const g = guestOn(net);
    await settle(9_900);
    expect(g.client.getSnapshot().conn.stage).toBe('finding_room');
    await settle(200);
    expect(g.client.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-NET-RELAY-UNREACHABLE' });
    expect(g.failAt.ms).toBeGreaterThanOrEqual(10_000);
    expect(g.failAt.ms).toBeLessThan(10_100);
    const entry = g.deps.logged.find((l) => l.code === 'E-NET-RELAY-UNREACHABLE')!;
    expect(entry.data).toMatchObject({ relaysOpen: 0, relaysTotal: 8 });
    expect(Object.values(entry.data!).every((v) => typeof v === 'number')).toBe(true);
  });

  it('② relays open but nobody proves the room: connecting_host, then E-NET-HOST-NOT-FOUND at T0 + 20 s', async () => {
    const net = createLoopbackNetwork();
    const g = guestOn(net);
    await settle(500);
    expect(g.client.getSnapshot().conn.stage).toBe('connecting_host');
    await settle(19_300);
    expect(g.client.getSnapshot().conn.stage).toBe('connecting_host');
    await settle(300);
    expect(g.client.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-NET-HOST-NOT-FOUND' });
    expect(g.failAt.ms).toBeGreaterThanOrEqual(20_000);
  }, 60_000);

  it('③ the only candidate peer fails after SDP: E-NET-ICE-FAILED at once (not after 20 s)', async () => {
    const net = createLoopbackNetwork();
    const g = guestOn(net);
    await settle(1_000);
    net.joinError('g', 'H');
    await settle(50);
    expect(g.client.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-NET-ICE-FAILED' });
    expect(g.failAt.ms).toBeLessThan(1_200);
  });

  it('③ rule: a failure while another seen peer is still a candidate does not fail the join (full-mesh guest links)', async () => {
    const net = createLoopbackNetwork();
    const other = net.transport('P').join(`cp1-${CODE}`); // a peer that never answers the probe (another guest)
    other.onMessage(() => undefined);
    const g = guestOn(net);
    await settle(1_000);
    net.joinError('g', 'H');
    await settle(50);
    expect(g.client.getSnapshot().conn.stage).toBe('connecting_host');
    expect(g.deps.logged.map((l) => l.code)).toContain('E-NET-ICE-FAILED');
    await settle(19_000);
    expect(g.client.getSnapshot().conn.error).toBe('E-NET-HOST-NOT-FOUND');
  }, 60_000);

  it('④ proof ok but no answer to G.HELLO: one resend at 2.5 s, E-NET-SEAT-TIMEOUT 5 s after the proof', async () => {
    const net = createLoopbackNetwork();
    const rt = await loadNetRuntime();
    const key = await rt.createHostIdentity();
    const heard: Envelope[] = [];
    const H = net.transport('H').join(`cp1-${key.code}`);
    H.onMessage((peer, frame) => {
      const env = JSON.parse(new TextDecoder().decode(frame)) as Envelope;
      heard.push(env);
      if (env.t === 'G.PROBE') void rt.signHostProof(key, peer, env.b.n).then((b) => H.send(encodeEnvelope({ v: 1, t: 'H.PROOF', s: 0, b }), peer));
    });
    const g = guestOn(net, key.code);
    // The pin time is taken at the store transition itself: polling sees it up to one settle step late, which once
    // read 4,975 ms under load.
    let pinnedAt = -1;
    g.client.subscribe(() => {
      if (pinnedAt < 0 && g.client.getSnapshot().conn.stage === 'taking_seat') pinnedAt = Date.now();
    });
    await until(() => g.client.getSnapshot().conn.stage === 'taking_seat');
    await settle(2_600);
    expect(heard.filter((e) => e.t === 'G.HELLO')).toHaveLength(2);
    await until(() => g.client.getSnapshot().conn.stage === 'failed');
    expect(g.client.getSnapshot().conn.error).toBe('E-NET-SEAT-TIMEOUT');
    const failedAt = g.t0 + g.failAt.ms; // the fail transition, also taken from the store
    expect(failedAt - pinnedAt).toBeGreaterThanOrEqual(5_000);
    expect(failedAt - pinnedAt).toBeLessThan(5_200);
    expect(heard.filter((e) => e.t === 'G.HELLO')).toHaveLength(2);
  });

  it('⑤ a code with a letter outside the alphabet throws E-JOIN-CODE-FORMAT before any connection attempt', () => {
    const join = vi.fn();
    const transport: SignalingTransport = { join };
    let err: unknown;
    try {
      createGuestClientWith({ code: 'k7q2m-a9xpO', profile: profileOf('Gil'), deps: testDeps('g') }, transport);
    } catch (e) {
      err = e;
    }
    expect((err as CheckyError).code).toBe('E-JOIN-CODE-FORMAT');
    expect(join).not.toHaveBeenCalled();
  });

  it('join_error_rule as a unit: before the pin all seen must fail; after it only the host counts', () => {
    const r = createJoinErrorRule();
    r.seen('a');
    r.seen('b');
    expect(r.failed('a', null)).toBe(false);
    expect(r.failed('b', null)).toBe(true);
    expect(r.failed('x', 'h')).toBe(false);
    expect(r.failed('h', 'h')).toBe(true);
  });
});

describe('AC-9 host relay registration', () => {
  it('no relay socket within 10 s: failed E-NET-RELAY-REGISTER, the Worker lease is released (W.DISPOSE), no W.ONLINE', async () => {
    const net = createLoopbackNetwork();
    net.setRelays('host', 0, 8);
    let port: ReturnType<typeof createInProcessHostPort> | null = null;
    const posted: string[] = [];
    const rig = friendRig(() => {
      port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
      const post = port.post.bind(port);
      port.post = (m) => {
        posted.push(m.t);
        post(m);
      };
      return port;
    }, (id) => net.transport(id));
    const { client: host } = await rig.host();
    expect(host.getSnapshot().conn.stage).toBe('opening_room');
    await settle(10_100);
    expect(host.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-NET-RELAY-REGISTER' });
    expect(posted).toContain('W.DISPOSE');
    expect(posted).not.toContain('W.ONLINE');
  });
});
