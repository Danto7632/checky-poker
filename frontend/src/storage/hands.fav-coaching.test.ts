// Story 4-1 AC-5 (FS-HIS-5 favourites, FS-HIS-4 / US34 AC5 coaching kept): setFavorite flips the stored fav 1 -> 0
// (a number), attachCoaching stores exactly the coaching block so a reopened record needs no new LLM call, the row
// summary is untouched, an unknown id changes nothing, and anything but the coaching keys is a TypeError.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { coachingFor, dumpDb, rawHandRows, stamped } from './testing';

const rec = stamped(regressionRecords('fav').find((x) => x.source === 'practice')!.rec, Date.parse('2026-12-02T10:00:00.000Z'));

const FACTORIES: [string, () => IDBFactory | undefined][] = [
  ['IndexedDB', () => new IDBFactory()],
  ['memory backend', () => undefined],
];

describe.each(FACTORIES)('AC-5 on %s', (_name, factory) => {
  it('setFavorite true -> listed as a favourite -> false; attachCoaching -> get() returns it', async () => {
    const storage = createStorage({ indexedDB: factory(), localStorage: undefined });
    await storage.hands.put(rec);
    await storage.hands.setFavorite(rec.id, true);
    expect((await storage.hands.list({ favorite: true })).items.map((x) => x.id)).toEqual([rec.id]);
    await storage.hands.setFavorite(rec.id, false);
    expect((await storage.hands.list({ favorite: true })).items).toEqual([]);
    const coaching = coachingFor(rec, 'ja');
    await storage.hands.attachCoaching(rec.id, coaching);
    expect((await storage.hands.get(rec.id))!.coaching).toEqual(coaching);
    expect(await storage.hands.get(rec.id)).toEqual({ ...rec, coaching });
    // put_rule: the same hand saved again keeps both
    await storage.hands.setFavorite(rec.id, true);
    await storage.hands.put(rec);
    expect((await storage.hands.get(rec.id))!.coaching).toEqual(coaching);
    expect((await storage.hands.list({})).items[0]!.favorite).toBe(true);
  });

  it('an unknown id changes nothing and does not throw', async () => {
    const storage = createStorage({ indexedDB: factory(), localStorage: undefined });
    await storage.hands.put(rec);
    const before = await storage.exportAll().then((b) => b.text());
    await expect(storage.hands.setFavorite('missing', true)).resolves.toBeUndefined();
    await expect(storage.hands.attachCoaching('missing', coachingFor(rec))).resolves.toBeUndefined();
    expect(await storage.hands.count()).toBe(1);
    const after = await storage.exportAll().then((b) => b.text());
    expect(after.replace(/"exportedAt":"[^"]+"/, '')).toBe(before.replace(/"exportedAt":"[^"]+"/, ''));
  });

  it('rejects anything but the coaching keys with TypeError (a key, a chat line, a wrong type), and writes nothing', async () => {
    const storage = createStorage({ indexedDB: factory(), localStorage: undefined });
    await storage.hands.put(rec);
    const ok = coachingFor(rec);
    const bad: unknown[] = [
      { ...ok, apiKey: 'sk-TEST-0123456789abcdef' },
      { ...ok, chat: [{ seat: 1, text: 'hi' }] },
      { ...ok, items: [{ ...ok.items[0]!, key: 'x' }] },
      { ...ok, lang: 'fr' },
      { ...ok, provider: 'acme' },
      { ...ok, items: 'none' },
      { ...ok, items: [{ ...ok.items[0]!, filtered: 1.5 }] }, // review m-3 T9: a count, not any number
      { ...ok, items: [{ ...ok.items[0]!, filtered: '0' }] },
      { lang: 'en', provider: 'openai', model: 'm', createdAt: '2026-12-18T00:00:00.000Z' },
      null,
    ];
    for (const c of bad) await expect(storage.hands.attachCoaching(rec.id, c as never)).rejects.toBeInstanceOf(TypeError);
    await expect(storage.hands.setFavorite(rec.id, 1 as never)).rejects.toBeInstanceOf(TypeError);
    expect((await storage.hands.get(rec.id))!.coaching).toBeNull();
    expect((await storage.hands.list({})).items[0]!.favorite).toBe(false);
  });
});

describe('AC-5 rows (IndexedDB)', () => {
  it('fav is the number 1 then 0; the summary does not change with coaching; a reopened storage still has it', async () => {
    const indexedDB = new IDBFactory();
    const storage = createStorage({ indexedDB, localStorage: undefined });
    await storage.hands.put(rec);
    const [plain] = await rawHandRows(indexedDB);
    await storage.hands.setFavorite(rec.id, true);
    expect((await rawHandRows(indexedDB))[0]!.fav).toBe(1);
    await storage.hands.setFavorite(rec.id, false);
    expect((await rawHandRows(indexedDB))[0]!.fav).toBe(0);
    const coaching = coachingFor(rec);
    await storage.hands.attachCoaching(rec.id, coaching);
    const [row] = await rawHandRows(indexedDB);
    expect(row!.summary).toEqual(plain!.summary);
    expect(row!.body.coaching).toEqual(coaching);
    const reopened = createStorage({ indexedDB, localStorage: undefined });
    expect((await reopened.hands.get(rec.id))!.coaching).toEqual(coaching);
    expect(await dumpDb(indexedDB)).toContain('Step 2: fine.');
  });

  it('a coaching object changed by the caller afterwards does not change the stored one', async () => {
    const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    await storage.hands.put(rec);
    const coaching = coachingFor(rec);
    await storage.hands.attachCoaching(rec.id, coaching);
    coaching.items[0]!.text = 'changed';
    expect((await storage.hands.get(rec.id))!.coaching!.items[0]!.text).toBe('Step 2: fine.');
  });
});
