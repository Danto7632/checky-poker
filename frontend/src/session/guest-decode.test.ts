// Story 2-1 AC-19 ⑤ + AC-3 counts + AC-5 hostTab (F-JN-03) + T2-011: the guest receive path, driven by a scripted
// host page H (holding the real room key) and an attacker page A on the Loopback network. Labels (a-1) (a-2) (b) (c)
// (d) (e) are the story's AC-19 ⑤ sub-items in order (its Korean-letter labels).
//   before the pin   a probed peer's frame is decoded; only an H.PROOF with s = 0 is checked, one per probe
//   after the pin    a non-host frame is dropped BEFORE decoding; the host's: size -> decode -> validate -> apply
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { projectView } from '@checky/engine/projection';
import { createTable } from '@checky/engine/table';
import { createLoopbackNetwork } from '@/net/loopback';
import { loadNetRuntime, type RoomConnection } from '@/net';
import { createFakeClient } from './fake';
import { createGuestClientWith } from './guest';
import { profileOf, settle, testDeps, until } from './testing';

const calls = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('@checky/engine/protocol', async (importOriginal) => {
  const real = await importOriginal<typeof import('@checky/engine/protocol')>();
  return {
    ...real,
    decodeEnvelope: (...a: Parameters<typeof real.decodeEnvelope>) => {
      calls.order.push('decode');
      return real.decodeEnvelope(...a);
    },
    validateEnvelope: (...a: Parameters<typeof real.validateEnvelope>) => {
      calls.order.push(`validate:${a[1]}`);
      return real.validateEnvelope(...a);
    },
  };
});
vi.mock('./client-store', async (importOriginal) => {
  const real = await importOriginal<typeof import('./client-store')>();
  return {
    ...real,
    createClientStore: (...a: Parameters<typeof real.createClientStore>) => {
      const store = real.createClientStore(...a);
      return {
        ...store,
        applyEnvelope: (env: Envelope) => {
          calls.order.push(`apply:${env.t}`);
          return store.applyEnvelope(env);
        },
      };
    },
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  calls.order = [];
});
afterEach(() => vi.useRealTimers());

const decodes = (): number => calls.order.filter((c) => c === 'decode').length;
const bytes = (env: object): Uint8Array => encodeEnvelope(env as Envelope);

async function scene() {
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
  const deps = testDeps('guest');
  const guest = createGuestClientWith({ code: hostKey.code, profile: profileOf('Gina'), deps }, net.transport('g'));
  const probeOf = (id: 'H' | 'A'): string => {
    const p = heard[id].find((e) => e.t === 'G.PROBE');
    return p?.t === 'G.PROBE' ? p.b.n : '';
  };
  await until(() => probeOf('H') !== '' && probeOf('A') !== '');
  const proof = async (key: typeof hostKey, id: 'H' | 'A') => bytes({ v: 1, t: 'H.PROOF', s: 0, b: await rt.signHostProof(key, 'g', probeOf(id)) });
  return { net, rt, hostKey, fakeKey, H, A, heard, deps, guest, proof };
}

describe('AC-19 ⑤ / AC-3 guest receive path', () => {
  it('before the pin: a probed peer is decoded once per frame and only H.PROOF counts; after the pin its frames are never decoded; the guest stays clean', async () => {
    const s = await scene();
    const viewBytes = bytes({ v: 1, t: 'H.NOTICE', s: 1, b: { code: 'N-PAUSED', p: {} } });
    let d = decodes();
    s.A.send(viewBytes, 'g'); // (a-2) the probed attacker's non-proof frame: decoded, dropped NOT-FROM-HOST
    await settle(50);
    expect(decodes()).toBe(d + 1);
    expect(s.deps.logged.map((l) => l.code)).toContain('E-PROTO-NOT-FROM-HOST');
    d = decodes();
    s.A.send(await s.proof(s.fakeKey, 'A'), 'g'); // a proof made with another key
    await settle(50);
    expect(decodes()).toBe(d + 1);
    expect(s.deps.logged.map((l) => l.code)).toContain('E-JOIN-HOST-PROOF');
    d = decodes();
    s.A.send(await s.proof(s.fakeKey, 'A'), 'g'); // its probe is used up: not decoded any more
    await settle(50);
    expect(decodes()).toBe(d);

    s.H.send(await s.proof(s.hostKey, 'H'), 'g');
    await until(() => s.heard.H.some((e) => e.t === 'G.HELLO'));
    expect(s.guest.getSnapshot().conn.stage).toBe('taking_seat');
    expect(s.heard.A.filter((e) => e.t !== 'G.PROBE')).toEqual([]); // nothing but the probe ever went to A

    // (a-1) after the pin: the attacker's frames are dropped before decoding, whatever they claim to be.
    const before = s.guest.getSnapshot();
    d = decodes();
    for (const env of [
      { v: 1, t: 'H.CLOSED', s: 50, b: { summary: { reason: 'host_closed', voidedHandId: null, handsPlayed: 0, seats: [], settings: { seatCount: 2, sb: 50, bb: 100, startStack: 1, turnSeconds: 30, liveEquity: false, botChatter: false } } } },
      { v: 1, t: 'H.NOTICE', s: 51, b: { code: 'N-KICKED', p: {} } },
      { v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } },
    ]) s.A.send(bytes(env), 'g');
    await settle(50);
    expect(decodes()).toBe(d);
    expect(s.guest.getSnapshot()).toBe(before);
    s.guest.dispose();
  });

  it('pinned host: (b) 65,537 B dropped before decoding, (c) first byte 0x00 and (d) bad UTF-8 are E-PROTO-MALFORMED, (e) a good H.VIEW goes decode -> validate(to_guest) -> apply', async () => {
    const s = await scene();
    s.H.send(await s.proof(s.hostKey, 'H'), 'g');
    await until(() => s.heard.H.some((e) => e.t === 'G.HELLO'));
    s.H.send(bytes({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } }), 'g');
    await until(() => s.guest.getSnapshot().conn.stage === 'ready');
    let d = decodes();
    s.H.send(new Uint8Array(65_537).fill(0x7b), 'g');
    await settle(20);
    expect(decodes()).toBe(d);
    expect(s.deps.logged.map((l) => l.code)).toContain('E-PROTO-TOO-LARGE');
    const logged = s.deps.logged.length;
    s.H.send(new Uint8Array([0x00, 0x7b, 0x7d]), 'g');
    s.H.send(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]), 'g');
    await settle(20);
    expect(s.deps.logged.slice(logged).map((l) => l.code)).toEqual(['E-PROTO-MALFORMED', 'E-PROTO-MALFORMED']);
    calls.order = [];
    const t = createTable(
      { kind: 'friend', transport: 'p2p', settings: { seatCount: 2, sb: 50, bb: 100, startStack: 1000, turnSeconds: 30, liveEquity: false, botChatter: false }, lang: 'en', nextHandDelayMs: 5000, nextHandDelayWithRevealMs: 8000, maxTimeoutStrikes: 3, hostReconnectWaitMs: 30000, botThinkMs: [800, 1500], llmDecisionTimeoutMs: 10000, chatMaxLen: 200, chatPerSec: 1, botChatMaxLen: 120, thoughtMaxLen: 200, botChatTail: 10 },
      { rpk: 'h', nick: 'Host', avatarSeed: 1, lang: 'en' },
    );
    s.H.send(bytes({ v: 1, t: 'H.VIEW', s: 2, b: { view: projectView(t, { kind: 'waiting', conn: 'g' }) } }), 'g');
    await settle(20);
    expect(calls.order).toEqual(['decode', 'validate:to_guest', 'apply:H.VIEW']);
    expect(s.guest.getSnapshot().view?.room.kind).toBe('friend');
    d = decodes();
    s.H.send(bytes({ v: 1, t: 'H.NOTICE', s: 2, b: { code: 'N-PAUSED', p: {} } }), 'g'); // s not above the last: dropped after decode
    await settle(20);
    expect(decodes()).toBe(d + 1);
    expect(s.guest.getSnapshot().notices).toEqual([]);
    s.guest.dispose();
  });
});

describe('AC-5 hostTab (F-JN-03) and T2-011 H.REJECT s = 1', () => {
  it('H.REJECT{E-JOIN-OTHER-TAB, s:1} right after the pin -> failed, E-JOIN-OTHER-TAB, hostTab true; cp.session.v1 cleared', async () => {
    const s = await scene();
    s.H.send(await s.proof(s.hostKey, 'H'), 'g');
    await until(() => s.heard.H.some((e) => e.t === 'G.HELLO'));
    expect(sessionStorage.getItem('cp.session.v1')).toContain(s.hostKey.code);
    s.H.send(bytes({ v: 1, t: 'H.REJECT', s: 1, b: { code: 'E-JOIN-OTHER-TAB', hostProto: '1.0' } }), 'g');
    await settle(20);
    expect(s.guest.getSnapshot().conn).toEqual({ stage: 'failed', error: 'E-JOIN-OTHER-TAB', hostLost: null, reconnecting: false, hostTab: true });
    expect(sessionStorage.getItem('cp.session.v1')).toBeNull();
  });

  it('N-OTHER-TAB (my seat taken by my other tab) -> failed E-JOIN-OTHER-TAB with hostTab false; other rejects -> hostTab false', async () => {
    const s = await scene();
    s.H.send(await s.proof(s.hostKey, 'H'), 'g');
    await until(() => s.heard.H.some((e) => e.t === 'G.HELLO'));
    s.H.send(bytes({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } }), 'g');
    s.H.send(bytes({ v: 1, t: 'H.NOTICE', s: 2, b: { code: 'N-OTHER-TAB', p: {} } }), 'g');
    await settle(20);
    expect(s.guest.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-JOIN-OTHER-TAB', hostTab: false });
    const t = await scene();
    t.H.send(await t.proof(t.hostKey, 'H'), 'g');
    await until(() => t.heard.H.some((e) => e.t === 'G.HELLO'));
    t.H.send(bytes({ v: 1, t: 'H.REJECT', s: 1, b: { code: 'E-JOIN-LOCKED', hostProto: '1.0' } }), 'g');
    await settle(20);
    expect(t.guest.getSnapshot().conn).toMatchObject({ stage: 'failed', error: 'E-JOIN-LOCKED', hostTab: false });
  });

  it("the fake 'other-tab-host' scenario carries hostTab true (2-3 R-05 other_tab_host)", () => {
    expect(createFakeClient('other-tab-host').getSnapshot().conn.hostTab).toBe(true);
  });
});
