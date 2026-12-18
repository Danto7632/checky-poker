// The simulation driver itself (story 2-2 AC-15): bot inputs come from projectView over a reduceTable-driven
// practice table, a run is reproducible from its seed, and an illegal decision is reported instead of being absorbed
// by the table's nearestLegal correction (story 3-1). Short runs; the 10,000-hand run is illegal-10k.test.ts.
import type { BotStyle } from '@checky/engine/protocol';
import { describe, expect, it } from 'vitest';
import type { BotDecision } from '../../src/bot/contract';
import { simulate, type DecisionRecord } from './driver';

const STYLES: BotStyle[] = ['aggressive', 'balanced', 'tight', 'aggressive', 'balanced', 'tight'];

function run(seed: string, hands: number) {
  const log: DecisionRecord[] = [];
  const r = simulate({ seed, hands, styles: STYLES, onDecision: (d) => log.push(d) });
  return { r, log };
}

// Each case plays real tables (25-40 hands, projection + verifyView per decision): 0.9-1.7 s alone on an M3 Pro
// (2026-12-17), but over 5 s when the whole suite and the 10,000-hand run share the CPU. The budget is for that
// contention, not for a slower driver: the cases still assert the same counts.
const SIM_BUDGET_MS = 30_000;

describe('simulation driver (projection path)', () => {
  it('feeds every bot the projected view of its own seat, verified, from a table that moves on hand by hand', () => {
    const { r, log } = run('driver/view', 40);
    expect(r.failures).toEqual([]);
    expect(r.hands).toBe(40);
    expect(r.views).toBe(r.decisions);
    expect(log).toHaveLength(r.decisions);
    // HandView.no counts the table's hands, so it covers 1..40 (a hand-built view had a constant 1).
    expect(new Set(log.map((d) => d.view.hand?.no))).toEqual(new Set(Array.from({ length: 40 }, (_, i) => i + 1)));
    for (const d of log) {
      const v = d.view;
      expect(v.me.seat).toBe(d.seat);
      expect(v.me.legal).toEqual(d.legal);
      expect(v.room).toMatchObject({ kind: 'practice', phase: 'IN_HAND', handsPlayed: d.hand - 1, hostSeat: null });
      // Seat occupants carry the table's BotSpec (ADD_BOT), not a placeholder.
      expect(v.seats[d.seat]?.occupant).toMatchObject({ isMe: true, name: `Bot ${d.seat}`, bot: { engine: 'rule', style: STYLES[d.seat], label: `Bot ${d.seat}` } });
      // Own cards only: no other seat shows cards while the hand is being played (no showdown before COMPLETE).
      for (const s of v.seats) expect(s.occupant?.inHand?.cards ?? null).toBeNull();
      expect(v.me.holeCards).toHaveLength(2);
    }
    // Every seat is dealt every hand (busted bots are refilled at hand end, D-P4).
    expect(r.dealt).toEqual(STYLES.map(() => 40));
  }, SIM_BUDGET_MS);

  it('is reproducible from the seed alone, and another seed plays differently', () => {
    const shape = (x: ReturnType<typeof run>) => ({ ...x.r, log: x.log.map((d) => [d.hand, d.seat, d.street, d.decision]) });
    const a = run('driver/seed', 25);
    expect(shape(run('driver/seed', 25))).toEqual(shape(a));
    expect(shape(run('driver/other', 25)).log).not.toEqual(shape(a).log);
  }, SIM_BUDGET_MS);

  it('reports an illegal decision, although the table corrects it silently and goes on', () => {
    // A raise to 1 is never legal: the judge flags it; the table plays the nearest legal action instead (no error
    // effect, correction not logged — bot.io.v1 worker_rules, SS15-AC3), which the applied-as check still catches.
    const bad = (): BotDecision => ({ action: 'raise', amount: 1, reason: 'x', confidence: 0.5, chat: null, source: 'rule', fallbackCode: null, usage: null });
    const r = simulate({ seed: 'driver/bad', hands: 2, styles: ['balanced', 'tight'], decide: bad });
    expect(r.hands).toBe(2);
    const reasons = new Set(r.failures.map((f) => f.reason));
    expect(reasons).toEqual(new Set(['raise out of range', 'the table did not apply the decision as given']));
    // One of each per decision: nothing was absorbed silently.
    for (const why of reasons) expect(r.failures.filter((f) => f.reason === why)).toHaveLength(r.decisions);
  });
});
