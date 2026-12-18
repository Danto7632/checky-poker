// Story 3-1 AC-2 session part (US27 AC5, SC4): each device's own record keeps HandRecordV1.botReveals exactly as the
// hand-end view showed them; a folded human's cards are in no record; a hand voided by leave() is never recorded.
// Two humans (host + guest over Loopback) and two LLM bots; the guest folds every hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { llmBot, ruleBot } from '../../../packages/engine/test/helpers/table';
import { friendRig, mockDecider, recordingProjector, settle, testDeps, until } from './testing';
import type { TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-2 reveals in the records', () => {
  it('host and guest records = the reveals of the hand-end view; the folding guest\'s cards are nowhere; no reveal mid-hand', async () => {
    const net = createLoopbackNetwork();
    const rec = recordingProjector();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('reveal-rec'), project: rec.project }), (id) => net.transport(id));
    const decider = mockDecider((_i, n) => (n % 4 === 0 ? { delayMs: 100, decision: { action: 'fold' } } : { delayMs: 100 }));
    const { client: host, deps } = await rig.host({ settings: { seatCount: 4, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    await host.addBot(null, llmBot('Claude'));
    await host.addBot(null, llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }));
    await host.start();
    const endViews = new Map<string, unknown>();
    const watch = (c: TableClient): void => {
      const v = c.getSnapshot().view;
      if (v?.hand?.street === 'COMPLETE' && v.result) endViews.set(`${c === host ? 'h' : 'g'}:${v.hand.handId}`, v.result.botReveals);
      if (v?.hand && v.hand.street !== 'COMPLETE' && v.room.phase === 'IN_HAND') expect(v.result).toBeNull();
    };
    await until(() => {
      for (const c of [host, g.client]) {
        watch(c);
        const l = c.getSnapshot().view?.me.legal;
        if (!l) continue;
        if (c === g.client) void c.act({ seat: 0, type: l.check ? 'check' : 'fold' });
        else void c.act({ seat: 0, type: l.check ? 'check' : 'call' });
      }
      return (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 4;
    }, 600_000, 100);
    await settle(200);
    for (const [who, d] of [['h', deps], ['g', g.deps]] as const) {
      expect(d.hands.saved.length).toBeGreaterThanOrEqual(3);
      for (const r of d.hands.saved) {
        expect(r.botReveals).toEqual(endViews.get(`${who}:${r.id}`));
        expect(r.botReveals.map((b) => b.seat).sort()).toEqual([2, 3]);
        expect(r.botReveals.flatMap((b) => b.decisions).every((d) => !d.fallback && d.thought.startsWith('mock thought'))).toBe(true);
      }
    }
    // The guest (seat 1) folds or checks down: its cards appear in a host record only if it went to showdown.
    const guestCards = new Map<string, Set<string>>();
    for (const p of rec.log.filter((x) => x.key === 'seat:1' && x.handId !== null)) {
      const hole = p.view.me.holeCards;
      if (hole) guestCards.set(p.handId!, new Set(hole));
    }
    for (const r of deps.hands.saved) {
      const shown = r.showdown.some((x) => x.seat === 1);
      if (!shown) expect(collectCardLeaks(r, new Set([...r.board, ...r.showdown.flatMap((x) => x.cards), ...r.botReveals.flatMap((b) => b.holeCards), ...(r.me.holeCards ?? [])]))).toEqual([]);
      expect(r.botReveals.some((b) => b.seat === 1)).toBe(false);
    }
    // leave() mid-hand voids it: no record for it.
    const saved = deps.hands.saved.length;
    await until(() => host.getSnapshot().view?.room.phase === 'IN_HAND', 60_000, 100);
    const left = host.leave();
    await settle(1500);
    await left;
    expect(deps.hands.saved.length).toBe(saved);
    g.client.dispose();
  }, 300_000);

  // Thomas R2 M-1: an LLM bot removed during a hand, which then folds (no showdown), is revealed with that hand. Its
  // seat is emptied at hand end; the end view used to fail verifyView for every viewer, so no device showed the end
  // or recorded the hand. Now the host and the guest both get it and both records name the bot that played the seat.
  it('M-1: a bot removed mid-hand that folds is revealed in that hand\'s end view and record on both devices', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('removed-bot-rec') }), (id) => net.transport(id));
    const decider = mockDecider(() => ({ delayMs: 500, decision: { action: 'fold' } }));
    const { client: host, deps } = await rig.host({ settings: { seatCount: 4, botChatter: true }, deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    await host.addBot(null, llmBot('Claude'));
    await host.addBot(null, ruleBot('Rex'));
    const seat = host.getSnapshot().view!.seats.find((x) => x.occupant?.name === 'Claude')!.seat;
    await host.start();
    await until(() => decider.inputs.length >= 1, 60_000, 50); // Claude's first request is out...
    const first = decider.inputs[0]!;
    expect(first.legal.check).toBe(false); // ...facing a bet, so its fold stands (no showdown for it)
    const handId = first.view.hand!.handId;
    await host.removeBot(seat); // ...and it is removed while that request is in flight
    const ended = new Set<string>();
    await until(() => {
      for (const [who, c] of [['h', host], ['g', g.client]] as const) {
        const v = c.getSnapshot().view;
        if (v?.hand?.handId === handId && v.hand.street === 'COMPLETE' && v.result !== null) {
          expect(v.result.botReveals.map((b) => b.seat)).toContain(seat);
          expect(v.seats[seat]!.occupant).toBeNull();
          ended.add(who);
        }
        const l = v?.me.legal;
        if (l) void c.act({ seat: 0, type: l.check ? 'check' : 'call' });
      }
      return [deps, g.deps].every((d) => d.hands.saved.some((r) => r.id === handId));
    }, 120_000, 100);
    expect([...ended].sort()).toEqual(['g', 'h']);
    for (const d of [deps, g.deps]) {
      const rec = d.hands.saved.find((r) => r.id === handId)!;
      expect(rec.showdown.some((x) => x.seat === seat)).toBe(false);
      expect(rec.actions.some((a) => a.seat === seat && a.type === 'fold')).toBe(true);
      expect(rec.botReveals.find((b) => b.seat === seat)).toMatchObject({ name: 'Claude', engine: 'llm' });
      expect(rec.seats.find((x) => x.seat === seat)).toMatchObject({ kind: 'bot', name: 'Claude', bot: { engine: 'llm', label: 'Claude' } });
    }
    g.client.dispose();
    await host.leave();
  }, 300_000);
});
