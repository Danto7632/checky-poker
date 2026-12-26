// Story 2-1 AC-4 (session side — protocol.p2p.v1 ordering and ack_rules): reversed / duplicated / missing host
// sequence numbers, G.RESYNC on H.HB.vs (at most one per 2 s), and act()'s one resend then E-ACT-STALE.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { projectView } from '@checky/engine/projection';
import { createTable, reduceTable } from '@checky/engine/table';
import { createSeededRng } from '@checky/engine/util';
import { loadNetRuntime } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { createGuestClientWith } from './guest';
import { profileOf, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const CONFIG = { kind: 'friend', transport: 'p2p', settings: { seatCount: 2, sb: 50, bb: 100, startStack: 1000, turnSeconds: 30, liveEquity: false, botChatter: false }, lang: 'en', nextHandDelayMs: 5000, nextHandDelayWithRevealMs: 8000, maxTimeoutStrikes: 3, hostReconnectWaitMs: 30000, botThinkMs: [800, 1500], llmDecisionTimeoutMs: 10000, chatMaxLen: 200, chatPerSec: 1, botChatMaxLen: 120, thoughtMaxLen: 200, botChatTail: 10 } as const;

/** A scripted host page holding the real key, a real table it advances by hand, and a seated guest 'g' (seat 1). */
async function scripted() {
  const net = createLoopbackNetwork();
  const rt = await loadNetRuntime();
  const key = await rt.createHostIdentity();
  const H = net.transport('H').join(`cp1-${key.code}`);
  const heard: Envelope[] = [];
  H.onMessage((peer, frame) => {
    const env = JSON.parse(new TextDecoder().decode(frame)) as Envelope;
    heard.push(env);
    if (env.t === 'G.PROBE') void rt.signHostProof(key, peer, env.b.n).then((b) => H.send(encodeEnvelope({ v: 1, t: 'H.PROOF', s: 0, b }), peer));
  });
  const ctx = { rng: createSeededRng('order'), clock: { nowMs: () => Date.now() } };
  let table = reduceTable(createTable(CONFIG, { rpk: 'h', nick: 'Host', avatarSeed: 1, lang: 'en' }), { t: 'ONLINE', online: true }, ctx).table;
  table = reduceTable(table, { t: 'PEER_HELLO', conn: 'g', hello: { proto: PROTOCOL_VERSION, rpk: 'g', nick: 'Gus', avatarSeed: 2, lang: 'en' } }, ctx).table;
  table = reduceTable(table, { t: 'PEER_MSG', conn: 'g', env: { v: 1, t: 'G.TAKE_SEAT', s: 2, b: { seat: 1, entry: 'now' } } }, ctx).table;
  const view = () => projectView(table, { kind: 'seat', seat: 1 });
  const send = (env: object) => H.send(encodeEnvelope(env as Envelope), 'g');
  const g = createGuestClientWith({ code: key.code, profile: profileOf('Gus'), deps: testDeps('g') }, net.transport('g'));
  await until(() => heard.some((e) => e.t === 'G.HELLO'));
  send({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: false } });
  return {
    g,
    heard,
    send,
    view,
    advance: (cmd: Parameters<typeof reduceTable>[1]) => (table = reduceTable(table, cmd, ctx).table),
    table: () => table,
  };
}

describe('AC-4 ordering and resends (guest)', () => {
  it('s reversed / duplicated is dropped; a gap is accepted (every H.VIEW is a full snapshot)', async () => {
    const t = await scripted();
    t.send({ v: 1, t: 'H.VIEW', s: 5, b: { view: t.view() } });
    await settle(20);
    const at5 = t.g.getSnapshot().view;
    expect(at5).not.toBeNull();
    t.advance({ t: 'HOST_CMD', cmd: { t: 'LOCK', on: true } });
    t.send({ v: 1, t: 'H.VIEW', s: 4, b: { view: t.view() } }); // older
    t.send({ v: 1, t: 'H.VIEW', s: 5, b: { view: t.view() } }); // duplicate
    await settle(20);
    expect(t.g.getSnapshot().view).toBe(at5);
    t.send({ v: 1, t: 'H.VIEW', s: 9, b: { view: t.view() } }); // 6..8 lost
    await settle(20);
    expect(t.g.getSnapshot().view!.room.locked).toBe(true);
  });

  it('H.HB.vs above my last view s -> G.RESYNC{last}, at most once per 2 s', async () => {
    const t = await scripted();
    t.send({ v: 1, t: 'H.VIEW', s: 2, b: { view: t.view() } });
    await settle(20);
    for (let s = 3; s <= 6; s += 1) t.send({ v: 1, t: 'H.HB', s, b: { vs: 10 } });
    await settle(20);
    expect(t.heard.filter((e) => e.t === 'G.RESYNC')).toEqual([expect.objectContaining({ b: { last: 2 } })]);
    await settle(2_000);
    t.send({ v: 1, t: 'H.HB', s: 7, b: { vs: 10 } });
    await settle(20);
    expect(t.heard.filter((e) => e.t === 'G.RESYNC')).toHaveLength(2);
    t.send({ v: 1, t: 'H.HB', s: 8, b: { vs: 2 } });
    await settle(2_100);
    t.send({ v: 1, t: 'H.HB', s: 9, b: { vs: 2 } });
    await settle(20);
    expect(t.heard.filter((e) => e.t === 'G.RESYNC')).toHaveLength(2); // vs = my last view: nothing missed
  });

  it('after a sequence reset (H.WELCOME s = 1 again) H.HB.vs counts from the new welcome: a lost first view -> G.RESYNC{last: 0} (review R1 m2)', async () => {
    const t = await scripted();
    for (let s = 2; s <= 30; s += 1) t.send({ v: 1, t: 'H.VIEW', s, b: { view: t.view() } }); // my last view s = 30
    await settle(20);
    t.send({ v: 1, t: 'H.WELCOME', s: 1, b: { seat: 1, status: 'ACTIVE', reconnected: true } }); // re-admitted: count restarts
    // s = 2 (the full view after the welcome) is lost; the heartbeat says the last view sent to me is s = 2.
    t.send({ v: 1, t: 'H.HB', s: 3, b: { vs: 2 } });
    await settle(20);
    expect(t.heard.filter((e) => e.t === 'G.RESYNC')).toEqual([expect.objectContaining({ b: { last: 0 } })]);
  });

  it("act(): no answer -> the same envelope (same s) once more at 2 s, then E-ACT-STALE at 4 s; an answer H.ACK{c} resolves ok", async () => {
    const t = await scripted();
    t.advance({ t: 'HOST_CMD', cmd: { t: 'START' } });
    t.send({ v: 1, t: 'H.VIEW', s: 2, b: { view: t.view() } });
    await settle(20);
    const legal = t.g.getSnapshot().view!.me.legal;
    if (legal === null) {
      t.advance({ t: 'HOST_CMD', cmd: { t: 'ACT', handId: t.table().hand!.handId, turnSeq: t.table().hand!.turnSeq, action: { seat: 0, type: 'call' } } });
      t.send({ v: 1, t: 'H.VIEW', s: 3, b: { view: t.view() } });
      await settle(20);
    }
    const p = t.g.act({ seat: 1, type: t.g.getSnapshot().view!.me.legal!.check ? 'check' : 'call' });
    // Heartbeats keep the host "alive" for the guest (3.5 s of silence would be host_lost and settle everything).
    const hb = (s: number) => t.send({ v: 1, t: 'H.HB', s, b: { vs: 0 } });
    await settle(1_500);
    hb(4);
    await settle(400);
    const acts = () => t.heard.filter((e) => e.t === 'G.ACT');
    expect(acts()).toHaveLength(1);
    await settle(200);
    expect(acts()).toHaveLength(2);
    expect(acts()[1]!.s).toBe(acts()[0]!.s);
    hb(5);
    await settle(1_500);
    hb(6);
    await settle(500);
    await expect(p).resolves.toEqual({ ok: false, code: 'E-ACT-STALE' });
    expect(t.g.getSnapshot().conn.stage).toBe('ready');
    const q = t.g.act({ seat: 1, type: 'fold' });
    await settle(20);
    t.send({ v: 1, t: 'H.ACK', s: 10, b: { c: acts().at(-1)!.s } });
    await expect(q).resolves.toEqual({ ok: true });
  });

  it('a view whose turn moved on before my act was answered -> E-ACT-STALE at once', async () => {
    const t = await scripted();
    t.advance({ t: 'HOST_CMD', cmd: { t: 'START' } });
    t.send({ v: 1, t: 'H.VIEW', s: 2, b: { view: t.view() } });
    await settle(20);
    const p = t.g.act({ seat: 1, type: 'fold' });
    t.advance({ t: 'HOST_CMD', cmd: { t: 'CLOSE', mode: 'now' } }); // the hand is gone
    t.send({ v: 1, t: 'H.VIEW', s: 3, b: { view: t.view() } });
    await settle(20);
    await expect(p).resolves.toEqual({ ok: false, code: 'E-ACT-STALE' });
  });
});
