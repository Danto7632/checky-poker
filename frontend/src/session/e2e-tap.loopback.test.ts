// Story 5-1 AC-8 (api.config.v1 e2e_tap, 1.0.4-p1 Q2-002, lead R0-L7): the E2E full-capture tap on the Loopback
// network and the in-process dealer Worker. What W6 (SC2, "a guest receives nothing it may not see") relies on:
//   guest     one row per frame net handed over — taken ones with the decoded envelope, dropped ones with the reason
//             (and decoded null when dropped before decoding) — and the tap adds no decodeEnvelope call (D29)
//   host · practice · arena   W.OUT local envelopes only (byteLength / firstByte null), never guest-bound bytes
//   ring      max rows per client, oldest dropped and counted; the default is exactly 10,000
//   refused   a frame the envelope check refuses (guest) or a W.OUT local it refuses (host, practice): decoded null +
//             its code; a frame that still arrives after leave() gets no row (Thomas 5-1 m-2, lead R4-L18)
//   window.__CHECKY_E2E_TAP__   a getter only, a new deep copy per read, ids 'c<n>' in creation order
//   off       tap = true (the dev ring), a tap config/e2e.ts drops, and a build that is not VITE_E2E
// Clients of this file share the page-wide registry, so each test reads only the clients it made (from `base`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEnvelope, type Envelope, type WorkerOutbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { defaults, getE2EHooks } from '@/config';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork, type LoopbackNetwork } from '@/net/loopback';
import { loadNetRuntime, type RoomConnection, type SignalingTransport } from '@/net';
import { ruleBot } from '../../../packages/engine/test/helpers/table';
import { getDevTap } from './dev-tap';
import { createE2ETap, type TapFrame } from './e2e-tap';
import { createArenaClientWith } from './arena';
import { createGuestClientWith } from './guest';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, friendRig, playPassively, profileOf, settle, testDeps, until, type TestDeps } from './testing';
import type { AppConfig } from './types';

const calls = vi.hoisted(() => ({ decodes: 0 }));
vi.mock('@checky/engine/protocol', async (importOriginal) => {
  const real = await importOriginal<typeof import('@checky/engine/protocol')>();
  return {
    ...real,
    decodeEnvelope: (...a: Parameters<typeof real.decodeEnvelope>) => {
      calls.decodes += 1;
      return real.decodeEnvelope(...a);
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.stubEnv('VITE_E2E', 'true');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (window as unknown as Record<string, unknown>).__CHECKY_E2E__;
});

interface TapClient {
  id: string;
  role: string;
  frames: TapFrame[];
  dropped: number;
}
const TAP = '__CHECKY_E2E_TAP__';
const read = (): { clients: TapClient[] } => ((window as unknown as Record<string, unknown>)[TAP] as { clients: TapClient[] } | undefined) ?? { clients: [] };
const count = (): number => read().clients.length;
/** Deps whose E2E hooks carry `tap` (as config/e2e.ts would hand them over after its check). */
const tapped = (name: string, tap: unknown): TestDeps => testDeps(name, { getE2EHooks: () => ({ tap } as never) });
const bytes = (env: object): Uint8Array => encodeEnvelope(env as Envelope);

/**
 * A host port whose Worker -> main listeners the test can also call, as if the Worker had posted `msg` — the only way
 * to hand a client a W.OUT local envelope the real shell would never post (one the envelope check refuses).
 */
function injectable(port: InProcessHostPort): { port: InProcessHostPort; inject(msg: unknown): void } {
  const listeners = new Set<(msg: unknown) => void>();
  return {
    port: {
      ...port,
      onMessage(listener) {
        listeners.add(listener);
        const off = port.onMessage(listener);
        return () => {
          listeners.delete(listener);
          off();
        };
      },
    },
    inject: (msg) => {
      for (const l of [...listeners]) l(msg);
    },
  };
}
/** A W.OUT local whose envelope validateEnvelope refuses with E-PROTO-UNKNOWN-TYPE (a type no direction has). */
const BAD_LOCAL = { t: 'W.OUT', to: 'local', env: { v: 1, t: 'H.BOGUS', s: 1, b: {} } };
const REFUSED_ROW = { byteLength: null, firstByte: null, decoded: null, dropCode: 'E-PROTO-UNKNOWN-TYPE' };

/** Loopback transports that also remember each page's connection, so a test can send as that page. */
function recordingNet(net: LoopbackNetwork) {
  const conns = new Map<string, RoomConnection>();
  const transport = (id: string): SignalingTransport => ({
    join(room) {
      const c = net.transport(id).join(room);
      conns.set(id, c);
      return c;
    },
  });
  return { conns, transport };
}

/**
 * A scripted host page H (it holds the real room key), an attacker page A and one guest 'g': the guest-decode scene
 * of story 2-1 AC-19 ⑤, with every kind of drop. Returns the guest's decode count for the scene.
 */
async function scriptedScene(deps: TestDeps) {
  const net = createLoopbackNetwork();
  const rt = await loadNetRuntime();
  const hostKey = await rt.createHostIdentity();
  const fakeKey = await rt.createHostIdentity();
  const room = `cp1-${hostKey.code}`;
  const heard = { H: [] as Envelope[], A: [] as Envelope[] };
  const listen = (id: 'H' | 'A'): RoomConnection => {
    const c = net.transport(id).join(room);
    c.onMessage((_p, frame) => heard[id].push(JSON.parse(new TextDecoder().decode(frame)) as Envelope));
    return c;
  };
  const H = listen('H');
  const A = listen('A');
  const decodesBefore = calls.decodes;
  const guest = createGuestClientWith({ code: hostKey.code, profile: profileOf('Gina'), deps }, net.transport('g'));
  const probeOf = (id: 'H' | 'A'): string => {
    const p = heard[id].find((e) => e.t === 'G.PROBE');
    return p?.t === 'G.PROBE' ? p.b.n : '';
  };
  await until(() => probeOf('H') !== '' && probeOf('A') !== '');
  const proof = async (key: typeof hostKey, id: 'H' | 'A') => bytes({ v: 1, t: 'H.PROOF', s: 0, b: await rt.signHostProof(key, 'g', probeOf(id)) });
  const notice = (s: number) => bytes({ v: 1, t: 'H.NOTICE', s, b: { code: 'N-PAUSED', p: {} } });

  A.send(notice(1), 'g'); //                      pre-pin, probed: decoded, then dropped NOT-FROM-HOST
  await settle(20);
  A.send(await proof(fakeKey, 'A'), 'g'); //      a proof made with another key: decoded, then E-JOIN-HOST-PROOF
  await settle(50);
  A.send(await proof(fakeKey, 'A'), 'g'); //      its probe is used up: dropped before decoding
  H.send(await proof(hostKey, 'H'), 'g'); //      the real proof: pinned
  await until(() => heard.H.some((e) => e.t === 'G.HELLO'));
  H.send(bytes({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } }), 'g');
  await until(() => guest.getSnapshot().conn.stage === 'ready');
  A.send(notice(5), 'g'); //                      after the pin: dropped before decoding
  H.send(new Uint8Array(65_537).fill(0x7b), 'g'); //   too large: dropped before decoding
  H.send(new Uint8Array([0x00, 0x7b, 0x7d]), 'g'); //  first byte 0x00: malformed
  H.send(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]), 'g'); // not UTF-8: malformed
  H.send(bytes({ v: 1, t: 'H.BOGUS', s: 3, b: {} }), 'g'); // JSON, but the envelope check refuses it: decoded null
  H.send(notice(2), 'g'); //                      taken
  H.send(notice(2), 'g'); //                      a duplicate s: decoded, dropped by ordering (no error code)
  await settle(50);
  const decodes = calls.decodes - decodesBefore;
  const delivered = net.sent.filter((f) => f.to === 'g').length;
  // leave() keeps the transport for LEAVE_GRACE_MS (500 ms) so G.LEAVE goes out: a frame arriving then reaches the
  // receive path of a client that has ended, and gets no row.
  void guest.leave();
  H.send(notice(3), 'g');
  await settle(20);
  const late = net.sent.filter((f) => f.to === 'g').length - delivered;
  guest.dispose();
  return { decodes, delivered, late };
}

describe('AC-8 guest: one row per frame net handed over (scripted host + attacker)', () => {
  it('every frame has a row; taken = decoded + no code; dropped before decoding = decoded null + its code; 0 extra decodes', async () => {
    const off = await scriptedScene(testDeps('g-off')); // the same scene without a tap
    const base = count();
    const on = await scriptedScene(tapped('g-on', {}));
    expect(on.decodes).toBe(off.decodes); // D29: the tap reads what the receive path decoded, it never decodes
    expect(on.delivered).toBe(off.delivered);

    const [g] = read().clients.slice(base);
    expect(g).toMatchObject({ id: `c${base + 1}`, role: 'guest', dropped: 0 });
    const rows = g!.frames;
    expect(rows).toHaveLength(on.delivered); // every frame net handed over, dropped ones included
    const summary = rows.map((r) => [r.dropCode, r.decoded === null ? null : (r.decoded as Envelope).t]);
    expect(summary).toEqual([
      ['E-PROTO-NOT-FROM-HOST', 'H.NOTICE'], // probed attacker, pre-pin: decoded, then dropped
      ['E-JOIN-HOST-PROOF', 'H.PROOF'], //     decoded, then the signature check failed
      ['E-PROTO-NOT-FROM-HOST', null], //      probe used up: never decoded
      [null, 'H.PROOF'], //                    the real proof
      [null, 'H.WELCOME'],
      ['E-PROTO-NOT-FROM-HOST', null], //      after the pin: never decoded
      ['E-PROTO-TOO-LARGE', null],
      ['E-PROTO-MALFORMED', null],
      ['E-PROTO-MALFORMED', null],
      ['E-PROTO-UNKNOWN-TYPE', null], //       decoded as JSON but refused by validateEnvelope: decoded null (§25.4 ①)
      [null, 'H.NOTICE'],
      [null, 'H.NOTICE'], //                   the duplicate: decoded, no error code (ordering drop)
    ]);
    // The frame sent after leave() was handed over, and no row was added for it (rows = frames before it).
    expect(on.late).toBe(1);
    expect(rows.filter((r) => r.dropCode === null).every((r) => r.decoded !== null)).toBe(true);
    const tooLarge = rows.find((r) => r.dropCode === 'E-PROTO-TOO-LARGE')!;
    expect([tooLarge.byteLength, tooLarge.firstByte]).toEqual([65_537, 0x7b]);
    const zero = rows.find((r) => r.dropCode === 'E-PROTO-MALFORMED')!;
    expect([zero.byteLength, zero.firstByte]).toEqual([3, 0x00]);
    expect(rows.every((r) => typeof r.atMs === 'number' && r.byteLength !== null && r.firstByte !== null)).toBe(true);
  });
});

describe('AC-8 friend room: real host + 2 guests + a rogue page, default ring', () => {
  it('guests: rows = frames delivered; host: W.OUT local envelopes only; ids in creation order; dropped 0', async () => {
    const net = createLoopbackNetwork();
    const pages = recordingNet(net);
    const ports: InProcessHostPort[] = [];
    let inject: (msg: unknown) => void = () => undefined;
    const rig = friendRig(() => {
      const p = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('e2e-tap') });
      ports.push(p);
      const w = injectable(p);
      inject = w.inject;
      return w.port;
    }, pages.transport);
    const base = count();
    const { client: host } = await rig.host({ deps: tapped('host', {}) });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    await host.addBot(null, { ...ruleBot('Ada'), label: 'Ada' });
    const code = host.invite().code;
    const g1 = rig.guest(code, { deps: tapped('guest1', {}) });
    await until(() => g1.client.getSnapshot().conn.stage === 'ready');
    const g2 = rig.guest(code, { deps: tapped('guest2', {}) });
    await until(() => g2.client.getSnapshot().conn.stage === 'ready');
    await expect(host.start()).resolves.toEqual({ ok: true });
    await playPassively([host, g1.client, g2.client], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2);

    // A page that is not the host, in the same room, sends to g1; and the pinned host's own page sends junk.
    const rogue = net.transport('x').join(`cp1-${code}`);
    await settle(50);
    rogue.send(bytes({ v: 1, t: 'H.NOTICE', s: 99_999, b: { code: 'N-KICKED', p: {} } }), 'g1');
    pages.conns.get('host')!.send(new Uint8Array(65_537).fill(0x7b), 'g1');
    pages.conns.get('host')!.send(new Uint8Array([0x00]), 'g1');
    await settle(200);

    const mine = read().clients.slice(base);
    expect(mine.map((c) => [c.id, c.role])).toEqual([
      [`c${base + 1}`, 'host'],
      [`c${base + 2}`, 'guest'],
      [`c${base + 3}`, 'guest'],
    ]);
    for (const c of mine) expect(c.dropped).toBe(0);
    const [hostTap, g1Tap, g2Tap] = mine;
    for (const [tap, id] of [[g1Tap!, 'g1'], [g2Tap!, 'g2']] as const) {
      expect(tap.frames).toHaveLength(net.sent.filter((f) => f.to === id).length);
      expect(tap.frames.filter((r) => r.dropCode === null).length).toBeGreaterThan(20);
    }
    expect(g1Tap!.frames.slice(-3).map((r) => [r.dropCode, r.decoded])).toEqual([
      ['E-PROTO-NOT-FROM-HOST', null],
      ['E-PROTO-TOO-LARGE', null],
      ['E-PROTO-MALFORMED', null],
    ]);

    // The host's rows are exactly its W.OUT {to: 'local'} envelopes, in order — never a guest's bytes.
    const outs = ports.flatMap((p) => p.captured.map((x) => x.msg)).filter((m): m is Extract<WorkerOutbound, { t: 'W.OUT' }> => m.t === 'W.OUT');
    const local = outs.filter((m) => m.to === 'local');
    expect(outs.length).toBeGreaterThan(local.length); // guest-bound W.OUT existed and was relayed
    expect(hostTap!.frames.map((r) => (r.decoded as Envelope).s)).toEqual(local.map((m) => (m.to === 'local' ? m.env.s : -1)));
    expect(hostTap!.frames.every((r) => r.byteLength === null && r.firstByte === null && r.dropCode === null)).toBe(true);
    // A W.OUT local the envelope check refuses: one more host row, decoded null + its code.
    inject(BAD_LOCAL);
    const hostAfter = read().clients.slice(base)[0]!.frames;
    expect(hostAfter).toHaveLength(hostTap!.frames.length + 1);
    expect(hostAfter.at(-1)).toMatchObject(REFUSED_ROW);
    // No room code, peer id or rpk names a client.
    const ids = JSON.stringify(mine.map((c) => c.id));
    for (const secret of [code, 'host', 'g1', 'g2']) expect(ids).not.toContain(secret);
    for (const c of [host, g1.client, g2.client]) c.dispose();
  }, 120_000);
});

function localRig(seed: string, wrap: (p: InProcessHostPort) => InProcessHostPort = (p) => p) {
  const shared = createSharedHost(() => wrap(createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng(seed) })));
  const practice = (deps: TestDeps) =>
    createPracticeClientWith({ settings: { ...FRIEND_SETTINGS, seatCount: 3, turnSeconds: null }, bots: [ruleBot('A'), ruleBot('B')], profile: profileOf('Mina'), deps }, (r) => shared.acquire(r));
  const arena = (deps: TestDeps) => createArenaClientWith({ settings: FRIEND_SETTINGS, bots: [ruleBot('A'), ruleBot('B'), ruleBot('C')], deps }, (r) => shared.acquire(r));
  return { practice, arena };
}

describe('AC-8 practice and arena: W.OUT local only; the ring; the room boundary', () => {
  it('practice then arena on one Worker: roles, local envelopes only, and each new room starts at s = 1', async () => {
    const r = localRig('e2e-local');
    const base = count();
    const p = r.practice(tapped('p', {}));
    await until(() => p.getSnapshot().view !== null);
    await settle(3_000);
    await p.leave();
    const a = r.arena(tapped('a', {}));
    await until(() => a.getSnapshot().view !== null);
    await settle(3_000);
    await a.leave();
    const [pt, at] = read().clients.slice(base);
    expect([pt!.role, at!.role]).toEqual(['practice', 'arena']);
    for (const t of [pt!, at!]) {
      expect(t.frames.length).toBeGreaterThan(1);
      expect(t.frames.every((f) => f.byteLength === null && f.firstByte === null && f.dropCode === null && f.decoded !== null)).toBe(true);
      expect((t.frames[0]!.decoded as Envelope).s).toBe(1); // the arena's count starts again: no carry-over between rooms
    }
    expect((pt!.frames.at(-1)!.decoded as Envelope).t).toBe('H.CLOSED');
  });

  it('practice: a W.OUT local the envelope check refuses is one row with decoded null and its code', async () => {
    let inject: (msg: unknown) => void = () => undefined;
    const r = localRig('e2e-bad-local', (p) => {
      const w = injectable(p);
      inject = w.inject;
      return w.port;
    });
    const base = count();
    const p = r.practice(tapped('bad-local', {}));
    await until(() => p.getSnapshot().view !== null);
    const before = read().clients.slice(base)[0]!.frames.length;
    inject(BAD_LOCAL);
    const rows = read().clients.slice(base)[0]!.frames;
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject(REFUSED_ROW);
    expect(rows.filter((f) => f.dropCode !== null)).toHaveLength(1);
    p.dispose();
  });

  it('the default ring (tap {}) is exactly 10,000 rows: 10,000 are all kept, the 10,001st drops the oldest', () => {
    const config: AppConfig = { defaults, APP_VERSION: 't', debugLog: () => undefined, getE2EHooks: () => ({ tap: {} }) as never };
    const base = count();
    const tap = createE2ETap('practice', config)!;
    const env = (s: number): Envelope => ({ v: 1, t: 'H.NOTICE', s, b: { code: 'N-PAUSED', p: {} } }) as Envelope;
    for (let s = 1; s <= 10_000; s += 1) tap.local(env(s));
    const full = read().clients.slice(base)[0]!;
    expect([full.frames.length, full.dropped]).toEqual([10_000, 0]);
    tap.local(env(10_001));
    const over = read().clients.slice(base)[0]!;
    expect([over.frames.length, over.dropped]).toEqual([10_000, 1]);
    expect([(over.frames[0]!.decoded as Envelope).s, (over.frames.at(-1)!.decoded as Envelope).s]).toEqual([2, 10_001]);
  });

  it('max 50: the newest 50 rows stay, older ones are dropped and counted', async () => {
    const r = localRig('e2e-ring');
    const base = count();
    const deps = tapped('ring', { max: 50 });
    const p = r.practice(deps);
    await until(() => p.getSnapshot().view !== null);
    await playPassively([p], () => (p.getSnapshot().view?.room.handsPlayed ?? 0) >= 4);
    const [t] = read().clients.slice(base);
    expect(t!.frames).toHaveLength(50);
    expect(t!.dropped).toBeGreaterThan(0);
    const s = t!.frames.map((f) => (f.decoded as Envelope).s);
    expect(s[0]).toBe(t!.dropped + 1); // exactly the oldest ones went: local envelopes count 1, 2, 3, … per room
    expect(s).toEqual(Array.from({ length: 50 }, (_, i) => t!.dropped + 1 + i));
    p.dispose();
  });
});

describe('AC-8 window.__CHECKY_E2E_TAP__', () => {
  it('a getter only (an assignment is ignored), and every read is a new deep copy', async () => {
    const r = localRig('e2e-getter');
    const p = r.practice(tapped('getter', {}));
    await until(() => p.getSnapshot().view !== null);
    const desc = Object.getOwnPropertyDescriptor(window, TAP)!;
    expect(desc.get).toBeTypeOf('function');
    expect(desc.set).toBeUndefined();
    const first = read();
    expect(Reflect.set(window, TAP, { clients: [] })).toBe(false);
    const second = read();
    expect(second).not.toBe(first);
    expect(second.clients.length).toBe(first.clients.length);
    const mine = first.clients.at(-1)!;
    expect(second.clients.at(-1)!.frames).not.toBe(mine.frames);
    expect(second.clients.at(-1)!.frames[0]!.decoded).not.toBe(mine.frames[0]!.decoded);
    (mine.frames[0]!.decoded as { t: string }).t = 'tampered';
    mine.frames.length = 0;
    expect((read().clients.at(-1)!.frames[0]!.decoded as Envelope).t).not.toBe('tampered');
    p.dispose();
  });
});

describe('AC-8 off', () => {
  // An E2E build is not the dev server: with DEV true (vitest's default) the dev ring would be on whatever tap says.
  beforeEach(() => vi.stubEnv('DEV', false));
  const config = (tap: unknown): AppConfig => ({ defaults, APP_VERSION: 't', debugLog: () => undefined, getE2EHooks: () => (tap === undefined ? null : ({ tap } as never)) });

  // The dev ring belongs to friend-room clients (host and guest), so these use a guest that never finds a host.
  const lonelyGuest = async (deps: TestDeps) => {
    const rt = await loadNetRuntime();
    const { code } = await rt.createHostIdentity();
    return createGuestClientWith({ code, profile: profileOf('Gina'), deps }, createLoopbackNetwork().transport('g'));
  };

  it('tap = true is the dev ring of 20 (2-1), not the full capture: no tap client', async () => {
    const base = count();
    const g = await lonelyGuest(tapped('dev', true));
    expect(count()).toBe(base);
    expect(getDevTap(g)).not.toBeNull();
    g.dispose();
  });

  it.each([
    ['max 0', { max: 0 }],
    ['an unknown key next to max', { max: 3, x: 1 }],
    ['max not an integer', { max: 2.5 }],
    ['max a string', { max: '10' }],
  ])('a tap config/e2e.ts drops (%s): neither the full capture nor the dev ring', async (_name, tap) => {
    (window as unknown as Record<string, unknown>).__CHECKY_E2E__ = { tap };
    expect(getE2EHooks()?.tap).toBeUndefined();
    const r = localRig('e2e-sanitized');
    const base = count();
    const p = r.practice(testDeps('sanitized', { getE2EHooks }));
    await until(() => p.getSnapshot().view !== null);
    const g = await lonelyGuest(testDeps('sanitized-guest', { getE2EHooks }));
    expect(count()).toBe(base);
    expect(getDevTap(g)).toBeNull();
    p.dispose();
    g.dispose();
  });

  it('{} through config/e2e.ts is on with the default ring', async () => {
    (window as unknown as Record<string, unknown>).__CHECKY_E2E__ = { tap: {} };
    const r = localRig('e2e-default');
    const base = count();
    const p = r.practice(testDeps('default', { getE2EHooks }));
    await until(() => p.getSnapshot().view !== null);
    expect(count()).toBe(base + 1);
    p.dispose();
  });

  it('a build that is not VITE_E2E: no tap, whatever the hooks say', () => {
    vi.stubEnv('VITE_E2E', 'false');
    expect(createE2ETap('guest', config({}))).toBeNull();
    expect(createE2ETap('host', config({ max: 5 }))).toBeNull();
    vi.stubEnv('VITE_E2E', 'true');
    expect(createE2ETap('practice', config(undefined))).toBeNull(); // no hooks at all
    expect(createE2ETap('practice', config(false))).toBeNull();
  });
});
