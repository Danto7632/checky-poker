// Story 3-1 AC-8 (SS17-AC1, Phillip's part): a chat string that looks like HTML travels byte for byte — a guest's line
// and a bot's line — from the host Worker to every device's snapshot.chat: no escaping, no link conversion, no
// parsing. Rendering it as text (no execution) is the screens' part: ChatPanel / BotSpeechBubble tests (2-3 / 3-3).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { friendRig, mockDecider, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const PROBE = '<img src=x onerror=alert(1)> & "quotes" https://example.invalid/?a=<b>';

describe('AC-8 chat verbatim', () => {
  it('a guest line and a bot line with markup reach the host and both guests unchanged', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('verbatim') }), (id) => net.transport(id));
    const decider = mockDecider(() => ({ decision: { chat: PROBE } }));
    const { client: host } = await rig.host({ settings: { seatCount: 4, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const code = host.invite().code;
    const g1 = rig.guest(code, { selfId: 'g1' });
    const g2 = rig.guest(code, { selfId: 'g2' });
    await until(() => [g1, g2].every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    await expect(g1.client.chat(PROBE)).resolves.toEqual({ ok: true });
    await host.addBot(null, llmBot('Echo'));
    await host.start();
    await until(() => {
      for (const c of [host, g1.client, g2.client]) {
        const l = c.getSnapshot().view?.me.legal;
        if (l) void c.act({ seat: 0, type: l.check ? 'check' : 'call' });
      }
      return [host, g1.client, g2.client].every((c) => c.getSnapshot().chat.some((l) => l.kind === 'bot'));
    }, 120_000, 100);
    await settle(100);
    for (const c of [host, g1.client, g2.client]) {
      const lines = c.getSnapshot().chat;
      expect(lines.find((l) => l.kind === 'human')!.text).toBe(PROBE);
      expect(lines.find((l) => l.kind === 'bot')!.text).toBe(PROBE);
    }
    for (const c of [host, g1.client, g2.client]) c.dispose();
  }, 120_000);
});
