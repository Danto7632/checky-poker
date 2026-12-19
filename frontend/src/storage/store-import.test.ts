// Lead R3-L1 (SEC-R3-02): storage guarantees "stored ⊆ importable". hands.put runs the import's record check in
// every mode and refuses what the import would refuse; exportAll writes only records the import accepts and counts
// the rest (ExportBlob.skippedRecords); importAll stays all or nothing. The records come from the production path
// (engine reducer -> projection -> protocol validator -> RecordBuilder): the four views a modified friend-room host can
// send that pass the protocol but not the import (backend.md §23.5), and the honest records of the same kind.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { summarizeRecord, type HandRecordV1 } from '@checky/engine/record';
import { hostPoisonRecords, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, dumpDb, fileOf, putRawRows, stamped } from './testing';

const T0 = Date.parse('2026-12-19T08:00:00.000Z');
const made = hostPoisonRecords('r3-l1');
// The four are one hand changed four ways: each gets its own id so they can sit side by side in one database.
const poisons = made
  .filter((x) => x.name !== 'control')
  .map((x, i) => ({ ...x, rec: { ...stamped(x.rec, T0 + i * 1_000), id: `poison${i}-${x.rec.id}`, handId: `poison${i}-${x.rec.id}` } }));
const control = stamped(made.find((x) => x.name === 'control')!.rec, T0 + 10_000);
// The honest records a guest device keeps (friend room, the guest's own seat), with their own timestamps.
const honest = regressionRecords('r3-l1')
  .filter((x) => x.source === 'friend-guest')
  .slice(0, 12)
  .map((x, i) => stamped(x.rec, T0 + 20_000 + i * 1_000));

const fresh = (indexedDB: IDBFactory | undefined = new IDBFactory()) => createStorage({ indexedDB, localStorage: new MemoryWebStorage(), sessionStorage: new MemoryWebStorage() });

describe('R3-L1 hands.put refuses what the import would refuse (every mode)', () => {
  it('the four protocol-valid host poisons are each refused with a TypeError naming the field; nothing is stored', async () => {
    expect(poisons.map((p) => p.name)).toEqual(['endStacks', 'handNo', 'smallBlind', 'humanBotInfo']);
    const storage = fresh();
    for (const p of poisons) {
      await expect(storage.hands.put(p.rec), p.name).rejects.toThrow(new TypeError(`hands.put: record refused at ${p.refusedAt}`));
    }
    expect(await storage.hands.count()).toBe(0);
    expect(storage.issue()).toBeNull(); // a refused record is not a storage problem: no banner
    await storage.hands.put(control); // the same hand, untouched
    expect(await storage.hands.count()).toBe(1);
  });

  it('a shared record the import would refuse is refused too (the check is not only for live play)', async () => {
    const storage = fresh();
    const id = `shared:${'s'.repeat(22)}`;
    const shared: HandRecordV1 = { ...control, id, handId: id, mode: 'shared', no: null, shared: { importedAt: control.playedAt, anonymized: true } };
    await storage.hands.put(shared);
    await expect(storage.hands.put({ ...shared, handId: 'another' })).rejects.toThrow(/record refused at record\.id/);
    await expect(storage.hands.put({ ...shared, shared: { importedAt: 'December 19, 2026', anonymized: true } })).rejects.toThrow(/record refused at record\.shared/);
    expect(await storage.hands.count()).toBe(1);
  });

  it('the memory twin (IndexedDB unavailable) refuses the same records', async () => {
    const storage = fresh(undefined);
    for (const p of poisons) await expect(storage.hands.put(p.rec)).rejects.toBeInstanceOf(TypeError);
    await storage.hands.put(control);
    expect(await storage.hands.count()).toBe(1);
  });

  it("a guest who played against a poisoning host still has a backup that imports (the honest hands, none lost)", async () => {
    const guest = fresh();
    for (const [i, r] of honest.entries()) {
      await guest.hands.put(r);
      if (i % 3 === 0) await expect(guest.hands.put(poisons[i % poisons.length]!.rec)).rejects.toBeInstanceOf(TypeError);
    }
    const blob = await guest.exportAll();
    expect(blob.skippedRecords).toBe(0);
    const other = fresh();
    expect(await other.importAll(blob)).toMatchObject({ added: honest.length, skippedDuplicate: 0 });
    for (const r of honest) expect(await other.hands.get(r.id)).toEqual(r);
  });
});

describe('R3-L1 exportAll writes only importable records and counts the rest', () => {
  it('records stored before this fix (written around put) are left out of the file and out of favorites; the file imports', async () => {
    const indexedDB = new IDBFactory();
    const storage = fresh(indexedDB);
    for (const r of honest) await storage.hands.put(r);
    await storage.hands.setFavorite(honest[0]!.id, true);
    // The poisons as an older build stored them, one of them a favourite.
    await putRawRows(indexedDB, poisons.map((p, i) => ({ id: p.rec.id, v: 1, playedAt: p.rec.playedAt, mode: p.rec.mode, fav: i === 0 ? 1 : 0, summary: summarizeRecord(p.rec), body: p.rec })));
    expect(await storage.hands.count()).toBe(honest.length + poisons.length);

    const blob = await storage.exportAll();
    expect(blob.skippedRecords).toBe(poisons.length);
    const file = JSON.parse(await blob.text()) as { hands: HandRecordV1[]; favorites: string[] };
    expect(file.hands.map((r) => r.id).sort()).toEqual(honest.map((r) => r.id).sort());
    expect(file.favorites).toEqual([honest[0]!.id]);

    const other = fresh();
    expect(await other.importAll(blob)).toMatchObject({ added: honest.length, skippedDuplicate: 0 });
    expect((await other.hands.list({ favorite: true })).items.map((x) => x.id)).toEqual([honest[0]!.id]);
    // Nothing was deleted from the exporting browser: the left-out records are still there (only not exported).
    expect(await storage.hands.count()).toBe(honest.length + poisons.length);
  });

  it('a stored row whose body is not a record at all is skipped, not thrown', async () => {
    const indexedDB = new IDBFactory();
    const storage = fresh(indexedDB);
    await storage.hands.put(control);
    await putRawRows(indexedDB, [{ id: 'junk', v: 1, playedAt: control.playedAt, mode: 'friend', fav: 0, summary: null, body: { v: 1, id: 'junk' } }]);
    const blob = await storage.exportAll();
    expect(blob.skippedRecords).toBe(1);
    expect(await fresh().importAll(blob)).toMatchObject({ added: 1 });
  });
});

describe('R3-L1 importAll stays all or nothing', () => {
  it.each(poisons.map((p) => [p.name, p] as const))('a file holding the %s poison is refused whole and changes nothing', async (_, p) => {
    const indexedDB = new IDBFactory();
    const storage = fresh(indexedDB);
    for (const r of honest.slice(0, 3)) await storage.hands.put(r);
    const before = await dumpDb(indexedDB);
    const file = { format: 'checky-poker-export', formatVersion: 1, appVersion: 'dev', exportedAt: new Date(T0).toISOString(), profile: null, settings: {}, hands: [...honest.slice(3, 6), p.rec], favorites: [] };
    await expect(storage.importAll(fileOf(file))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT', cause: { path: p.refusedAt!.replace('record', 'hands[3]') } });
    expect(await dumpDb(indexedDB)).toBe(before);
  });
});
