// Story 4-1 AC-11 (1.0.4-p1 MA-R1-02 — the source of the 4-3 replay and 5-3 demo hand line): rankDetail, delivered by
// 1-1 in R0, agrees with rankCode on every shown hand of the 204 regression records (originals + imported), is null
// under five cards, gives the contract's wheel and royal shapes — and is never stored: the export file and the
// imported rows carry no rankDetail result (records are unchanged; the screen computes it).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { rankCode, rankDetail, type Card, type HandRecordV1 } from '@checky/engine/record';
import { cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { rawHandRows, stamped } from './testing';

const T0 = Date.parse('2026-12-08T00:00:00.000Z');

/** Every revealed two-card hand of a record with its board: mine, the showdown's, the revealed bots'. */
const shownHands = (r: HandRecordV1): [Card, Card][] => [
  ...(r.me.holeCards === null ? [] : [r.me.holeCards]),
  ...r.showdown.map((s) => s.cards),
  ...r.botReveals.map((b) => b.holeCards),
];

describe('AC-11 rankDetail (MA-R1-02)', () => {
  it('agrees with rankCode on every shown hand of the 204 records; nothing of it is stored or exported', async () => {
    const original = regressionRecords('rank').map((x, i) => (x.source === 'friend-guest' ? cloneRecord(x.rec, i, T0 + i) : stamped(x.rec, T0 + i)));
    const indexedDB = new IDBFactory();
    const storage = createStorage({ indexedDB, localStorage: undefined });
    for (const r of original) await storage.hands.put(r);
    const blob = await storage.exportAll();
    await storage.wipeAll();
    await storage.importAll(blob);
    const imported = await Promise.all(original.map(async (r) => (await storage.hands.get(r.id))!));

    let checked = 0;
    let underFive = 0;
    for (const r of [...original, ...imported]) {
      for (const hole of shownHands(r)) {
        const cards = [...hole, ...r.board];
        const detail = rankDetail(cards);
        if (cards.length < 5) {
          expect(detail).toBeNull();
          expect(rankCode(cards)).toBeNull();
          underFive += 1;
          continue;
        }
        expect(detail).not.toBeNull();
        expect(detail!.code).toBe(rankCode(cards));
        expect(detail!.ranks.length).toBeGreaterThan(0);
        checked += 1;
      }
      // a showdown's stored rank is the same machine code
      for (const s of r.showdown) expect(rankDetail([...s.cards, ...r.board])?.code).toBe(s.rank);
    }
    console.log(`[AC-11] records ${original.length + imported.length} · shown hands with >= 5 cards ${checked} · under five ${underFive}`);
    expect(checked).toBeGreaterThan(300);
    expect(underFive).toBeGreaterThan(0);

    // Not stored: no `ranks` / `best5` / `detail` key anywhere in the file or in the imported rows.
    const fileText = await blob.text();
    const rowsText = JSON.stringify(await rawHandRows(indexedDB));
    for (const text of [fileText, rowsText]) for (const key of ['"ranks":', '"best5":', '"detail":', '"rankDetail":']) expect(text).not.toContain(key);
  });

  it('contract shapes: wheel straight ["5"], royal flush = straight_flush ["A"], under five cards null', () => {
    expect(rankDetail(['Ah', '2c', '3d', '4s', '5h'])).toEqual({ code: 'straight', ranks: ['5'] });
    expect(rankDetail(['Ah', 'Kh', 'Qh', 'Jh', 'Th', '2c', '3d'])).toEqual({ code: 'straight_flush', ranks: ['A'] });
    expect(rankDetail(['As', 'Ah', 'Kd'])).toBeNull();
    expect(rankDetail(['As', 'Ah', 'Kd', 'Kc', '2s'])).toEqual({ code: 'two_pair', ranks: ['A', 'K'] });
  });
});
