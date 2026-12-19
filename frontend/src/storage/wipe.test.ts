// Story 4-1 AC-6 (SS24 rule 4, US37 AC1-AC2 with 4-3): wipeAll deletes the `checky` database and exactly the five
// non-key cp.* Web Storage entries by name — never reading or removing cp.byok.* (Stephen's, keys.wipeAll), never an
// unknown key. Afterwards the database comes back empty with a NEW device secret and consent reads null. Another tab
// holding the database -> E-STO-BLOCKED (the deletion still completes when it closes); a refused removal ->
// E-STO-WIPE-FAILED; calling again finishes the job.
// Review fixes: a second call while the deletion is still blocked rejects E-STO-BLOCKED at once instead of hanging
// (4-1 m-2); a tab whose IndexedDB open failed still deletes the database on disk (Michael SEC-R3-07, lead R3-L7); in-
// memory consent and language are dropped even when localStorage never held them (m-3 T16). R3 closing round: a
// failed deletion no longer skips the Web Storage and in-memory steps (re-review m-4); a second wipe after new writes
// empties the database again (re-review m-5 N12); a finished wipe is announced to the other tabs (lead R3-L8).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, dbExists, openRaw, stamped } from './testing';
import { WIPE_CHANNEL, WIPE_KEYS, isWipeMessage } from './wipe';

const recs = regressionRecords('wipe')
  .filter((x) => x.source === 'practice')
  .slice(0, 5)
  .map((x, i) => stamped(x.rec, Date.parse('2026-12-06T00:00:00.000Z') + i * 1_000));

function everything() {
  const indexedDB = new IDBFactory();
  const ls = new MemoryWebStorage();
  const ss = new MemoryWebStorage();
  const storage = createStorage({ indexedDB, localStorage: ls, sessionStorage: ss });
  return { indexedDB, ls, ss, storage };
}

async function seed({ storage, ls, ss }: ReturnType<typeof everything>): Promise<Uint8Array> {
  for (const r of recs) await storage.hands.put(r);
  await storage.profile.save({ nickname: 'Mina', avatarSeed: 7, lang: 'ja' }); // also cp.lang.v1
  await storage.settings.patch({ sound: true });
  storage.consent.accept(1); // cp.consent.v1
  ss.setItem('cp.session.v1', JSON.stringify({ role: 'guest', code: 'K7M2Q9XRT4' }));
  ss.setItem('cp.boot.v1', JSON.stringify({ route: '/join', secret: 'x' }));
  ss.setItem('cp.replay.v1', '1.abc');
  ss.setItem('cp.byok.v1.anthropic', JSON.stringify({ key: 'sk-TEST-0123456789abcdef' }));
  ls.setItem('cp.byok.v1.openai', JSON.stringify({ key: 'sk-TEST-0123456789abcdef' }));
  ls.setItem('cp.future.v9', 'unknown to this version');
  ls.setItem('aipot_audio_settings', '{}');
  return storage.device.getSecret();
}

describe('AC-6 wipeAll', () => {
  it('deletes the database and the five entries by name; cp.byok.* is neither read nor removed; unknown keys stay', async () => {
    const t = everything();
    const secret = await seed(t);
    t.ls.reads.length = 0;
    t.ss.reads.length = 0;
    await t.storage.wipeAll();
    expect(await dbExists(t.indexedDB)).toBe(false);
    expect(t.ls.keys()).toEqual(['aipot_audio_settings', 'cp.byok.v1.openai', 'cp.future.v9']);
    expect(t.ss.keys()).toEqual(['cp.byok.v1.anthropic']);
    expect(t.ls.getItem('cp.byok.v1.openai')).toContain('sk-TEST-'); // untouched
    t.ls.reads.length = 0;
    t.ss.reads.length = 0;
    // US37 AC2: the next visit starts at the gate; the database comes back empty with a new device secret.
    expect(t.storage.consent.get()).toBeNull();
    expect(t.storage.lang.get()).toBeNull();
    expect(await t.storage.hands.count()).toBe(0);
    expect(await t.storage.profile.get()).toBeNull();
    expect((await t.storage.settings.get()).sound).toBe(false);
    const fresh = await t.storage.device.getSecret();
    expect(fresh).toHaveLength(32);
    expect([...fresh]).not.toEqual([...secret]);
    expect(await dbExists(t.indexedDB)).toBe(true);
    expect(t.storage.issue()).toBeNull();
    expect([...t.ls.reads, ...t.ss.reads].filter((k) => k.startsWith('cp.byok'))).toEqual([]);
  });

  it('is idempotent: a second call on the wiped state succeeds and changes nothing else', async () => {
    const t = everything();
    await seed(t);
    await t.storage.wipeAll();
    await t.storage.wipeAll();
    expect(await dbExists(t.indexedDB)).toBe(false);
    expect(t.ls.keys()).toEqual(['aipot_audio_settings', 'cp.byok.v1.openai', 'cp.future.v9']);
  });

  it('another tab keeping the database open -> E-STO-BLOCKED; the deletion completes once it closes; calling again finishes', async () => {
    const t = everything();
    await seed(t);
    // An old-style tab that ignores versionchange (every Checky tab closes; this one does not).
    const stubborn = await openRaw(t.indexedDB);
    stubborn.onversionchange = () => undefined;
    await expect(t.storage.wipeAll()).rejects.toMatchObject({ code: 'E-STO-BLOCKED' });
    expect(t.ls.getItem('cp.consent.v1')).not.toBeNull(); // Web Storage is only cleared once the database is gone
    // m-2: asking again while that tab still holds it answers at once — no second request queued behind the first.
    await expect(Promise.race([t.storage.wipeAll(), new Promise((_, reject) => setTimeout(() => reject(new Error('still pending after 1 s')), 1_000))])).rejects.toMatchObject({ code: 'E-STO-BLOCKED' });
    stubborn.close();
    expect(await t.storage.hands.count()).toBe(0); // the queued deletion completes; every call waited for it (new empty DB)
    await expect(t.storage.wipeAll()).resolves.toBeUndefined(); // the retry the user makes after closing that tab
    expect(await t.storage.hands.count()).toBe(0);
    expect(t.ls.getItem('cp.consent.v1')).toBeNull();
    expect(t.storage.issue()).toBeNull(); // a wipe failure is shown inline by S-02, never on the banner channel
  });

  it('a removal the browser refuses -> E-STO-WIPE-FAILED; the rest is removed; the retry succeeds', async () => {
    const t = everything();
    await seed(t);
    t.ss.refuse.add('cp.session.v1');
    await expect(t.storage.wipeAll()).rejects.toMatchObject({ code: 'E-STO-WIPE-FAILED' });
    expect(await dbExists(t.indexedDB)).toBe(false);
    expect(t.ls.getItem('cp.consent.v1')).toBeNull();
    expect(t.ss.getItem('cp.replay.v1')).toBeNull();
    expect(t.ss.getItem('cp.session.v1')).not.toBeNull();
    t.ss.refuse.clear();
    await expect(t.storage.wipeAll()).resolves.toBeUndefined();
    expect(t.ss.keys()).toEqual(['cp.byok.v1.anthropic']);
  });

  it('a delete request that fails -> E-STO-WIPE-FAILED; the other steps still ran; storage keeps working', async () => {
    const t = everything();
    await seed(t);
    const failing = Object.create(t.indexedDB) as IDBFactory;
    failing.deleteDatabase = () => {
      throw new DOMException('nope', 'UnknownError');
    };
    const s = createStorage({ indexedDB: failing, localStorage: t.ls, sessionStorage: t.ss });
    expect(await s.hands.count()).toBe(5);
    await expect(s.wipeAll()).rejects.toMatchObject({ code: 'E-STO-WIPE-FAILED' });
    expect(await s.hands.count()).toBe(5); // the database is still there, and the API still answers
    // re-review m-4: every step is tried, so the five entries and the in-memory values are gone; calling again retries
    // the database only.
    expect(t.ls.keys()).toEqual(['aipot_audio_settings', 'cp.byok.v1.openai', 'cp.future.v9']);
    expect(t.ss.keys()).toEqual(['cp.byok.v1.anthropic']);
    expect(s.consent.get()).toBeNull();
  });

  it('re-review m-4 (P5): IndexedDB refuses both open and delete, no Web Storage — WIPE-FAILED, but nothing is left half-wiped in memory', async () => {
    const denied = new Proxy(new IDBFactory(), {
      get(target, prop) {
        if (prop === 'open' || prop === 'deleteDatabase') {
          return () => {
            const req: Record<string, unknown> = { error: new DOMException('The user denied permission to access the database.', 'UnknownError') };
            setTimeout(() => (req.onerror as (() => void) | undefined)?.(), 0);
            return req;
          };
        }
        const v: unknown = Reflect.get(target, prop, target);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const storage = createStorage({ indexedDB: denied, localStorage: undefined, sessionStorage: undefined });
    await storage.profile.save({ nickname: 'Mina', avatarSeed: 1, lang: 'ja' });
    storage.consent.accept(1);
    expect(storage.issue()).toBe('E-STO-UNAVAILABLE');
    for (let k = 0; k < 2; k += 1) {
      await expect(storage.wipeAll()).rejects.toMatchObject({ code: 'E-STO-WIPE-FAILED' }); // the disk cannot be reached
      // ...but the memory twin, consent and language all read empty (before m-4: consent and 'ja' stayed, forever)
      expect(await storage.profile.get()).toBeNull();
      expect(storage.consent.get()).toBeNull();
      expect(storage.lang.get()).toBeNull();
    }
  });

  it('re-review m-5 N12: wipe -> new records -> wipe again empties the database again (the finished wipe is not reused)', async () => {
    const t = everything();
    await seed(t);
    await t.storage.wipeAll();
    for (const r of recs.slice(0, 3)) await t.storage.hands.put(r);
    expect(await t.storage.hands.count()).toBe(3);
    await t.storage.wipeAll();
    expect(await t.storage.hands.count()).toBe(0);
  });

  it('SEC-R3-07: this tab could not open IndexedDB (memory, E-STO-UNAVAILABLE) — wipeAll still deletes the database on disk', async () => {
    const t = everything();
    await seed(t); // visit 1 wrote records, profile and a device secret to disk
    const failingOpen = new Proxy(t.indexedDB, {
      get(target, prop) {
        if (prop === 'open') {
          return () => {
            const req: Record<string, unknown> = { error: new DOMException('disk trouble', 'UnknownError') };
            setTimeout(() => (req.onerror as (() => void) | undefined)?.(), 0);
            return req;
          };
        }
        const v: unknown = Reflect.get(target, prop, target);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const visit2 = createStorage({ indexedDB: failingOpen, localStorage: t.ls, sessionStorage: t.ss });
    expect(await visit2.hands.count()).toBe(0); // memory: the open failed, not "nothing on disk"
    expect(visit2.issue()).toBe('E-STO-UNAVAILABLE');
    await visit2.wipeAll();
    expect(await dbExists(t.indexedDB)).toBe(false);
    const visit3 = createStorage({ indexedDB: t.indexedDB, localStorage: t.ls, sessionStorage: t.ss }); // after the reload
    expect(await visit3.hands.count()).toBe(0);
    expect(await visit3.profile.get()).toBeNull();
  });

  it('m-3 T16: consent and language this tab kept in memory only (localStorage refused them) read null after the wipe', async () => {
    const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined, sessionStorage: undefined });
    storage.consent.accept(1);
    storage.lang.set('ja');
    expect(storage.consent.get()).not.toBeNull();
    expect(storage.lang.get()).toBe('ja');
    await storage.wipeAll();
    expect(storage.consent.get()).toBeNull(); // the gate shows again
    expect(storage.lang.get()).toBeNull();
  });

  it('memory backend (no IndexedDB): the same meaning — data gone, entries removed', async () => {
    const ls = new MemoryWebStorage();
    const ss = new MemoryWebStorage();
    const storage = createStorage({ indexedDB: undefined, localStorage: ls, sessionStorage: ss });
    for (const r of recs) await storage.hands.put(r);
    const secret = await storage.device.getSecret();
    storage.consent.accept(1);
    await storage.wipeAll();
    expect(await storage.hands.count()).toBe(0);
    expect([...(await storage.device.getSecret())]).not.toEqual([...secret]);
    expect(storage.consent.get()).toBeNull();
    expect(storage.issue()).toBe('E-STO-UNAVAILABLE');
  });

  it('the list is the ERD section 8 non-key set, removed from both areas', () => {
    expect([...WIPE_KEYS].sort()).toEqual(['cp.boot.v1', 'cp.consent.v1', 'cp.lang.v1', 'cp.replay.v1', 'cp.session.v1']);
  });

  it('storage product sources never name the key prefix (T-009; tests may plant fake keys)', () => {
    const product = import.meta.glob(['./*.ts', '!./*.test.ts'], { eager: true, query: '?raw', import: 'default' });
    expect(Object.keys(product).length).toBeGreaterThan(5);
    for (const [file, text] of Object.entries(product)) expect([file, text]).not.toEqual([file, expect.stringMatching(/cp\.byok/)]);
  });
});

/** A BroadcastChannel double that records what was posted on which name, and whether it was closed. */
function recordingChannel() {
  const posts: { name: string; data: unknown }[] = [];
  let open = 0;
  class Recording {
    constructor(readonly name: string) {
      open += 1;
    }
    postMessage(data: unknown): void {
      posts.push({ name: this.name, data: structuredClone(data) });
    }
    close(): void {
      open -= 1;
    }
  }
  return { Channel: Recording as unknown as typeof BroadcastChannel, posts, open: () => open };
}

describe('R3-L8 a finished wipe is announced to the other tabs', () => {
  it("each resolved wipeAll posts {type: 'storage.wiped'} once on 'checky' and closes its channel", async () => {
    const r = recordingChannel();
    const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage(), sessionStorage: new MemoryWebStorage(), BroadcastChannel: r.Channel });
    await storage.hands.put(recs[0]!);
    expect(r.posts).toEqual([]); // nothing before a wipe
    await storage.wipeAll();
    expect(r.posts).toEqual([{ name: 'checky', data: { type: 'storage.wiped' } }]);
    await storage.wipeAll();
    expect(r.posts).toHaveLength(2);
    expect(r.open()).toBe(0);
    expect([WIPE_CHANNEL, isWipeMessage(r.posts[0]!.data), isWipeMessage({ type: 'other' }), isWipeMessage(null)]).toEqual(['checky', true, false, false]);
  });

  it('a wipe that rejects (WIPE-FAILED, BLOCKED) announces nothing; the retry that succeeds does', async () => {
    const r = recordingChannel();
    const t = everything();
    await seed(t);
    t.ss.refuse.add('cp.session.v1');
    const s = createStorage({ indexedDB: t.indexedDB, localStorage: t.ls, sessionStorage: t.ss, BroadcastChannel: r.Channel });
    await expect(s.wipeAll()).rejects.toMatchObject({ code: 'E-STO-WIPE-FAILED' });
    expect(r.posts).toEqual([]);

    const holder = await openRaw(t.indexedDB); // another tab that never lets go
    holder.onversionchange = () => undefined;
    t.ss.refuse.clear();
    await expect(s.wipeAll()).rejects.toMatchObject({ code: 'E-STO-BLOCKED' });
    expect(r.posts).toEqual([]);
    holder.close();
    expect(await s.hands.count()).toBe(0); // waits behind the deletion that was blocked, then sees the new database
    await s.wipeAll();
    expect(r.posts).toHaveLength(1);
  });

  it('no BroadcastChannel in this context, or one that throws: the wipe still resolves', async () => {
    const throwing = class {
      constructor() {
        throw new Error('not here');
      }
    } as unknown as typeof BroadcastChannel;
    for (const Channel of [undefined, throwing]) {
      const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage(), BroadcastChannel: Channel });
      await storage.hands.put(recs[0]!);
      await expect(storage.wipeAll()).resolves.toBeUndefined();
      expect(await storage.hands.count()).toBe(0);
    }
  });

  it("the platform BroadcastChannel delivers it to another 'checky' channel (another tab's listener)", async () => {
    expect(typeof globalThis.BroadcastChannel).toBe('function');
    const listener = new BroadcastChannel(WIPE_CHANNEL);
    try {
      const got = new Promise<unknown>((resolve) => (listener.onmessage = (e: MessageEvent) => resolve(e.data)));
      const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() }); // default: globalThis.BroadcastChannel
      await storage.wipeAll();
      expect(await got).toEqual({ type: 'storage.wiped' });
    } finally {
      listener.close();
    }
  });
});
