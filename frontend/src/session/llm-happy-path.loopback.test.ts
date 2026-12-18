// Story 3-1 AC-5 (US24 AC5/AC6): a friend room (host + guest over Loopback) where the host adds an LLM bot during a
// hand: it sits from the next hand (N-BOT-NEXT-HAND{add}), three hands play to the end with reveals and bot chat, every
// view shows occupant.bot = {engine, provider, model, label, style} and nothing else about it (no key, no key flag),
// and a sixth bot on a full table is E-ROOM-SEATS-FULL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { llmBot, ruleBot } from '../../../packages/engine/test/helpers/table';
import { friendRig, mockDecider, settle, testDeps, until } from './testing';
import type { TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const CLAUDE = llmBot('Claude', { model: 'claude-haiku-5-5', provider: 'anthropic', style: 'balanced' });

describe('AC-5 LLM bot happy path', () => {
  it('added mid-hand -> next hand; 3 hands with reveals and chat; occupant.bot carries the spec only; 6 seats full -> E-ROOM-SEATS-FULL', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('happy') }), (id) => net.transport(id));
    const decider = mockDecider((_i, n) => ({ delayMs: 400, decision: { chat: `hi ${n}` } }));
    const { client: host } = await rig.host({ settings: { seatCount: 6, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    await host.start();
    await expect(host.addBot(null, CLAUDE)).resolves.toEqual({ ok: true });
    await settle(100);
    expect(host.getSnapshot().notices.at(-1)).toMatchObject({ code: 'N-BOT-NEXT-HAND', p: { seat: 2, change: 'add' } });
    expect(g.client.getSnapshot().notices.at(-1)).toMatchObject({ code: 'N-BOT-NEXT-HAND', p: { seat: 2, change: 'add' } });
    expect(host.getSnapshot().view!.hand!.startStacks.some((x) => x.seat === 2)).toBe(false);
    const clients: TableClient[] = [host, g.client];
    const reveals = new Set<string>();
    await until(() => {
      for (const c of clients) {
        const v = c.getSnapshot().view;
        if (v?.result?.botReveals.some((r) => r.seat === 2)) reveals.add(`${c === host ? 'h' : 'g'}:${v.result.handId}`);
        for (const s of v?.seats ?? []) if (s.occupant?.kind === 'bot') expect(Object.keys(s.occupant.bot!).sort()).toEqual(['engine', 'label', 'model', 'provider', 'style']);
        const l = v?.me.legal;
        if (l) void c.act({ seat: 0, type: l.check ? 'check' : 'call' });
      }
      return (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 4;
    }, 600_000, 100);
    await settle(200);
    expect([...reveals].filter((k) => k.startsWith('h:')).length).toBeGreaterThanOrEqual(3);
    expect([...reveals].filter((k) => k.startsWith('g:')).length).toBeGreaterThanOrEqual(3);
    expect(g.client.getSnapshot().view!.seats[2]!.occupant!.bot).toEqual({ engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude', style: 'balanced' });
    expect(g.client.getSnapshot().chat.some((l) => l.kind === 'bot' && l.seat === 2)).toBe(true);
    expect(decider.inputs.length).toBeGreaterThanOrEqual(3);
    // Fill the table (host, guest, Claude + 3 more) and ask for one more.
    for (const label of ['A', 'B', 'C']) await expect(host.addBot(null, ruleBot(label))).resolves.toEqual({ ok: true });
    await expect(host.addBot(null, llmBot('Seventh'))).resolves.toEqual({ ok: false, code: 'E-ROOM-SEATS-FULL' });
    for (const c of clients) c.dispose();
  }, 300_000);
});
