// Test-only helpers for the storage tests (the same role as session/testing.ts): an in-memory Web Storage, raw
// IndexedDB reads that bypass the API (to compare whole databases byte for byte), and record variants. Product code
// never imports this file.
import type { HandRecordV1 } from '@checky/engine/record';
import type { HandCoaching } from './types';

/** A Web Storage area in memory. `refuse` makes removeItem/setItem throw for the given keys (failure injection). */
export class MemoryWebStorage implements Storage {
  [name: string]: unknown;
  private readonly m = new Map<string, string>();
  readonly refuse = new Set<string>();
  readonly reads: string[] = [];
  get length(): number {
    return this.m.size;
  }
  clear(): void {
    this.m.clear();
  }
  getItem(k: string): string | null {
    this.reads.push(k);
    return this.m.get(k) ?? null;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string): void {
    if (this.refuse.has(k)) throw new DOMException('refused', 'SecurityError');
    this.m.delete(k);
  }
  setItem(k: string, v: string): void {
    if (this.refuse.has(k)) throw new DOMException('refused', 'QuotaExceededError');
    this.m.set(k, String(v));
  }
  keys(): string[] {
    return [...this.m.keys()].sort();
  }
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('request failed'));
  });
}

/** True when the `checky` database exists (without opening it — opening would create an empty one). */
export async function dbExists(factory: IDBFactory): Promise<boolean> {
  return (await factory.databases()).some((d) => d.name === 'checky');
}

/** Opens `checky` raw (no version: never upgrades it). The caller closes it. */
export function openRaw(factory: IDBFactory): Promise<IDBDatabase> {
  return request(factory.open('checky'));
}

const STORES = ['device', 'hands', 'meta', 'profile', 'settings'] as const;

/**
 * Every row of every store, in key order, as one string (Uint8Array as a byte list) — two dumps are equal exactly
 * when the databases hold the same data. Throws if the database does not exist.
 */
export async function dumpDb(factory: IDBFactory): Promise<string> {
  if (!(await dbExists(factory))) throw new Error('no checky database to dump');
  const db = await openRaw(factory);
  try {
    const tx = db.transaction([...STORES], 'readonly');
    const out: Record<string, unknown[]> = {};
    for (const name of STORES) out[name] = await request(tx.objectStore(name).getAll());
    return JSON.stringify(out, (_k, v: unknown) => (v instanceof Uint8Array ? { bytes: [...v] } : v));
  } finally {
    db.close();
  }
}

/** Raw rows of the `hands` store. */
export async function rawHandRows(factory: IDBFactory): Promise<{ id: string; fav: number; summary: unknown; body: HandRecordV1 }[]> {
  const db = await openRaw(factory);
  try {
    return (await request(db.transaction('hands').objectStore('hands').getAll())) as { id: string; fav: number; summary: unknown; body: HandRecordV1 }[];
  } finally {
    db.close();
  }
}

/**
 * Writes hand rows straight into the store, around hands.put — a record saved before put checked every record (R3-L1),
 * or by another build. The database must already be open once (createStorage + any call), or it has no stores yet.
 */
export async function putRawRows(factory: IDBFactory, rows: readonly { id: string; v: 1; playedAt: string; mode: string; fav: 0 | 1; summary: unknown; body: unknown }[]): Promise<void> {
  const db = await openRaw(factory);
  try {
    const tx = db.transaction('hands', 'readwrite');
    for (const row of rows) tx.objectStore('hands').put(row);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('raw put failed'));
    });
  } finally {
    db.close();
  }
}

/** The record with playedAt stamped (the builder leaves '' and record-sink fills it). */
export function stamped(rec: HandRecordV1, atMs: number): HandRecordV1 {
  return { ...rec, playedAt: new Date(atMs).toISOString() };
}

/** A shared-record variant (mode 'shared', id 'shared:<22>', no null, shared {importedAt, anonymized}). */
export function asShared(rec: HandRecordV1, n: number): HandRecordV1 {
  const id = `shared:${`s${n}`.padEnd(22, 'x')}`;
  return { ...rec, id, handId: id, no: null, mode: 'shared', coaching: null, shared: { importedAt: rec.playedAt, anonymized: true } };
}

export function coachingFor(rec: HandRecordV1, lang: HandCoaching['lang'] = 'en'): HandCoaching {
  return {
    lang,
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    createdAt: '2026-12-18T09:00:00.000Z',
    items: rec.actions.slice(2, 4).map((a) => ({ actionIndex: a.i, text: `Step ${a.i}: fine.`, filtered: 0 })),
  };
}

/** A File holding `value` as JSON (or the given text as is). */
export function fileOf(value: unknown, name = 'checky-poker-export-20261218.json'): File {
  return new File([typeof value === 'string' ? value : JSON.stringify(value)], name, { type: 'application/json' });
}
