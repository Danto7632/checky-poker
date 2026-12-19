// Rngs for the Monte Carlo samples behind displayed numbers.
//
// createCryptoRng: live views (LiveOdds) in the metrics Worker. One of the four files allowed to call
// crypto.getRandomValues (code-structure section 5, D-S6). Values are drawn 1,024 at a time because a display
// estimate needs ~10^5 draws and one getRandomValues call per draw would dominate the budget.
//
// createDecisionRng: one decision of a hand record (review). See its doc comment.
import { createSeededRng, type Rng } from '@checky/engine/util';

export function createCryptoRng(): Rng {
  const buf = new Uint32Array(1024);
  let i = buf.length;
  return {
    nextUint32(): number {
      if (i === buf.length) {
        crypto.getRandomValues(buf);
        i = 0;
      }
      const v = buf[i]!;
      i += 1;
      return v;
    },
  };
}

/**
 * The Rng of decision `actionIndex` in record `recordId`, seeded by "<recordId>:<actionIndex>". Both review paths
 * take it — the metrics Worker for V-02 CalcGrid (computeMetricsAtAsync) and coach() on the main thread — so a Monte
 * Carlo spot gets the same sample twice and the coaching text quotes exactly the win chance the screen shows (SS22
 * rule 2 allows 0.5 points; two independent samples differed by more in 69 of 200 preflop 3-way pairs, Thomas R3
 * review M2). Seeded rather than crypto: it is a display estimate of a finished hand with nothing to keep secret,
 * and a record now shows the same estimate on every visit. A fresh Rng per decision keeps each number independent
 * of which other decisions are computed alongside it.
 */
export function createDecisionRng(recordId: string, actionIndex: number): Rng {
  return createSeededRng(`${recordId}:${actionIndex}`);
}
