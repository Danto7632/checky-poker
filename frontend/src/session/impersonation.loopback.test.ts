// Story 2-1 AC-3 (MS-R1-4 / SS8-AC1): guest A tries to be the host for guest B — it answers B's probe with a proof
// made with its own key and sends B fake H.VIEW / H.CLOSED / H.NOTICE. B pins only the real host H, plays on, and
// none of A's frames changes B's snapshot.
//
// Both proofs are signed with WebCrypto on the real event loop, so which one reaches B first is a race: the old
// single case assumed A's came first and failed 1 in 4 parallel runs (MS-R1 D-MS1-2). Each order is its own case
// here. B's page holds one sender's frames back until the other proof is settled, and every assertion waits for A to
// have really sent its H.PROOF.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { loadNetRuntime, type SignalingTransport } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const dec = (b: Uint8Array): Envelope => JSON.parse(new TextDecoder().decode(b)) as Envelope;

/** A page whose frames from `peer` wait until release(), then arrive in order; later ones pass at once. */
function holdFrom(inner: SignalingTransport, peer: string): { transport: SignalingTransport; release(): void } {
  let held: [string, Uint8Array][] | null = [];
  const deliver: ((p: string, b: Uint8Array) => void)[] = [];
  const pass = (p: string, b: Uint8Array): void => {
    for (const cb of [...deliver]) cb(p, b);
  };
  return {
    transport: {
      join(roomId) {
        const c = inner.join(roomId);
        c.onMessage((p, b) => (held !== null && p === peer ? void held.push([p, b]) : pass(p, b)));
        return { ...c, onMessage: (cb) => void deliver.push(cb) };
      },
    },
    release() {
      const queue = held ?? [];
      held = null;
      for (const [p, b] of queue) pass(p, b);
    },
  };
}

/** Host H, attacker page A (answers every probe with its own key) and guest B, with `held`'s frames to B held. */
async function room(held: 'host' | 'A') {
  const net = createLoopbackNetwork();
  const gate = holdFrom(net.transport('B'), held);
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => (id === 'B' ? gate.transport : net.transport(id)));
  const { client: host } = await rig.host();
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const code = host.invite().code;
  const rt = await loadNetRuntime();
  const attackerKey = await rt.createHostIdentity();
  // The attacker page is in the room before B.
  const A = net.transport('A').join(`cp1-${code}`);
  A.onMessage((peer, frame) => {
    const env = dec(frame);
    if (env.t !== 'G.PROBE') return;
    void rt.signHostProof(attackerKey, peer, env.b.n).then((b) => A.send(encodeEnvelope({ v: 1, t: 'H.PROOF', s: 0, b }), peer));
  });
  const B = rig.guest(code, { selfId: 'B' });
  const sent = (from: string, to: string): string[] => net.sent.filter((f) => f.from === from && f.to === to).map((f) => dec(f.bytes).t);
  const logged = (c: string): number => B.deps.logged.filter((l) => l.code === c).length;
  const seated = (): boolean => B.client.getSnapshot().conn.stage === 'ready' && B.client.getSnapshot().view !== null;
  return { host, A, B, gate, sent, logged, seated };
}

/** B, pinned on H: A's fake host messages change nothing, B never sent A more than its probe, and B plays on. */
async function fakesIgnored(t: Awaited<ReturnType<typeof room>>): Promise<void> {
  expect(t.sent('B', 'A')).toEqual(['G.PROBE']);
  const before = t.B.client.getSnapshot();
  const dropped = t.logged('E-PROTO-NOT-FROM-HOST');
  const fakes: object[] = [
    { v: 1, t: 'H.VIEW', s: 999, b: { view: before.view } },
    { v: 1, t: 'H.CLOSED', s: 1000, b: { summary: { reason: 'host_closed', voidedHandId: null, handsPlayed: 0, seats: [], settings: before.view!.room.settings } } },
    { v: 1, t: 'H.NOTICE', s: 1001, b: { code: 'N-KICKED', p: {} } },
  ];
  for (const f of fakes) t.A.send(encodeEnvelope(f as Envelope), 'B');
  await settle(200);
  expect(t.B.client.getSnapshot().conn).toEqual(before.conn);
  expect(t.B.client.getSnapshot().closed).toBeNull();
  expect(t.logged('E-PROTO-NOT-FROM-HOST')).toBe(dropped + fakes.length); // each one, before decoding
  await expect(t.host.start()).resolves.toEqual({ ok: true });
  await until(() => t.B.client.getSnapshot().view?.hand != null);
  t.host.dispose();
  t.B.client.dispose();
}

describe('AC-3 impersonation', () => {
  it("A's proof reaches B first: B checks it and rejects it (E-JOIN-HOST-PROOF), then pins the real host only", async () => {
    const t = await room('host');
    // Settled either way: B rejected A's proof, or (a broken check) pinned A and went on to take a seat.
    const pinned = (): boolean => ['taking_seat', 'ready', 'failed'].includes(t.B.client.getSnapshot().conn.stage);
    await until(() => t.logged('E-JOIN-HOST-PROOF') === 1 || pinned(), 10_000);
    expect(t.sent('A', 'B')).toEqual(['H.PROOF']);
    expect(t.logged('E-JOIN-HOST-PROOF')).toBe(1);
    expect(t.B.client.getSnapshot().conn.stage).toBe('connecting_host'); // nothing pinned on the attacker's proof
    t.gate.release(); // now the real host's proof
    await until(t.seated);
    expect(t.logged('E-JOIN-HOST-PROOF')).toBe(1);
    await fakesIgnored(t);
  });

  it("A's proof reaches B after B pinned the real host: dropped before decoding (E-PROTO-NOT-FROM-HOST), never checked", async () => {
    const t = await room('A');
    await until(t.seated);
    await until(() => t.sent('A', 'B').includes('H.PROOF')); // A really answered (D-MS1-2)
    const dropped = t.logged('E-PROTO-NOT-FROM-HOST');
    t.gate.release();
    await settle(50);
    expect(t.logged('E-PROTO-NOT-FROM-HOST')).toBe(dropped + 1);
    expect(t.logged('E-JOIN-HOST-PROOF')).toBe(0);
    await fakesIgnored(t);
  });
});
