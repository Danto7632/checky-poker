// Story 4-2 AC-2 (MS-R3-1, SC4, SS20-AC1): the equity golden again, this time through the review path. Each golden
// spot becomes a hand record (helpers/spot-record.ts: my decision at the end of the spot, a later action, the
// board completed to five cards, other seats' cards in showdown and botReveals) and metricsAt computes my equity
// at that decision. Reference values are the same read-only oracle fixture (equity-golden.json, the lead's
// independent implementation); nothing here is regenerated from this repository.
//
// Pass rule = api.analysis.v1 golden_rule, the same judge() as equity.golden.test.ts: exact |err| <= 1e-6 with
// null precision metadata; Monte Carlo samples >= 9,604, halfWidth95 <= 0.01, coverage >= 90% over >= 100 spots,
// every |err| <= 2 halfWidth95; edge spots (p_ref < 0.02 or > 0.98) |err| <= 2*1.96*sqrt(p(1-p)/n) + 1/n. Seeds are
// per spot (fnv1a32(spotId)) and never changed to make a run pass.
//
// The record path must also give exactly the view path's value under the same seed: equal numbers, not just
// numbers inside the same tolerance.
import { describe, expect, it } from 'vitest';
import { computeMetrics, metricsAt } from '../src/metrics/metrics';
import { judge, loadReference, loadSpots, spotRng, spotView } from './helpers/golden';
import { log } from './helpers/io';
import { buildSpot, limpedSpot } from './helpers/spot';
import { spotRecord } from './helpers/spot-record';

const spots = loadSpots();
const reference = loadReference(spots);

const rows = spots.map((spot) => {
  const spec = limpedSpot(spot.hole, spot.board, spot.opponents, false);
  // Preflop the button faces the blind (a limp is a call); on later streets the spot is checked to me.
  const { record, at } = spotRecord(spec, buildSpot(spec).legal.call === null ? 'check' : 'call', 'friend');
  return {
    spot,
    record: metricsAt(record, at, spotRng(spot)).equity,
    view: computeMetrics(spotView(spot), { precision: 'display', rng: spotRng(spot) }).equity,
  };
});
const computed = rows.map((r) => ({ spot: r.spot, m: r.record }));

describe('equity golden through metricsAt — display precision (AC-2)', () => {
  it('every spot equals the view path exactly (same function, same seed)', () => {
    for (const r of rows) expect(r.record, r.spot.id).toEqual(r.view);
  });

  it('precision metadata holds on every spot', () => {
    for (const { spot, m } of computed) {
      expect(m.opponents, spot.id).toBe(spot.opponents);
      if (m.method === 'exact') expect([m.samples, m.halfWidth95], spot.id).toEqual([null, null]);
      else {
        expect(m.samples!, spot.id).toBeGreaterThanOrEqual(9604);
        expect(m.halfWidth95!, spot.id).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('matches the independent oracle', () => {
    const values = new Map((reference?.values ?? []).map((v) => [v.id, v]));
    const j = judge(computed, values, { k: 2 });
    log(
      `golden metricsAt: spots=${computed.length} | cases=${j.exact + j.core + j.edge} exact=${j.exact} mc=${j.core} edge=${j.edge} pending=${j.pending} ` +
        `maxExactErr=${j.maxExactErr.toExponential(2)} coverage=${j.coverage === null ? '-' : (100 * j.coverage).toFixed(1)}% maxErr=${j.maxErr.toFixed(4)} ` +
        `maxErr/hw=${j.maxRatio.toFixed(2)} maxEdgeErr/tol=${j.maxEdgeRatio.toFixed(2)}`,
    );
    expect(reference, 'fixtures/equity-golden.json (lead oracle) is missing').not.toBeNull();
    expect(j.pending).toBe(0);
    expect(j.violations).toEqual([]);
    expect(j.coverage).toBeGreaterThanOrEqual(0.9);
    expect(j.core).toBeGreaterThanOrEqual(100);
  });
});
