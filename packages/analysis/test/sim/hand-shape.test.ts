// Where hands between house bots end (user request 2026-12-27: some hands should end before the flop, some should be
// fought out). Before the ranges looked at the number of opponents, two balanced bots ended 96 % of their hands before
// the flop, 66 in a row. The bounds are wide on purpose: they hold the balance, not the exact numbers.
import type { BotStyle, Street } from '@checky/engine/protocol';
import { describe, expect, it } from 'vitest';
import { log } from '../helpers/io';
import { simulate } from './driver';

const HANDS = 400;
const ORDER: Street[] = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'];

function shape(styles: BotStyle[]): { preflop: number; between: number; showdown: number; streak: number } {
  // Per hand: the last street with a decision, and whether the last decision was the fold that ended it.
  const last = new Map<number, { street: Street; fold: boolean }>();
  const r = simulate({
    seed: `shape/${styles.join('-')}`,
    hands: HANDS,
    styles,
    onDecision: (d) => last.set(d.hand, { street: d.street, fold: d.decision.action === 'fold' }),
  });
  expect(r.failures).toEqual([]);
  let preflop = 0;
  let showdown = 0;
  let run = 0;
  let streak = 0;
  for (let hand = 1; hand <= HANDS; hand += 1) {
    const end = last.get(hand)!;
    if (!end.fold) showdown += 1;
    const early = end.fold && ORDER.indexOf(end.street) === 0;
    if (early) preflop += 1;
    run = early ? run + 1 : 0;
    streak = Math.max(streak, run);
  }
  return { preflop: preflop / HANDS, between: (HANDS - preflop - showdown) / HANDS, showdown: showdown / HANDS, streak };
}

describe('where hands between house bots end', () => {
  it.each([2, 3, 4, 6])('%i balanced bots: some before the flop, some after it, some at showdown', (seats) => {
    const s = shape(Array.from({ length: seats }, () => 'balanced'));
    log(`hand shape seats=${seats} preflop=${s.preflop.toFixed(2)} between=${s.between.toFixed(2)} showdown=${s.showdown.toFixed(2)} streak=${s.streak}`);
    expect(s.preflop).toBeGreaterThan(0.3);
    expect(s.preflop).toBeLessThan(0.62);
    expect(s.between).toBeGreaterThan(0.1);
    expect(s.showdown).toBeGreaterThan(0.2);
    expect(s.streak).toBeLessThan(16);
  }, 120_000);

  it('the styles still differ: aggressive bots fight more often than tight ones', () => {
    expect(shape(['aggressive', 'aggressive']).preflop).toBeLessThan(shape(['tight', 'tight']).preflop - 0.2);
  }, 120_000);
});
