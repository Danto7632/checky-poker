// Story 3-1 AC-1 (MS-R2-1 / SC9 mock, SS15-AC1 with 3-2, SC2): six players — host + 2 guests over Loopback + 3 LLM
// bots asking a capturing mock decider — for 20 hands. Every BotInput is that bot's own projection (it equals a
// projection the Worker made for {kind:'bot', seat} — verifyView passed there) with its own two cards and no other
// private card; a bot's chat line reaches every guest right after the view that shows its action (same Worker tick);
// the reveal arrives in the hand-end view itself (no extra message, DV22 by structure).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeEnvelope, validateEnvelope, type Envelope } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import type { BotInput } from '@/host';
import { createLoopbackNetwork } from '@/net/loopback';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { friendRig, mockDecider, playPassively, recordingProjector, settle, takeProjection, testDeps, until, type Projection } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-1 SC9 (mock): 3 humans + 3 LLM bots, 20 hands', () => {
  it('bot inputs hold only their own cards; bot chat rides on its action; the reveal is in the hand-end view', async () => {
    const net = createLoopbackNetwork();
    const rec = recordingProjector();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('sc9'), project: rec.project }), (id) => net.transport(id));
    const decider = mockDecider((input, n) => ({ delayMs: 200 + (n % 5) * 100, decision: { chat: n % 3 === 0 ? `gl ${n}` : null } }));
    const { client: host } = await rig.host({ settings: { botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const code = host.invite().code;
    const g1 = rig.guest(code, { selfId: 'g1' });
    const g2 = rig.guest(code, { selfId: 'g2' });
    await until(() => [g1, g2].every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    for (const [i, provider] of (['anthropic', 'openai', 'gemini'] as const).entries()) {
      await expect(host.addBot(null, llmBot(`Bot ${i + 1}`, { provider, model: `m-${provider}` }))).resolves.toEqual({ ok: true });
    }
    await expect(host.start()).resolves.toEqual({ ok: true });
    await playPassively([host, g1.client, g2.client], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 20, 3_600_000);
    await settle(500);

    // ① every BotInput = a bot projection the Worker made; only its own cards.
    const queues = new Map<string, Projection[]>();
    for (const p of rec.log) queues.set(p.key, [...(queues.get(p.key) ?? []), p]);
    expect(decider.inputs.length).toBeGreaterThan(60);
    for (const input of decider.inputs) {
      const truth = takeProjection(queues.get(`bot:${input.seat}`), input.view);
      expect(truth, `input of seat ${input.seat} is a bot projection`).toBeDefined();
      expect(collectCardLeaks(input, truth!.allowed)).toEqual([]);
      expect(input.view.me.holeCards).not.toBeNull();
      for (const c of input.view.me.holeCards!) expect(truth!.allowed.has(c)).toBe(true);
      const others = input.view.seats.filter((s) => s.seat !== input.seat && s.occupant?.inHand?.cards);
      expect(others).toEqual([]); // no other seat shows cards while the bot decides (no showdown mid-decision)
    }

    // ② + ③ on each guest's byte stream: bot chat right after the view of that bot's action; reveals in the end view.
    let botLines = 0;
    let endViews = 0;
    for (const conn of ['g1', 'g2']) {
      const envs: Envelope[] = net.sent.filter((f) => f.from === 'host' && f.to === conn).map((f) => validateEnvelope(decodeEnvelope(f.bytes), 'to_guest'));
      envs.forEach((env, i) => {
        if (env.t === 'H.CHAT' && env.b.line.kind === 'bot') {
          botLines += 1;
          const prev = envs[i - 1]!;
          expect(prev.t).toBe('H.VIEW');
          expect((prev as Envelope<'H.VIEW'>).b.view.hand!.actions.at(-1)!.seat).toBe(env.b.line.seat);
        }
        if (env.t === 'H.VIEW' && env.b.view.hand?.street === 'COMPLETE' && env.b.view.result !== null) {
          endViews += 1;
          const dealtBots = env.b.view.hand.startStacks.map((x) => x.seat).filter((s) => env.b.view.seats[s]?.occupant?.kind === 'bot');
          expect(env.b.view.result.botReveals.map((r) => r.seat)).toEqual(dealtBots);
          for (const r of env.b.view.result.botReveals) expect(r.decisions.every((d) => d.thought.startsWith('mock thought'))).toBe(true);
        }
      });
    }
    expect(botLines).toBeGreaterThan(5);
    expect(endViews).toBeGreaterThanOrEqual(2 * 20);
    // Every guest view holds only the cards that guest may see then (its own projection) — LLM bots change nothing.
    for (const conn of ['g1', 'g2']) {
      for (const f of net.sent.filter((x) => x.from === 'host' && x.to === conn)) {
        const env: Envelope = validateEnvelope(decodeEnvelope(f.bytes), 'to_guest');
        if (env.t !== 'H.VIEW') continue;
        const truth = takeProjection(queues.get(env.b.view.me.seat === null ? `watcher:${conn}` : `seat:${env.b.view.me.seat}`), env.b.view);
        expect(truth).toBeDefined();
        expect(collectCardLeaks(env, truth!.allowed)).toEqual([]);
      }
    }
    // MetricsLite of every revealed decision = that decision's BotInput.metrics (Q-001, F-JN-01): same opponents and
    // method, exact <=> method 'exact', mc -> 1,000 samples and half-width <= 0.031. Decisions and inputs pair up in
    // order per (hand, seat): one decide() per decision, no fallback in this run.
    const inputsOf = new Map<string, BotInput[]>();
    for (const i of decider.inputs) inputsOf.set(`${i.view.hand!.handId}:${i.seat}`, [...(inputsOf.get(`${i.view.hand!.handId}:${i.seat}`) ?? []), i]);
    let paired = 0;
    for (const f of net.sent.filter((x) => x.from === 'host' && x.to === 'g1')) {
      const env: Envelope = validateEnvelope(decodeEnvelope(f.bytes), 'to_guest');
      if (env.t !== 'H.VIEW' || env.b.view.result === null || env.b.view.hand?.street !== 'COMPLETE') continue;
      for (const rv of env.b.view.result.botReveals) {
        const inputs = inputsOf.get(`${env.b.view.result.handId}:${rv.seat}`) ?? [];
        expect(rv.decisions).toHaveLength(inputs.length);
        rv.decisions.forEach((d, k) => {
          const m = inputs[k]!.metrics;
          expect(d.fallback).toBe(false);
          expect(d.metrics).toMatchObject({ equity: m.equity.value, opponents: m.equity.opponents, method: m.equity.method, exact: m.equity.method === 'exact', samples: m.equity.samples, halfWidth95: m.equity.halfWidth95 });
          if (m.equity.method === 'mc') expect(d.metrics!.samples === 1000 && d.metrics!.halfWidth95! <= 0.031).toBe(true);
          else expect(d.metrics).toMatchObject({ samples: null, halfWidth95: null });
          paired += 1;
        });
      }
    }
    expect(paired).toBeGreaterThan(40);
    for (const c of [host, g1.client, g2.client]) c.dispose();
  }, 300_000);
});
