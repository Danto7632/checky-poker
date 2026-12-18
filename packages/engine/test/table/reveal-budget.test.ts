// Story 3-1 AC-14 (bot.io.v1 reveal_budget, T2-012): the hand-end BotReveal[] is cut to <= 40,000 UTF-8 JSON bytes —
// the longest thought first to 39 code points + '…', ties by seat then actionIndex; with no thought left to cut, the
// longest chat line goes. Cards, numbers and metrics never change, the same input gives the same output, and a reveal
// within the budget is returned untouched.
import { describe, expect, it } from 'vitest';
import type { BotReveal, MetricsLite } from '../../src/protocol/view-types';
import { REVEAL_BUDGET_BYTES, trimReveals } from '../../src/table/reveal';
import { utf8Encode } from '../../src/util/utf8';
import { testLog } from '../helpers/log';

const size = (r: unknown): number => utf8Encode(JSON.stringify(r)).byteLength;
const cps = (s: string): number => [...s].length;
const METRICS: MetricsLite = { equity: 0.4321, opponents: 4, method: 'mc', samples: 1000, halfWidth95: 0.0307, exact: false, potOdds: [1250, 400], required: 0.2424, spr: 7.25, position: 'UTG+1', inPosition: false };
const JA = 'あいうえおかきくけこ'; // 10 code points, 30 UTF-8 bytes

function reveals(bots: number, decisions: number, thought: (seat: number, i: number) => string, chat: (seat: number) => string[] = () => []): BotReveal[] {
  return Array.from({ length: bots }, (_, seat) => ({
    seat,
    name: `Bot ${seat}`,
    engine: 'llm' as const,
    provider: 'anthropic' as const,
    model: 'claude-haiku-5-5',
    style: 'balanced' as const,
    holeCards: ['Ah', 'Kd'] as BotReveal['holeCards'],
    decisions: Array.from({ length: decisions }, (_, i) => ({
      actionIndex: i * bots + seat,
      street: 'PREFLOP' as const,
      action: 'call' as const,
      amount: 100 * (i + 1),
      thought: thought(seat, i),
      metrics: METRICS,
      fallback: false,
      fallbackCode: null,
    })),
    chat: chat(seat).map((text, i) => ({ actionIndex: i * bots + seat, text })),
  }));
}

describe('AC-14 reveal_budget', () => {
  it('5 LLM bots x 14 decisions x 200 ja characters (+ chat) -> <= 40,000 B; thoughts cut longest-first in (seat, actionIndex) order', () => {
    const input = reveals(5, 14, () => JA.repeat(20), () => [JA.repeat(12), 'ok']);
    const before = size(input);
    const out = trimReveals(input, REVEAL_BUDGET_BYTES);
    testLog(`[reveal_budget] ${before} B -> ${size(out)} B (budget ${REVEAL_BUDGET_BYTES})`);
    expect(before).toBeGreaterThan(REVEAL_BUDGET_BYTES);
    expect(size(out)).toBeLessThanOrEqual(REVEAL_BUDGET_BYTES);
    // Equal lengths: the order is seat, then actionIndex — so the cut ones are a prefix of that order.
    const order = out.flatMap((r) => r.decisions.map((d) => ({ seat: r.seat, i: d.actionIndex, t: d.thought })));
    const cut = order.map((x) => x.t.endsWith('…') && cps(x.t) === 40);
    const firstUncut = cut.indexOf(false);
    expect(firstUncut === -1 || cut.slice(firstUncut).every((c) => !c)).toBe(true);
    for (const x of order.filter((_, k) => cut[k])) expect(x.t).toBe(`${JA.repeat(20).slice(0, 39)}…`);
    // Cards, numbers, metrics and chat untouched (thoughts were enough).
    expect(out.map((r) => ({ ...r, decisions: r.decisions.map((d) => ({ ...d, thought: '' })) }))).toEqual(input.map((r) => ({ ...r, decisions: r.decisions.map((d) => ({ ...d, thought: '' })) })));
    expect(input[0]!.decisions[0]!.thought).toBe(JA.repeat(20)); // the input is not modified
    expect(trimReveals(input, REVEAL_BUDGET_BYTES)).toEqual(out); // deterministic
  });

  it('the longest thought goes first; a tie goes to the lower seat, then the lower actionIndex', () => {
    const input = reveals(2, 2, (seat, i) => (seat === 1 && i === 1 ? JA.repeat(9) : JA.repeat(6)));
    const one = trimReveals(input, size(input) - 1);
    expect(one[1]!.decisions[1]!.thought).toBe(`${JA.repeat(3)}${JA.slice(0, 9)}…`); // the 90-code-point one
    expect(one.flatMap((r) => r.decisions.map((d) => d.thought)).filter((t) => t.endsWith('…'))).toHaveLength(1);
    const two = trimReveals(input, size(one) - 1);
    expect(two[0]!.decisions[0]!.thought.endsWith('…')).toBe(true); // tie at 60: seat 0, actionIndex 0
    expect(two[0]!.decisions[1]!.thought.endsWith('…')).toBe(false);
  });

  it('with no thought left over 40 code points, the longest chat line is dropped (same ties); cards and metrics stay', () => {
    const input = reveals(2, 3, () => 'short thought', (seat) => (seat === 0 ? ['a'.repeat(50), 'b'.repeat(120)] : ['c'.repeat(120), 'd'.repeat(10)]));
    const out = trimReveals(input, size(input) - 100);
    expect(out[0]!.chat.map((c) => c.text)).toEqual(['a'.repeat(50)]); // seat 0's 120 went first (tie with seat 1)
    expect(out[1]!.chat.map((c) => c.text)).toEqual(['c'.repeat(120), 'd'.repeat(10)]);
    expect(size(out)).toBeLessThanOrEqual(size(input) - 100);
    expect(out.map((r) => r.decisions)).toEqual(input.map((r) => r.decisions));
    expect(out.map((r) => r.holeCards)).toEqual(input.map((r) => r.holeCards));
  });

  it('a reveal within the budget comes back as is (same array); an unreachable budget stops with cards and numbers intact', () => {
    const small = reveals(2, 2, () => 'fine');
    expect(trimReveals(small, REVEAL_BUDGET_BYTES)).toBe(small);
    const out = trimReveals(reveals(1, 1, () => JA.repeat(20), () => ['x'.repeat(100)]), 10);
    expect(out[0]!.chat).toEqual([]);
    expect(cps(out[0]!.decisions[0]!.thought)).toBe(40);
    expect(out[0]!.decisions[0]!.metrics).toEqual(METRICS);
  });
});
