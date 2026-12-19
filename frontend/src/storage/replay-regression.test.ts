// Story 4-1 AC-7 (US32 AC2-AC3; sync 6 R2-N1): 102 records made by the R0-R2 paths (practice, friend host and guest
// devices, arena, three-level side pots, returned chips, splits, showdowns, bot reveals) plus the two R2-N1 shapes
// (a spectator record of a guest seated between hands; a bot removed mid-hand filled from its reveal), and the same
// records after export -> wipe -> import: all 204 replay to their recorded result, the last frame's stacks and pots
// are the record's, and the frames show no card but my own, the shown ones and the revealed bots'.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { replayFrames, verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { stamped } from './testing';

const T0 = Date.parse('2026-12-07T00:00:00.000Z');

/** The regression set, guest-device records under their own ids (same hand ids as the host's), playedAt stamped. */
function regression(): { rec: HandRecordV1; seen: Set<string>; source: string }[] {
  return regressionRecords('replay').map((x, i) => ({ ...x, rec: x.source === 'friend-guest' ? cloneRecord(x.rec, i, T0 + i * 1_000) : stamped(x.rec, T0 + i * 1_000) }));
}

/** The 102 originals and the 102 read back after export -> wipe -> import. */
async function roundTripped(): Promise<{ original: ReturnType<typeof regression>; imported: HandRecordV1[] }> {
  const original = regression();
  const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
  for (const x of original) await storage.hands.put(x.rec);
  const blob = await storage.exportAll();
  await storage.wipeAll();
  expect(await storage.importAll(blob)).toMatchObject({ added: original.length, skippedDuplicate: 0 });
  const imported = await Promise.all(original.map(async (x) => (await storage.hands.get(x.rec.id))!));
  return { original, imported };
}

const cardsOf = (rec: HandRecordV1): Set<string> =>
  new Set([...(rec.me.holeCards ?? []), ...rec.showdown.flatMap((s) => s.cards), ...rec.botReveals.flatMap((b) => b.holeCards)]);

describe('AC-7 replay regression (200+ records, R2-N1 shapes included)', () => {
  it('the set has the variety the AC asks for', () => {
    const recs = regression();
    const count = (f: (r: HandRecordV1) => boolean) => recs.filter((x) => f(x.rec)).length;
    expect(recs).toHaveLength(102);
    expect(count((r) => r.pots.length >= 3)).toBeGreaterThan(0); // side pots, three levels
    expect(count((r) => r.returned.length > 0)).toBeGreaterThan(0);
    expect(count((r) => r.pots.some((p) => p.winners.length > 1))).toBeGreaterThan(0); // split
    expect(count((r) => r.showdown.length > 0)).toBeGreaterThan(0);
    expect(count((r) => r.botReveals.length > 0)).toBeGreaterThan(0);
    expect(count((r) => r.mode === 'arena')).toBe(20);
    expect(count((r) => r.botChat.length > 0)).toBeGreaterThan(0);
    const spectator = recs.filter((x) => x.source === 'spectator');
    expect(spectator).toHaveLength(1);
    expect(spectator[0]!.rec.me).toEqual({ seat: null, holeCards: null });
    expect(spectator[0]!.rec.seats.some((s) => s.kind === 'human' && s.name === '')).toBe(true);
    const removed = recs.filter((x) => x.source === 'removed-bot');
    expect(removed).toHaveLength(1);
    expect(removed[0]!.rec.seats.find((s) => s.seat === 1)).toMatchObject({ kind: 'bot', name: 'Claude', bot: { engine: 'llm', label: 'Claude' } });
  });

  it('original and imported: verifyReplay ok, last frame = endStacks and pots, frame cards only the known ones, no leak', async () => {
    const { original, imported } = await roundTripped();
    expect(imported.map((r) => r.id)).toEqual(original.map((x) => x.rec.id));
    for (const [i, rec] of [...original.map((x) => x.rec), ...imported].entries()) {
      const x = original[i % original.length]!;
      expect(rec).toEqual(x.rec); // the import gave back the same value
      expect(verifyReplay(rec), `${x.source} ${i}`).toEqual({ ok: true });
      const frames = replayFrames(rec);
      const last = frames.at(-1)!;
      expect(last.street).toBe('COMPLETE');
      expect(last.seats.map((s) => ({ seat: s.seat, stack: s.stack }))).toEqual(rec.endStacks);
      expect(last.pots.reduce((a, p) => a + p.amount, 0)).toBe(rec.pots.reduce((a, p) => a + p.amount, 0));
      const known = cardsOf(rec);
      for (const f of frames) for (const s of f.seats) for (const c of s.cards ?? []) expect(known.has(c)).toBe(true);
      if (rec.mode === 'arena') {
        // the spectator saw every bot: every dealt seat is revealed and shows its cards in the frames
        expect(rec.botReveals.map((b) => b.seat).sort()).toEqual(rec.seats.map((s) => s.seat).sort());
        expect(last.seats.every((s) => s.cards !== null)).toBe(true);
      }
      expect(collectCardLeaks(rec, x.seen)).toEqual([]);
    }
  }, 30_000);
});
