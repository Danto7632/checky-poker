// AC-8 (SS20 definitions): 31 fixed spots -> potOdds, requiredEquity, effectiveStack, spr, position, verdict,
// basis, opponents. The spots and their hand-worked expected values live in helpers/metric-rows.ts (story 4-2's
// metrics-at.test.ts replays the same spots from a hand record).
import { createSeededRng } from '@checky/engine/util';
import { describe, expect, it } from 'vitest';
import { computeMetrics } from '../src/metrics/metrics';
import { ROWS } from './helpers/metric-rows';
import { buildSpot } from './helpers/spot';

describe('SS20 metrics table (AC-8)', () => {
  it('has 31 rows covering every street, call/check spots, heads-up and 6-max, all-in opponents in and out of position', () => {
    expect(ROWS).toHaveLength(31);
  });

  it.each(ROWS)('$name', (row) => {
    const { view } = buildSpot(row.spec);
    const m = computeMetrics(view, { precision: 'display', rng: createSeededRng(row.name) });
    expect(m.potOdds).toEqual(row.potOdds);
    if (row.required === null) expect(m.requiredEquity).toBeNull();
    else expect(m.requiredEquity).toBeCloseTo(row.required, 12);
    expect(m.effectiveStack).toBe(row.effective);
    if (row.spr === null) expect(m.spr).toBeNull();
    else expect(m.spr).toBeCloseTo(row.spr, 12);
    expect(m.position).toEqual(row.position);
    expect(m.verdict).toBe(row.verdict);
    expect(m.basis).toBe('vs_random_hands');
    expect(m.equity.opponents).toBe(row.opponents);
  });
});
