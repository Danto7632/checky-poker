// The storage backend: IndexedDB through idb (storage.idb.v1), or an in-memory twin when IndexedDB cannot be
// opened (E-STO-UNAVAILABLE — private mode, policy). Both implement the same small Backend so profile, device,
// settings, hands, export and import are written once. The memory twin loses everything when the tab closes; the
// game still works (SC3).
//
// Transaction rule for every IndexedDB method here (idb README): between the start and the end of a transaction only
// IndexedDB requests are awaited — awaiting anything else lets the transaction auto-commit half done.
import { wrap, type DBSchema, type IDBPDatabase } from 'idb';
import type { HandRecordV1, HandSummary, RecordMode } from '@checky/engine/record';
import { DB_NAME, DB_VERSION, runMigrations } from './migrations';
import { mapWriteError } from './errors';

export interface HandRow {
  id: string;
  v: 1;
  playedAt: string;
  mode: RecordMode;
  fav: 0 | 1;
  summary: HandSummary;
  body: HandRecordV1;
}

export type KvStore = 'meta' | 'device' | 'profile' | 'settings';
export type KvRow = { key: string } & Record<string, unknown>;

/** (playedAt, id) of the last row of a page — rows are ordered by playedAt desc, then id desc. */
export type ListCursor = readonly [playedAt: string, id: string];

export interface HandQuery {
  mode: RecordMode | null;
  /** true = fav 1 rows only. */
  favorite: boolean;
  /** Rows strictly after this position (in list order); null = from the newest. */
  after: ListCursor | null;
  limit: number;
}

/** What importAll writes in its one transaction. Rows are already checked and unique by id. */
export interface ImportWrite {
  rows: readonly HandRow[];
  /** Ids from the file to mark fav = 1 — new rows and rows already stored alike. */
  favorites: ReadonlySet<string>;
  /** null = leave the stored row as it is. */
  profile: KvRow | null;
  settings: KvRow | null;
}

export interface Backend {
  readonly kind: 'idb' | 'memory';
  get(store: KvStore, key: string): Promise<KvRow | undefined>;
  put(store: KvStore, row: KvRow): Promise<void>;
  /** Atomic get-or-create (one transaction), so two first-time callers cannot create two device secrets. */
  getOrCreate(store: KvStore, key: string, make: () => KvRow): Promise<KvRow>;
  /** Read-merge-write in one readwrite transaction (put_rule: keep the stored fav and coaching). */
  putHand(row: HandRow, merge: (prev: HandRow | undefined, next: HandRow) => HandRow): Promise<void>;
  /** Read-change-write of one stored row in one readwrite transaction; false (nothing written) when the id is absent. */
  updateHand(id: string, change: (row: HandRow) => HandRow): Promise<boolean>;
  getHand(id: string): Promise<HandRow | undefined>;
  listHands(q: HandQuery): Promise<HandRow[]>;
  countHands(): Promise<number>;
  /** One readonly transaction over profile, settings and hands; `visit` runs synchronously for every hand row. */
  readAll(visit: (row: HandRow) => void): Promise<{ profile: KvRow | undefined; settings: KvRow | undefined }>;
  /** One readwrite transaction over profile, settings and hands. Any failure aborts it: nothing changes. */
  importRows(w: ImportWrite): Promise<{ added: number }>;
  /** Releases the connection (wipe, version change). The object must not be used afterwards. */
  close(): void;
}

interface CheckyDb extends DBSchema {
  meta: { key: string; value: KvRow };
  device: { key: string; value: KvRow };
  profile: { key: string; value: KvRow };
  settings: { key: string; value: KvRow };
  hands: {
    key: string;
    value: HandRow;
    indexes: { by_time: string; by_mode_time: [string, string]; by_fav_time: [number, string] };
  };
}

export interface OpenHooks {
  /** This open waits on another tab's older connection that does not close (E-STO-BLOCKED). */
  onBlocked(): void;
  /**
   * The connection is gone and must not be used again — another tab deletes (`upgradedTo` null) or upgrades
   * (`upgradedTo` = its version) the database (versionchange; closed here at once so that tab is not blocked), or the
   * browser closed it (null).
   */
  onClosed(upgradedTo: number | null): void;
}

/** Opens `checky` v1 with an injectable factory (tests pass a fresh fake-indexeddb IDBFactory). */
export async function openIdbBackend(factory: IDBFactory, hooks: OpenHooks): Promise<Backend> {
  const request = factory.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = (e) => runMigrations(request.result, request.transaction!, e.oldVersion, e.newVersion ?? DB_VERSION);
  request.onblocked = () => hooks.onBlocked();
  const raw = await new Promise<IDBDatabase>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
  });
  let gone = false;
  const lost = (upgradedTo: number | null): void => {
    if (gone) return;
    gone = true;
    hooks.onClosed(upgradedTo);
  };
  raw.onversionchange = (e) => {
    raw.close();
    lost(e.newVersion);
  };
  raw.onclose = () => lost(null); // only when the browser closes it (storage cleared, disk error), never by close()
  return idbBackend(wrap(raw) as IDBPDatabase<CheckyDb>, () => {
    gone = true; // our own close: not a loss to report
    raw.close();
  });
}

/** Ids per readAll batch: getAll in key-ordered slices instead of one 40 MB array (AP8) or a cursor step per row. */
const EXPORT_BATCH = 500;

/** The part of an idb index cursor listHands uses (the three indexes have different idb cursor types). */
type RowCursor = { readonly value: HandRow; continue(): Promise<RowCursor | null> };

function idbBackend(db: IDBPDatabase<CheckyDb>, close: () => void): Backend {
  const write = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      return mapWriteError(e);
    }
  };
  return {
    kind: 'idb',
    get: (store, key) => db.get(store, key),
    put: (store, row) => write(async () => void (await db.put(store, row))),
    getOrCreate: (store, key, make) =>
      write(async () => {
        const tx = db.transaction(store, 'readwrite');
        // make() is synchronous: awaiting anything else inside the transaction would let it auto-commit.
        const existing = await tx.store.get(key);
        const row = existing ?? make();
        if (existing === undefined) await tx.store.put(row);
        await tx.done;
        return row;
      }),
    putHand: (row, merge) =>
      write(async () => {
        const tx = db.transaction('hands', 'readwrite');
        const prev = await tx.store.get(row.id);
        await tx.store.put(merge(prev, row));
        await tx.done;
      }),
    updateHand: (id, change) =>
      write(async () => {
        const tx = db.transaction('hands', 'readwrite');
        const prev = await tx.store.get(id);
        if (prev !== undefined) await tx.store.put(change(prev));
        await tx.done;
        return prev !== undefined;
      }),
    getHand: (id) => db.get('hands', id),
    listHands: async ({ mode, favorite, after, limit }) => {
      // Index per filter (data-model AP2-AP4), all walked newest first ('prev'). Inside one index key, IndexedDB
      // orders by primary key, so equal playedAt rows come id-descending — the same total order every filter uses.
      // Favourite + mode walks by_fav_time and checks the mode here: favourites are hand-picked and few, so the walk
      // is bounded by them (walking by_mode_time instead read ~6,400 rows for one page at 10k hands: 1.7 s).
      const store = db.transaction('hands').store;
      const hi = after?.[0] ?? '\uffff'; // above every ISO time
      let cursor: RowCursor | null;
      if (favorite) cursor = await store.index('by_fav_time').openCursor(IDBKeyRange.bound([1, ''], [1, hi]), 'prev');
      else if (mode !== null) cursor = await store.index('by_mode_time').openCursor(IDBKeyRange.bound([mode, ''], [mode, hi]), 'prev');
      else cursor = await store.index('by_time').openCursor(after === null ? null : IDBKeyRange.upperBound(hi), 'prev');
      const out: HandRow[] = [];
      for (; cursor !== null && out.length < limit; cursor = await cursor.continue()) {
        const row = cursor.value;
        // ponytail: rows sharing the cursor's playedAt are stepped over one by one, and favourite + mode filters the
        // mode while walking every favourite (no [fav, mode, playedAt] index in v1); fine while equal timestamps are
        // rare and favourites number in the hundreds. If that page's p95 goes over 100 ms (AP4), jump with
        // IDBCursor.continuePrimaryKey (fake-indexeddb 6.2.7 has it) and add the index in a DB v2 migration step.
        if (after !== null && row.playedAt === after[0] && row.id >= after[1]) continue;
        if (mode !== null && row.mode !== mode) continue;
        out.push(row);
      }
      return out;
    },
    countHands: () => db.count('hands'),
    readAll: async (visit) => {
      const tx = db.transaction(['profile', 'settings', 'hands'], 'readonly');
      const profile = await tx.objectStore('profile').get('me');
      const settings = await tx.objectStore('settings').get('app');
      const hands = tx.objectStore('hands');
      for (let after: string | null = null; ; ) {
        const batch: HandRow[] = await hands.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), EXPORT_BATCH);
        for (const row of batch) visit(row);
        if (batch.length < EXPORT_BATCH) break;
        after = batch[batch.length - 1]!.id;
      }
      await tx.done;
      return { profile, settings };
    },
    importRows: async (w) => {
      const tx = db.transaction(['profile', 'settings', 'hands'], 'readwrite');
      // Every request promise (and tx.done) gets a handler at once: after an abort they all reject, and only the
      // first failure is reported.
      const pending: Promise<unknown>[] = [];
      const track = (p: Promise<unknown>): void => {
        p.catch(() => undefined);
        pending.push(p);
      };
      const done = tx.done;
      done.catch(() => undefined);
      try {
        const hands = tx.objectStore('hands');
        const stored = new Set(await hands.getAllKeys());
        let added = 0;
        // Requests are queued without awaiting each one; the transaction commits after the last succeeds.
        for (const row of w.rows) {
          const fav = w.favorites.has(row.id);
          if (!stored.has(row.id)) {
            track(hands.put(fav ? { ...row, fav: 1 } : row));
            added += 1;
          } else if (fav) {
            // Already here (skipped), but the file marks it a favourite: set fav on the stored row (ERD 5 import_rules).
            track(hands.get(row.id).then((prev) => (prev !== undefined && prev.fav !== 1 ? hands.put({ ...prev, fav: 1 }) : undefined)));
          }
        }
        if (w.profile !== null) track(tx.objectStore('profile').put(w.profile));
        if (w.settings !== null) track(tx.objectStore('settings').put(w.settings));
        await Promise.all(pending);
        await done;
        return { added };
      } catch (e) {
        try {
          tx.abort();
        } catch {
          // already aborted by the failed request (or finished): nothing to undo
        }
        await done.catch(() => undefined); // returns only once the abort has rolled everything back
        return mapWriteError(e);
      }
    },
    close,
  };
}

const newestFirst = (a: HandRow, b: HandRow): number => (a.playedAt === b.playedAt ? (a.id < b.id ? 1 : -1) : a.playedAt < b.playedAt ? 1 : -1);

export function createMemoryBackend(): Backend {
  const kv = new Map<string, KvRow>();
  let hands = new Map<string, HandRow>();
  const k = (store: KvStore, key: string) => `${store}\u0000${key}`;
  // structuredClone keeps the same "stored copy" semantics as IndexedDB: callers cannot mutate stored rows.
  const copy = <T>(v: T): T => structuredClone(v);
  return {
    kind: 'memory',
    get: async (store, key) => {
      const row = kv.get(k(store, key));
      return row === undefined ? undefined : copy(row);
    },
    put: async (store, row) => {
      kv.set(k(store, row.key), copy(row));
    },
    getOrCreate: async (store, key, make) => {
      const existing = kv.get(k(store, key));
      if (existing !== undefined) return copy(existing);
      const row = make();
      kv.set(k(store, key), copy(row));
      return copy(row);
    },
    putHand: async (row, merge) => {
      hands.set(row.id, copy(merge(hands.get(row.id), row)));
    },
    updateHand: async (id, change) => {
      const prev = hands.get(id);
      if (prev !== undefined) hands.set(id, copy(change(copy(prev))));
      return prev !== undefined;
    },
    getHand: async (id) => {
      const row = hands.get(id);
      return row === undefined ? undefined : copy(row);
    },
    listHands: async ({ mode, favorite, after, limit }) =>
      [...hands.values()]
        .filter((r) => (mode === null || r.mode === mode) && (!favorite || r.fav === 1))
        .sort(newestFirst)
        .filter((r) => after === null || r.playedAt < after[0] || (r.playedAt === after[0] && r.id < after[1]))
        .slice(0, limit)
        .map(copy),
    countHands: async () => hands.size,
    readAll: async (visit) => {
      for (const id of [...hands.keys()].sort()) visit(copy(hands.get(id)!)); // primary-key order, as IndexedDB
      const profile = kv.get(k('profile', 'me'));
      const settings = kv.get(k('settings', 'app'));
      return { profile: profile && copy(profile), settings: settings && copy(settings) };
    },
    importRows: async (w) => {
      // Built on a copy and swapped in at the end, so the memory twin is all-or-nothing too.
      const next = new Map(hands);
      let added = 0;
      for (const row of w.rows) {
        const prev = next.get(row.id);
        const fav = w.favorites.has(row.id);
        if (prev === undefined) {
          next.set(row.id, copy(fav ? { ...row, fav: 1 } : row));
          added += 1;
        } else if (fav && prev.fav !== 1) next.set(row.id, { ...prev, fav: 1 });
      }
      hands = next;
      if (w.profile !== null) kv.set(k('profile', 'me'), copy(w.profile));
      if (w.settings !== null) kv.set(k('settings', 'app'), copy(w.settings));
      return { added };
    },
    close: () => undefined,
  };
}
