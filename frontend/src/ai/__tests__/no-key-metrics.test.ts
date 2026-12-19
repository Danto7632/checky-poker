// Story 4-2 AC-3 (US33 AC2, SC3): every number of the review works with no key at all and makes no request. The key
// store is empty and fetch is a spy; the metrics Worker is the real request handler (metrics.worker.ts handle())
// behind a stand-in Worker class, so the path is the app's: computeMetricsAtAsync / computeMetricsAsync -> client
// -> Worker message -> metricsAt / computeMetrics -> reply.
import { metricsAt, type MetricsView } from '@checky/analysis';
import type { HandRecordV1 } from '@checky/engine/record';
import { createSeededRng } from '@checky/engine/util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ai from '@/ai';
import { handle, METRICS_READY } from '../metrics/metrics.worker';

// Heads-up, me (BTN/SB) calling a raise, checking the flop, calling a turn bet, folding the river: four decisions.
const RECORD: HandRecordV1 = {
  v: 1,
  id: 'no-key-1',
  handId: 'no-key-1',
  no: 1,
  playedAt: '2026-12-18T00:00:00.000Z',
  mode: 'practice',
  lang: 'en',
  appVersion: 'test',
  table: { seatCount: 2, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'Me', bot: null, startStack: 10000 },
    { seat: 1, kind: 'bot', name: 'Bot', bot: { engine: 'rule', provider: null, model: null, label: 'Bot', style: 'balanced' }, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['Ah', 'Td'] },
  actions: [
    { i: 0, street: 'PREFLOP', seat: 0, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 1, type: 'post_bb', to: 100, added: 100 },
    { i: 2, street: 'PREFLOP', seat: 0, type: 'raise', to: 300, added: 250 },
    { i: 3, street: 'PREFLOP', seat: 1, type: 'call', to: 300, added: 200 },
    { i: 4, street: 'FLOP', seat: 1, type: 'check', to: 0, added: 0 },
    { i: 5, street: 'FLOP', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 6, street: 'TURN', seat: 1, type: 'bet', to: 400, added: 400 },
    { i: 7, street: 'TURN', seat: 0, type: 'call', to: 400, added: 400 },
    { i: 8, street: 'RIVER', seat: 1, type: 'bet', to: 1200, added: 1200 },
    { i: 9, street: 'RIVER', seat: 0, type: 'fold', to: 0, added: 0 },
  ],
  board: ['Kc', '8h', '3d', 'Qs', '2c'],
  showdown: [],
  pots: [{ kind: 'main', amount: 1400, eligible: [1], winners: [1], shares: [1400] }],
  returned: [{ seat: 1, amount: 1200 }],
  endStacks: [
    { seat: 0, stack: 9300 },
    { seat: 1, stack: 10700 },
  ],
  botReveals: [],
  botChat: [],
  coaching: null,
  shared: null,
};
const MINE = [2, 5, 7, 9];

/** A Worker stand-in that runs the real handler: ready first, then one reply per message, each a later task. */
function stubWorker(): { posted: unknown[] } {
  const rng = createSeededRng('no-key');
  const posted: unknown[] = [];
  class HandlerWorker {
    onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    onmessageerror: ((e: MessageEvent<unknown>) => void) | null = null;
    constructor() {
      setTimeout(() => this.onmessage?.(new MessageEvent('message', { data: METRICS_READY })), 0);
    }
    postMessage(msg: unknown): void {
      posted.push(msg);
      const reply = handle(structuredClone(msg), rng);
      setTimeout(() => this.onmessage?.(new MessageEvent('message', { data: reply })), 0);
    }
    terminate(): void {}
  }
  vi.stubGlobal('Worker', HandlerWorker);
  return { posted };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('no key: the review numbers still come, and nothing goes on the network (AC-3)', () => {
  it('metricsAt, computeMetricsAtAsync and computeMetricsAsync give every number with an empty key store and zero requests', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('no request expected')));
    vi.stubGlobal('fetch', fetchSpy);
    // The tab's shared Worker is spawned on the first request, so the stand-in is in place before it exists.
    const { posted } = stubWorker();
    ai.keys.wipeAll();
    expect(ai.keys.list()).toEqual([]);

    for (const i of MINE) {
      const direct = metricsAt(RECORD, i, createSeededRng(i));
      const viaWorker = await ai.computeMetricsAtAsync(RECORD, i);
      for (const m of [direct, viaWorker]) {
        expect(m.equity.value, `${i}`).toBeGreaterThan(0);
        expect(m.equity.value, `${i}`).toBeLessThan(1);
        expect(m.basis).toBe('vs_random_hands');
        expect(typeof m.effectiveStack).toBe('number');
      }
      // Same function: the price and stack numbers do not depend on sampling.
      expect([viaWorker.potOdds, viaWorker.requiredEquity, viaWorker.effectiveStack, viaWorker.spr, viaWorker.position]).toEqual([direct.potOdds, direct.requiredEquity, direct.effectiveStack, direct.spr, direct.position]);
    }
    const river = await ai.computeMetricsAtAsync(RECORD, 9);
    expect(river.potOdds).toEqual({ pot: 2600, call: 1200 }); // 50+100+250+200 preflop, 400+400 turn, 1,200 river bet
    expect(river.verdict === 'call_ok' || river.verdict === 'call_short').toBe(true); // a fold facing a bet gets one

    // The live table path too (LiveOdds): the view of the turn decision.
    const view: MetricsView = {
      me: { seat: 0, holeCards: ['Ah', 'Td'], legal: { call: { amount: 400, to: 400 } } },
      seats: [
        { seat: 0, occupant: { isMe: true, stack: 9700, inHand: { bet: 0, folded: false, position: 'BTN/SB' } } },
        { seat: 1, occupant: { isMe: false, stack: 9300, inHand: { bet: 400, folded: false, position: 'BB' } } },
      ],
      hand: { street: 'TURN', board: ['Kc', '8h', '3d', 'Qs'], buttonSeat: 0, startStacks: RECORD.seats.map((s) => ({ seat: s.seat, stack: s.startStack })), actions: RECORD.actions.slice(0, 7) },
    };
    expect((await ai.computeMetricsAsync(view, 'display')).potOdds).toEqual({ pot: 1000, call: 400 });

    expect(posted).toHaveLength(MINE.length + 2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
