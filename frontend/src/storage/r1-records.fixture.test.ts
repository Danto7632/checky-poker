// Lead R3-L3 / review 4-1 o-5: records made by the R1 deployed build (efe2147) — what real users already have in
// IndexedDB — are pinned as a fixture, so a later change to the record schema, the builder or the import checks
// cannot quietly refuse them. __fixtures__/r1-builder-records.json was made once by running the R1 engine's own
// reducer -> projection -> RecordBuilder (git archive efe2147; generator in backend.md §24), nothing hand-written:
// practice hands with rule bots, both devices of a friend room, a guest leaving mid-hand (its seat recorded as
// kind 'human' with name ''), a guest queued mid-hand and one seated between hands (me.seat null).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { createStorage } from './index';
import { MemoryWebStorage, fileOf } from './testing';

const RAW = Object.values(import.meta.glob<string>('./__fixtures__/r1-builder-records.json', { query: '?raw', import: 'default', eager: true }))[0]!;
const R1: HandRecordV1[] = JSON.parse(RAW) as HandRecordV1[];
const fresh = () => createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });

describe('R1-builder records (efe2147) stay storable, importable and byte-identical', () => {
  it('the fixture holds the R1 shapes it is meant to pin', () => {
    expect(R1).toHaveLength(28);
    expect(new Set(R1.map((r) => r.appVersion))).toEqual(new Set(['efe2147']));
    expect(new Set(R1.map((r) => r.mode))).toEqual(new Set(['practice', 'friend']));
    expect(R1.filter((r) => r.seats.some((s) => s.kind === 'human' && s.name === '')).length).toBeGreaterThanOrEqual(1);
    expect(R1.filter((r) => r.me.seat === null).length).toBeGreaterThanOrEqual(1);
    expect(R1.every((r) => r.botReveals.length === 0 && r.botChat.length === 0 && r.coaching === null)).toBe(true); // R1 had neither
  });

  it('hands.put takes every one of them (the record check that now guards every write)', async () => {
    const storage = fresh();
    for (const r of R1) await storage.hands.put(r);
    expect(await storage.hands.count()).toBe(R1.length);
  });

  it('a file of them imports whole; each comes back equal; export -> import -> export gives the same bytes', async () => {
    const file = { format: 'checky-poker-export', formatVersion: 1, appVersion: 'efe2147', exportedAt: '2026-11-06T00:00:00.000Z', profile: null, settings: {}, hands: R1, favorites: [R1[3]!.id] };
    const a = fresh();
    expect(await a.importAll(fileOf(file))).toMatchObject({ added: R1.length, skippedDuplicate: 0, skippedSettings: 0 });
    for (const r of R1) expect(await a.hands.get(r.id)).toEqual(r);
    const first = await a.exportAll();
    expect(first.skippedRecords).toBe(0);
    const firstText = await first.text();
    const exported = (JSON.parse(firstText) as { hands: HandRecordV1[] }).hands;
    const byId = new Map(R1.map((r) => [r.id, JSON.stringify(r)]));
    for (const r of exported) expect(JSON.stringify(r)).toBe(byId.get(r.id)); // the stored body, unchanged
    const b = fresh();
    await b.importAll(fileOf(firstText));
    const noTime = (t: string) => t.replace(/"exportedAt":"[^"]+"/, '');
    expect(noTime(await (await b.exportAll()).text())).toBe(noTime(firstText));
  });
});
