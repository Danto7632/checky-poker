// Story 3-1 AC-7 session part (SS17 rule 5, N14, US26 AC4/AC5): bot chat lines go into every device's record
// (HandRecordV1.botChat, actionIndex = that bot's action), human and system lines never; the bot speaks in the room
// language it was given (BotInput.lang); one decision = one decide() call, chat or not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { friendRig, mockDecider, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-7 chat in records', () => {
  it('records keep bot lines only (with the bot\'s action index); human lines never; decide() once per bot decision', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('chat-rec') }), (id) => net.transport(id));
    const decider = mockDecider((i) => ({ decision: { chat: `bot says ${i.view.hand!.turnSeq}` } }));
    const { client: host, deps } = await rig.host({ settings: { seatCount: 3, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    await host.addBot(null, llmBot('Claude'));
    await host.start();
    await settle(1100);
    await expect(host.chat('host line')).resolves.toEqual({ ok: true });
    await settle(1100);
    await expect(g.client.chat('guest line')).resolves.toEqual({ ok: true });
    await until(() => {
      for (const c of [host, g.client]) {
        const l = c.getSnapshot().view?.me.legal;
        if (l) void c.act({ seat: 0, type: l.check ? 'check' : 'call' });
      }
      return (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2;
    }, 300_000, 100);
    await settle(200);
    for (const d of [deps, g.deps]) {
      const r = d.hands.saved[0]!;
      expect(r.botChat.length).toBeGreaterThan(0);
      for (const line of r.botChat) {
        expect(line.seat).toBe(2);
        expect(line.text).toMatch(/^bot says \d+$/);
        expect(r.actions.find((a) => a.i === line.actionIndex)?.seat).toBe(2);
      }
      expect(JSON.stringify(d.hands.saved)).not.toContain('host line');
      expect(JSON.stringify(d.hands.saved)).not.toContain('guest line');
    }
    expect(decider.inputs.every((i) => i.lang === 'en')).toBe(true);
    const decisions = deps.hands.saved.flatMap((r) => r.botReveals.flatMap((b) => b.decisions)).length;
    const handsDecided = new Set(decider.inputs.map((i) => i.view.hand!.handId));
    const callsInSavedHands = decider.inputs.filter((i) => deps.hands.saved.some((r) => r.id === i.view.hand!.handId)).length;
    expect(handsDecided.size).toBeGreaterThanOrEqual(deps.hands.saved.length);
    expect(callsInSavedHands).toBe(decisions); // chat never costs an extra call (US26 AC4)
    for (const c of [host, g.client]) c.dispose();
  }, 120_000);

  it('a line said with the action that ends the hand is in the saved record too, although it arrives after the finished view', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('chat-last') }), (id) => net.transport(id));
    const decider = mockDecider((i) => ({ decision: { chat: `bot says ${i.view.hand!.turnSeq}` } }));
    const { client: host, deps } = await rig.host({ settings: { seatCount: 3, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    await host.addBot(null, llmBot('Claude'));
    await host.addBot(null, llmBot('GPT'));
    await host.start();
    await until(() => {
      const l = host.getSnapshot().view?.me.legal;
      if (l) void host.act({ seat: 0, type: l.check ? 'check' : 'call' });
      return deps.hands.saved.length >= 4;
    }, 300_000, 100);
    await settle(200);
    const endedByBot = deps.hands.saved.filter((r) => r.seats.find((x) => x.seat === r.actions.at(-1)!.seat)!.kind === 'bot');
    expect(endedByBot.length).toBeGreaterThan(0);
    for (const r of endedByBot) {
      const last = r.actions.at(-1)!;
      expect(r.botChat.at(-1)).toMatchObject({ seat: last.seat, actionIndex: last.i });
      expect(r.botChat).toHaveLength(r.botReveals.flatMap((b) => b.chat).length);
    }
    host.dispose();
  }, 120_000);
});
