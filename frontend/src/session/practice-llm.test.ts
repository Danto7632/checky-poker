// Story 3-1 AC-10 (US30 AC1/AC2, W5-U2 sitout_rule, R0-L10 bust): solo practice with two LLM bots (mock decider) works
// like a friend table — local bot chat, the after-hand reveal — with no relay request (the net loader is never called)
// and no visibilitychange listener (the hidden-tab pause is the arena's). Cost policy: once the only human sits out,
// or busts and does not refill, the room pauses and the decider is called 0 times for 10 minutes; sitting in / refilling
// and resuming starts the calls again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { loadNetRuntime } from '@/net';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, mockDecider, playPassively, profileOf, settle, testDeps, until } from './testing';
import type { PracticeTableClient } from './types';

vi.mock('@/net', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/net')>();
  return { ...real, loadNetRuntime: vi.fn(real.loadNetRuntime) };
});

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function practice(seed: string, startStack = 10000) {
  const decider = mockDecider((_i, n) => ({ delayMs: 300, decision: { chat: n % 2 === 0 ? `line ${n}` : null } }));
  const shared = createSharedHost(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng(seed) }));
  const deps = { ...testDeps('p'), botDecider: decider };
  const client = createPracticeClientWith(
    { settings: { ...FRIEND_SETTINGS, seatCount: 3, turnSeconds: 60, botChatter: true, startStack }, bots: [llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' })], profile: profileOf('Mina'), deps },
    (r) => shared.acquire(r),
  );
  return { client, decider, deps };
}
const fold = (c: PracticeTableClient): void => {
  const v = c.getSnapshot().view;
  if (v?.me.legal) void c.act({ seat: 0, type: v.me.legal.check ? 'check' : 'fold' });
};

describe('AC-10 practice with LLM bots', () => {
  it('5 hands: bot chat (local), reveals every hand, records with reveals; no net loader, no visibilitychange listener', async () => {
    const listen = vi.spyOn(document, 'addEventListener');
    const { client, decider, deps } = practice('pl-happy');
    await playPassively([client], () => (client.getSnapshot().view?.room.handsPlayed ?? 0) >= 5, 600_000);
    await settle(100);
    expect(decider.inputs.length).toBeGreaterThan(5);
    expect(decider.inputs.every((i) => i.view.room.kind === 'practice' && i.view.me.role === 'player')).toBe(true);
    expect(client.getSnapshot().chat.filter((l) => l.kind === 'bot').length).toBeGreaterThan(0);
    expect(deps.hands.saved.length).toBeGreaterThanOrEqual(5);
    for (const r of deps.hands.saved) expect(r.botReveals.map((b) => b.seat)).toEqual([1, 2]);
    expect(vi.mocked(loadNetRuntime)).not.toHaveBeenCalled();
    expect(listen.mock.calls.filter(([type]) => type === 'visibilitychange')).toEqual([]);
    client.dispose();
  }, 120_000);

  it('W5-U2: I sit out -> PAUSED + N-PAUSED at hand end -> 10 minutes: 0 decide() calls; sit in -> calls again', async () => {
    const { client, decider } = practice('pl-sitout');
    await until(() => client.getSnapshot().view?.hand != null);
    client.sit('out');
    await until(() => {
      fold(client);
      return client.getSnapshot().view?.room.phase === 'PAUSED';
    }, 120_000, 100);
    expect(client.getSnapshot().notices.map((n) => n.code)).toContain('N-PAUSED');
    const calls = decider.inputs.length;
    await settle(600_000, 1000);
    console.log(`[AC-10] sit-out pause: decide() calls during 10 min = ${decider.inputs.length - calls}`);
    expect(decider.inputs.length).toBe(calls);
    client.sit('in');
    await until(() => decider.inputs.length > calls, 60_000, 100);
    expect(client.getSnapshot().view!.room.phase).toBe('IN_HAND');
    client.dispose();
  }, 120_000);

  it('R0-L10 bust: no refill -> PAUSED + N-PAUSED at countdown end -> 10 minutes: 0 decide() calls; refill + resume -> calls again', async () => {
    const { client, decider } = practice('pl-bust', 300);
    // Shove every hand until I lose it all (the bots call; seeded deal).
    await until(() => {
      const v = client.getSnapshot().view;
      if (v?.me.legal) void client.act({ seat: 0, type: 'allin', to: v.me.legal.allIn.to });
      return v?.me.status === 'SITTING_OUT' && v.me.canRefill;
    }, 1_200_000, 200);
    await until(() => client.getSnapshot().view?.room.phase === 'PAUSED', 30_000, 100);
    expect(client.getSnapshot().notices.at(-1)!.code).toBe('N-PAUSED');
    const calls = decider.inputs.length;
    await settle(600_000, 1000);
    console.log(`[AC-10] bust pause: decide() calls during 10 min = ${decider.inputs.length - calls}`);
    expect(decider.inputs.length).toBe(calls);
    client.refill();
    client.resume();
    await until(() => decider.inputs.length > calls, 60_000, 100);
    client.dispose();
  }, 300_000);
});
