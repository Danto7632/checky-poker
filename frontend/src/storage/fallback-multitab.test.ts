// Story 4-1 AC-9 (review m6 -> option ①): with no IndexedDB the six R3 APIs keep their meaning on the memory backend;
// with two tabs on one database, a wipe in tab B closes tab A's connection and A's NEXT call reopens and sees the new
// empty database — no memory switch, no lasting E-STO-BLOCKED, nothing stuck. A newer database version opened
// elsewhere is the one case this (older) tab cannot follow: E-STO-BLOCKED and memory until reload.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, coachingFor, fileOf, openRaw, stamped } from './testing';

const recs = regressionRecords('multitab')
  .filter((x) => x.source === 'practice' || x.source === 'arena')
  .slice(0, 12)
  .map((x, i) => stamped(x.rec, Date.parse('2026-12-09T00:00:00.000Z') + i * 1_000));

describe('AC-9 memory backend (E-STO-UNAVAILABLE): the same meaning for list, favourite, coaching, export, import, wipe', () => {
  it('round trip and filters behave as on IndexedDB', async () => {
    const mem = createStorage({ indexedDB: undefined, localStorage: new MemoryWebStorage(), sessionStorage: new MemoryWebStorage() });
    expect(mem.issue()).toBe('E-STO-UNAVAILABLE');
    for (const r of recs) await mem.hands.put(r);
    await mem.hands.setFavorite(recs[2]!.id, true);
    await mem.hands.attachCoaching(recs[4]!.id, coachingFor(recs[4]!));
    expect((await mem.hands.list({ favorite: true })).items.map((x) => x.id)).toEqual([recs[2]!.id]);
    expect((await mem.hands.list({ mode: 'arena' })).items.every((x) => x.mode === 'arena')).toBe(true);
    const blob = await mem.exportAll();

    // the same file into IndexedDB gives the same content, and back into a fresh memory storage too
    const idb = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    expect(await idb.importAll(blob)).toMatchObject({ added: 12, skippedDuplicate: 0 });
    const fromIdb = await (await idb.exportAll()).text();
    expect(fromIdb.replace(/"exportedAt":"[^"]+"/, '')).toBe((await blob.text()).replace(/"exportedAt":"[^"]+"/, ''));

    await mem.wipeAll();
    expect(await mem.hands.count()).toBe(0);
    expect(await mem.importAll(blob)).toMatchObject({ added: 12 });
    expect((await mem.hands.get(recs[4]!.id))!.coaching).toEqual(coachingFor(recs[4]!));
    expect((await mem.hands.list({ favorite: true })).items.map((x) => x.id)).toEqual([recs[2]!.id]);
    // a refused import changes nothing here either
    await expect(mem.importAll(fileOf({ format: 'checky-poker-export', formatVersion: 1, appVersion: 'a', exportedAt: '2026-12-18T00:00:00.000Z', profile: null, settings: {}, hands: [{ v: 1 }] }))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT' });
    expect(await mem.hands.count()).toBe(12);
  });
});

describe('AC-9 two tabs on one database (m6: reopen on the next call)', () => {
  it('tab B wipes: tab A reopens on its next call and lists the new empty database; issue stays null', async () => {
    const indexedDB = new IDBFactory();
    const a = createStorage({ indexedDB, localStorage: new MemoryWebStorage() });
    const b = createStorage({ indexedDB, localStorage: new MemoryWebStorage() });
    for (const r of recs) await a.hands.put(r);
    expect((await b.hands.list({})).items).toHaveLength(12);
    const seen: unknown[] = [];
    a.onIssue((i) => seen.push(i));

    await b.wipeAll(); // A's connection gets versionchange, closes at once: B is not blocked
    expect((await a.hands.list({})).items).toEqual([]);
    expect(a.issue()).toBeNull();
    expect(seen).toEqual([]);

    // A writes into the new database and B sees it: both tabs are on the same, live database again
    await a.hands.put(recs[0]!);
    expect((await b.hands.list({})).items.map((x) => x.id)).toEqual([recs[0]!.id]);
    expect((await a.device.getSecret()).length).toBe(32);
  });

  it('tab B wipes while tab A is idle; A\'s device secret is the new database\'s, not the deleted one\'s', async () => {
    const indexedDB = new IDBFactory();
    const a = createStorage({ indexedDB, localStorage: undefined });
    const b = createStorage({ indexedDB, localStorage: undefined });
    const before = await a.device.getSecret();
    await b.wipeAll();
    const afterA = await a.device.getSecret();
    const afterB = await b.device.getSecret();
    expect([...afterA]).not.toEqual([...before]);
    expect([...afterA]).toEqual([...afterB]);
  });

  it('a newer version opened in another tab: E-STO-BLOCKED at once, writes go on in memory (this tab must reload)', async () => {
    const indexedDB = new IDBFactory();
    const a = createStorage({ indexedDB, localStorage: undefined });
    await a.hands.put(recs[0]!);
    await new Promise<void>((resolve) => {
      const r = indexedDB.open('checky', 2);
      r.onupgradeneeded = () => undefined;
      r.onsuccess = () => {
        r.result.close();
        resolve();
      };
    });
    expect(a.issue()).toBe('E-STO-BLOCKED');
    await expect(a.hands.put(recs[1]!)).resolves.toBeUndefined();
    expect((await a.hands.list({})).items.map((x) => x.id)).toEqual([recs[1]!.id]); // memory, not the v2 database
    expect(a.issue()).toBe('E-STO-BLOCKED');
    // A fresh tab of this (older) code meets the newer database: the same answer.
    const c = createStorage({ indexedDB, localStorage: undefined });
    expect(await c.hands.count()).toBe(0);
    expect(c.issue()).toBe('E-STO-BLOCKED');
    // Wiping from this tab removes that newer database: back to a real (v1) database, banner cleared.
    await a.wipeAll();
    await a.hands.put(recs[2]!);
    expect(a.issue()).toBeNull();
    const raw = await openRaw(indexedDB);
    expect(raw.version).toBe(1);
    raw.close();
  });

});
