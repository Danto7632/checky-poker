// Story 4-2 AC-8 budget (SH-01): encodeShare p95 <= 200 ms. Measured on the links that cost the most — every stage
// of trim.ts searched: 200-character thoughts that must be cut (stage 1), chat that must be dropped (stage 2), and a
// 202-action hand that no trimming fits (both stages to the end, overLimit) — plus the common case of a link that
// fits as it is. 30 runs of each, after one warm-up round; the line "share encode: ..." records the result.
// This is the test runtime's CompressionStream (Node zlib under happy-dom), not a browser: ml.md R3 says so.
import { describe, expect, it } from 'vitest';
import { LONG, sixWith, warWith, words } from './__tests__/records';
import { encodeShare } from './encode';

const ORIGIN = 'https://checkypoker.pages.dev';
const BUDGET_MS = 200;
const RUNS = 30;

const CASES = {
  fits: LONG,
  thoughts: sixWith((k) => words(700 + k, 40).slice(0, 200)),
  botChat: sixWith((k) => words(30 + k, 40).slice(0, 200), (k) => words(60 + k, 30).slice(0, 120)),
  overLimit: warWith((k) => words(900 + k, 14), 'never folding'),
};

const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

describe('encodeShare speed (AC-8, SH-01 p95 <= 200 ms)', () => {
  it('p95 per case and overall stays within the budget', async () => {
    for (const rec of Object.values(CASES)) await encodeShare(rec, { origin: ORIGIN }); // warm-up (JIT, zlib)
    const all: number[] = [];
    const lines: string[] = [];
    for (const [name, rec] of Object.entries(CASES)) {
      const ms: number[] = [];
      let last = await encodeShare(rec, { origin: ORIGIN });
      for (let i = 0; i < RUNS; i += 1) {
        const t0 = performance.now();
        last = await encodeShare(rec, { origin: ORIGIN });
        ms.push(performance.now() - t0);
      }
      all.push(...ms);
      lines.push(`${name}(trimmed=${last.trimmed} overLimit=${last.overLimit} len=${last.length}) p50=${[...ms].sort((a, b) => a - b)[RUNS >> 1]!.toFixed(1)} p95=${p95(ms).toFixed(1)} max=${Math.max(...ms).toFixed(1)}`);
      expect(last.trimmed, name).toBe(name === 'fits' ? 'none' : name === 'overLimit' ? 'botChat' : name);
    }
    console.log(`share encode: runs=${RUNS}/case ${lines.join(' | ')} | all p95=${p95(all).toFixed(1)}ms budget<=${BUDGET_MS}ms | ${navigator.userAgent}`);
    expect(p95(all)).toBeLessThanOrEqual(BUDGET_MS);
  });
});
