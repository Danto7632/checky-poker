// Story 4-1 AC-8 (AP2, AP6, AP8, AP9, AP10): 10,000 records (about 3 KB each) — import into an empty database, the
// first list page (p95 of 20), a filtered page, attaching a coaching, export, and wipe. fake-indexeddb in node is a
// reference only (it is much slower than a browser's IndexedDB); the real-browser figure goes in the Dev Agent
// Record. Wall-clock targets are asserted only with CHECKY_BENCH=1 (as host/friend-bench.test.ts) so a loaded CI
// machine cannot fail the suite; correctness is asserted always.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { coachingFor, fileOf } from './testing';

const BENCH = import.meta.env.CHECKY_BENCH === '1';
const N = 10_000;
const T0 = Date.parse('2026-01-01T00:00:00.000Z');

const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;
const ms = (x: number): string => `${x.toFixed(1)} ms`;

describe('AC-8 10,000 records (fake-indexeddb reference)', () => {
  it('import <= 20 s, first page p95 <= 100 ms, coaching <= 50 ms, export <= 10 s, wipe <= 2 s', async () => {
    const base = regressionRecords('perf').map((x) => x.rec);
    const recs = Array.from({ length: N }, (_, i) => cloneRecord(base[i % base.length]!, i, T0 + i * 60_000));
    const favorites = recs.filter((_, i) => i % 50 === 0).map((r) => r.id);
    const file = fileOf({ format: 'checky-poker-export', formatVersion: 1, appVersion: 'bench', exportedAt: new Date(T0).toISOString(), profile: null, settings: {}, hands: recs, favorites });
    const avgKb = file.size / N / 1024;

    const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined, sessionStorage: undefined });
    let t = performance.now();
    expect(await storage.importAll(file)).toMatchObject({ added: N, skippedDuplicate: 0 });
    const importMs = performance.now() - t;

    const firstPage: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      t = performance.now();
      const page = await storage.hands.list({});
      firstPage.push(performance.now() - t);
      expect(page.items).toHaveLength(50);
    }
    const filtered: number[] = [];
    for (const q of [{ mode: 'arena' as const }, { favorite: true }, { mode: 'practice' as const, favorite: true }]) {
      t = performance.now();
      const page = await storage.hands.list(q);
      filtered.push(performance.now() - t);
      expect(page.items.length).toBeGreaterThan(0);
    }
    t = performance.now();
    await storage.hands.attachCoaching(recs[123]!.id, coachingFor(recs[123]!));
    const coachMs = performance.now() - t;

    t = performance.now();
    const blob = await storage.exportAll();
    const exportMs = performance.now() - t;
    expect(blob.size).toBeGreaterThan(file.size * 0.9);

    t = performance.now();
    await storage.wipeAll();
    const wipeMs = performance.now() - t;
    expect(await storage.hands.count()).toBe(0);

    console.log(
      `[AC-8] n=${N} avg=${avgKb.toFixed(2)} KB file=${(file.size / 1024 / 1024).toFixed(1)} MB · import ${ms(importMs)} · first page p95 ${ms(p95(firstPage))} (max ${ms(Math.max(...firstPage))}) · ` +
        `filtered (arena / fav / practice+fav) ${filtered.map(ms).join(' / ')} · attachCoaching ${ms(coachMs)} · export ${ms(exportMs)} (${(blob.size / 1024 / 1024).toFixed(1)} MB) · wipe ${ms(wipeMs)}`,
    );
    if (BENCH) {
      expect(importMs).toBeLessThanOrEqual(20_000);
      expect(p95(firstPage)).toBeLessThanOrEqual(100);
      expect(coachMs).toBeLessThanOrEqual(50);
      expect(exportMs).toBeLessThanOrEqual(10_000);
      expect(wipeMs).toBeLessThanOrEqual(2_000);
    }
  }, 180_000);
});
