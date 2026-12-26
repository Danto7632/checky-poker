// Story 2-1 AC-17 (protocol.p2p.v1 limits, exceptions 2.5): what the host's main thread does with an abusive guest
// connection before anything reaches the Worker — oversize frames, floods, malformed frames, probe storms.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, encodeEnvelope, type Envelope, type WorkerInbound } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const enc = (env: object): Uint8Array => encodeEnvelope(env as Envelope);

/** A host with a raw guest page 'x' seated; `posted` = every message the host main thread posted to the Worker. */
async function seatedRaw() {
  const net = createLoopbackNetwork();
  const posted: WorkerInbound[] = [];
  const spawn = () => {
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
    const post = port.post.bind(port);
    port.post = (m) => {
      posted.push(m);
      post(m);
    };
    return port;
  };
  const rig = friendRig(spawn, (id) => net.transport(id));
  const { client: host, deps } = await rig.host();
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const x = net.transport('x').join(`cp1-${host.invite().code}`);
  const heard: Envelope[] = [];
  x.onMessage((_p, f) => heard.push(JSON.parse(new TextDecoder().decode(f)) as Envelope));
  await settle(50);
  x.send(enc({ v: 1, t: 'G.HELLO', s: 1, b: { proto: PROTOCOL_VERSION, rpk: 'raw-guest-rpk-00000000', nick: 'Raw', avatarSeed: 1, lang: 'en' } }), 'host');
  await until(() => heard.some((e) => e.t === 'H.WELCOME'));
  x.send(enc({ v: 1, t: 'G.TAKE_SEAT', s: 2, b: { seat: 1, entry: 'now' } }), 'host');
  await until(() => (host.getSnapshot().view?.seats ?? []).some((s) => s.occupant?.name === 'Raw'));
  const seatOfRaw = () => host.getSnapshot().view!.seats.find((s) => s.occupant?.name === 'Raw')!;
  const peerInFromX = () => posted.filter((m) => m.t === 'W.PEER_IN' && m.conn === 'x').length;
  return { net, host, deps, x, heard, seatOfRaw, peerInFromX };
}

describe('AC-17 host-side limits', () => {
  it('65,537 B: dropped before decoding (E-PROTO-TOO-LARGE), the Worker never sees it', async () => {
    const t = await seatedRaw();
    const before = t.host.getSnapshot();
    t.x.send(new Uint8Array(65_537).fill(0x20), 'host');
    await settle(50);
    expect(t.deps.logged.map((l) => l.code)).toContain('E-PROTO-TOO-LARGE');
    expect(t.host.getSnapshot().view).toBe(before.view);
  });

  // "Ignored" is told apart from the 5 s guest-silence path (which also ends in W.PEER_GONE) in two ways: the seat is
  // disconnected at once, while the conn is still sending, and it stays so while the conn keeps sending legal G.HB at
  // 1/s afterwards — none of which reaches the Worker (review R1 m1).
  async function keepsSendingLegalFrames(t: Awaited<ReturnType<typeof seatedRaw>>, from: number): Promise<void> {
    const forwarded = t.peerInFromX();
    for (let i = 0; i < 8; i += 1) {
      t.x.send(enc({ v: 1, t: 'G.HB', s: from + i, b: {} }), 'host');
      await settle(1_000, 250);
      expect(t.seatOfRaw().occupant!.connected).toBe(false);
    }
    expect(t.peerInFromX()).toBe(forwarded);
  }

  it('21 frames a second: the excess is dropped (E-PROTO-RATE); kept up for 30 s, the conn is ignored and its seat disconnected', async () => {
    const t = await seatedRaw();
    let s = 3;
    for (let sec = 0; sec < 31; sec += 1) {
      for (let i = 0; i < 21; i += 1) t.x.send(enc({ v: 1, t: 'G.HB', s: (s += 1), b: {} }), 'host');
      await settle(sec === 30 ? 100 : 1_000, 100);
      if (sec === 0) expect(t.deps.logged.map((l) => l.code)).toContain('E-PROTO-RATE');
      if (sec < 29) expect(t.seatOfRaw().occupant!.connected).toBe(true); // 20 a second still get through
    }
    // 100 ms after the frame that crossed 30 s: far inside the 5 s silence window of a conn that is still sending.
    expect(t.seatOfRaw().occupant!.connected).toBe(false);
    await keepsSendingLegalFrames(t, s + 1);
  }, 60_000);

  it('the 21st malformed frame within 10 s ignores the conn (W.PEER_GONE)', async () => {
    const t = await seatedRaw();
    // Spread over ~8 s (under the 20/s rate limit, which would otherwise drop frames before they are decoded).
    for (let i = 0; i < 20; i += 1) {
      t.x.send(new Uint8Array([0x7b, 0x21, 0x7d]), 'host');
      await settle(400, 100);
    }
    expect(t.seatOfRaw().occupant!.connected).toBe(true);
    t.x.send(new Uint8Array([0x7b, 0x21, 0x7d]), 'host');
    await settle(100);
    expect(t.seatOfRaw().occupant!.connected).toBe(false); // at once: the last frame was 100 ms ago
    expect(t.deps.logged.filter((l) => l.code === 'E-PROTO-MALFORMED').length).toBeGreaterThanOrEqual(21);
    await keepsSendingLegalFrames(t, 100);
  });

  it('G.PROBE six times in one second: at most five H.PROOF answers', async () => {
    const t = await seatedRaw();
    for (let i = 0; i < 6; i += 1) t.x.send(enc({ v: 1, t: 'G.PROBE', s: 0, b: { n: `nonce${i}AAAAAAAAAAAAAAA` } }), 'host');
    await settle(200);
    expect(t.heard.filter((e) => e.t === 'H.PROOF')).toHaveLength(5);
    expect(t.heard.filter((e) => e.t === 'H.PROOF').every((e) => e.s === 0)).toBe(true);
  });
});
