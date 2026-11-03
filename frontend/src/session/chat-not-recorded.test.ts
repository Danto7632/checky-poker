// Story 2-1 AC-11 (session side, US25, SS17 rules 1/2/5/6, N14): a guest's chat reaches everyone, chat() resolves
// on H.ACK{c}, rejects with the host's code, gives up after 2 s without resending — and no saved record on any device
// holds a chat line.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, playPassively, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const XSS = '<img src=x onerror=alert(1)>';

describe('AC-11 chat over the wire, never recorded', () => {
  it('ok / too long / rate / no answer (no resend), lines on every screen, 0 chat in records', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
    const { client: host, deps: hostDeps } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    const text = `${XSS} gl hf`;
    /** Answers come over the (fake-timed) wire: let time run, then read the Ack. */
    const ack = async (p: Promise<unknown>, ms = 100) => {
      await settle(ms);
      return p;
    };
    await expect(ack(g.client.chat(text))).resolves.toEqual({ ok: true });
    for (const c of [host, g.client]) expect(c.getSnapshot().chat.filter((l) => l.kind === 'human').map((l) => l.text)).toEqual([text]);
    await expect(ack(g.client.chat('x'.repeat(201)))).resolves.toEqual({ ok: false, code: 'E-CHAT-TOO-LONG' });
    await expect(ack(g.client.chat('again'))).resolves.toEqual({ ok: false, code: 'E-CHAT-RATE' });
    await settle(1_000);
    await expect(ack(host.chat('host here'))).resolves.toEqual({ ok: true });
    // No answer within 2 s (the host stops hearing me): E-ACT-STALE, sent once only.
    await settle(1_000);
    net.dropNext('g', 'host', 1);
    const sentBefore = net.sent.filter((f) => f.from === 'g').length;
    await expect(ack(g.client.chat('lost'), 2_100)).resolves.toEqual({ ok: false, code: 'E-ACT-STALE' });
    const chatFrames = net.sent.filter((f) => f.from === 'g').slice(sentBefore).filter((f) => new TextDecoder().decode(f.bytes).includes('"G.CHAT"'));
    expect(chatFrames).toHaveLength(1);
    await ack(host.start());
    await playPassively([host, g.client], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2);
    await settle(100);
    const records = [...hostDeps.hands.saved, ...g.deps.hands.saved];
    expect(records.length).toBeGreaterThanOrEqual(4);
    for (const r of records) {
      expect(r.botChat).toEqual([]);
      const json = JSON.stringify(r);
      for (const t of [text, 'host here', 'joined']) expect(json.includes(t)).toBe(false);
    }
  }, 60_000);
});
