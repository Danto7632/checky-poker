// Story 4-1 AC-4 (US31 AC1 carry-over, AC3/AC4): hands.list filters (mode, favourite, both), newest-first paging with
// an opaque cursor (no overlap, no gap, equal playedAt ordered by id), the limit cut at 50, the HandListItem shape,
// zero network use and no card the recording viewer did not see. The same queries run on the memory backend.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HandRecordV1, RecordMode } from '@checky/engine/record';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { asShared, rawHandRows } from './testing';
import type { StorageApi } from './types';

const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const base = regressionRecords('list');
const pick = (source: string) => base.filter((x) => x.source === source);

/** 65 records — practice 30, friend 20, arena 10, shared 5 — with two pairs of equal playedAt; 8 favourites. */
function dataset(): { recs: HandRecordV1[]; seen: Map<string, Set<string>>; favs: string[] } {
  const seen = new Map<string, Set<string>>();
  const recs: HandRecordV1[] = [];
  let n = 0;
  const add = (src: { rec: HandRecordV1; seen: Set<string> }, transform: (r: HandRecordV1) => HandRecordV1 = (r) => r) => {
    n += 1;
    const rec = transform(cloneRecord(src.rec, n, T0 + n * 60_000));
    recs.push(rec);
    seen.set(rec.id, src.seen);
  };
  for (let i = 0; i < 30; i += 1) add(pick('practice')[i % 40]!);
  for (let i = 0; i < 20; i += 1) add([...pick('friend-host'), ...pick('friend-guest')][i]!);
  for (let i = 0; i < 10; i += 1) add(pick('arena')[i]!);
  for (let i = 0; i < 5; i += 1) add(pick('practice')[i]!, (r) => asShared(r, i));
  // Two pairs share a timestamp: ids must order them (descending), deterministically.
  recs[10] = { ...recs[10]!, playedAt: recs[11]!.playedAt };
  recs[40] = { ...recs[40]!, playedAt: recs[41]!.playedAt };
  const favs = [recs[0]!, recs[5]!, recs[31]!, recs[32]!, recs[52]!, recs[55]!, recs[58]!, recs[62]!].map((r) => r.id);
  return { recs, seen, favs };
}

const order = (rs: HandRecordV1[]) =>
  [...rs].sort((a, b) => (a.playedAt === b.playedAt ? (a.id < b.id ? 1 : -1) : a.playedAt < b.playedAt ? 1 : -1)).map((r) => r.id);

async function filled(storage: StorageApi, d: ReturnType<typeof dataset>): Promise<void> {
  for (const r of d.recs) await storage.hands.put(r);
  for (const id of d.favs) await storage.hands.setFavorite(id, true);
}

async function all(storage: StorageApi, q: Parameters<StorageApi['hands']['list']>[0] = {}): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 200; page += 1) {
    const r = await storage.hands.list({ ...q, ...(cursor === undefined ? {} : { cursor }) });
    ids.push(...r.items.map((x) => x.id));
    if (r.next === null) return ids;
    cursor = r.next;
  }
  throw new Error('no last page');
}

afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['IndexedDB', () => createStorage({ indexedDB: new IDBFactory(), localStorage: undefined })],
  ['memory backend', () => createStorage({ indexedDB: undefined, localStorage: undefined })],
] as const)('AC-4 hands.list on %s', (_name, make) => {
  it('pages newest first: 50 + next, then 15 + null, no overlap, no gap; equal playedAt by id descending', async () => {
    const d = dataset();
    const storage = make();
    await filled(storage, d);
    const p1 = await storage.hands.list({});
    expect(p1.items).toHaveLength(50);
    expect(p1.next).toEqual(expect.any(String));
    const p2 = await storage.hands.list({ cursor: p1.next! });
    expect(p2.items).toHaveLength(15);
    expect(p2.next).toBeNull();
    expect([...p1.items, ...p2.items].map((x) => x.id)).toEqual(order(d.recs));
    expect(new Set([...p1.items, ...p2.items].map((x) => x.id)).size).toBe(65);
    // A page boundary inside an equal-time pair still neither repeats nor skips.
    for (const limit of [1, 3, 7, 11]) expect(await all(storage, { limit })).toEqual(order(d.recs));
  });

  it('mode, favourite and both: 20 friend, 8 favourites, the intersection; paging works inside a filter', async () => {
    const d = dataset();
    const storage = make();
    await filled(storage, d);
    for (const [mode, n] of [['practice', 30], ['friend', 20], ['arena', 10], ['shared', 5]] as [RecordMode, number][]) {
      const ids = await all(storage, { mode, limit: 7 });
      expect(ids).toHaveLength(n);
      expect(ids).toEqual(order(d.recs.filter((r) => r.mode === mode)));
    }
    expect(await all(storage, { favorite: true, limit: 3 })).toEqual(order(d.recs.filter((r) => d.favs.includes(r.id))));
    expect(await all(storage, { favorite: true })).toHaveLength(8);
    const arenaFavs = order(d.recs.filter((r) => r.mode === 'arena' && d.favs.includes(r.id)));
    expect(arenaFavs.length).toBeGreaterThan(0);
    expect(await all(storage, { mode: 'arena', favorite: true, limit: 1 })).toEqual(arenaFavs);
    // favorite: false is "no favourite filter" (the screen has no "not favourite" chip).
    expect(await all(storage, { favorite: false })).toEqual(order(d.recs));
  });

  it('limit 80 is cut to 50; 0, -1 and 1.5 are RangeError; an unknown mode or a non-boolean favourite is TypeError; a broken cursor restarts', async () => {
    const d = dataset();
    const storage = make();
    await filled(storage, d);
    expect((await storage.hands.list({ limit: 80 })).items).toHaveLength(50);
    for (const limit of [0, -1, 1.5]) await expect(storage.hands.list({ limit })).rejects.toBeInstanceOf(RangeError);
    await expect(storage.hands.list({ mode: 'tournament' as never })).rejects.toBeInstanceOf(TypeError);
    await expect(storage.hands.list({ favorite: 'yes' as never })).rejects.toBeInstanceOf(TypeError);
    const first = (await storage.hands.list({ limit: 5 })).items.map((x) => x.id);
    for (const cursor of ['garbage', '', 'WyJhIl0', btoa('[1,2]')]) {
      expect((await storage.hands.list({ cursor, limit: 5 })).items.map((x) => x.id)).toEqual(first);
    }
  });

  it('items are exactly HandListItem (hand_list_mapping) with no card the viewer did not see; zero network use', async () => {
    const fetchSpy = vi.fn();
    const wsSpy = vi.fn();
    const rtcSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('WebSocket', wsSpy);
    vi.stubGlobal('RTCPeerConnection', rtcSpy);
    const d = dataset();
    const storage = make();
    await filled(storage, d);
    const items = [...(await storage.hands.list({})).items, ...(await storage.hands.list({ mode: 'arena' })).items];
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(['bigBlind', 'botCount', 'favorite', 'id', 'mode', 'myCards', 'myNet', 'myPosition', 'playedAt']);
      expect(typeof item.favorite).toBe('boolean');
      expect(item.favorite).toBe(d.favs.includes(item.id));
      expect(collectCardLeaks(item, d.seen.get(item.id)!)).toEqual([]);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(wsSpy).not.toHaveBeenCalled();
    expect(rtcSpy).not.toHaveBeenCalled();
  });
});

describe('AC-4 index use (IndexedDB)', () => {
  it('fav is stored as the number 0|1 (an IndexedDB key cannot be a boolean)', async () => {
    const indexedDB = new IDBFactory();
    const storage = createStorage({ indexedDB, localStorage: undefined });
    const d = dataset();
    await filled(storage, d);
    const rows = await rawHandRows(indexedDB);
    expect(new Set(rows.map((r) => r.fav))).toEqual(new Set([0, 1]));
    expect(rows.filter((r) => r.fav === 1).map((r) => r.id).sort()).toEqual([...d.favs].sort());
  });
});
