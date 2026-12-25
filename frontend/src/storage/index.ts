// storage — IndexedDB records/settings/profile/device secret + Web Storage consent/lang (api.storage.v1).
//
// createStorage() is called once by app/composition.ts (AF-17). It starts opening IndexedDB immediately and every
// async API awaits the current connection. When IndexedDB cannot be opened the same API runs on an in-memory backend
// and issue() reports E-STO-UNAVAILABLE; a quota failure rejects that one write with E-STO-QUOTA and reports it. A
// consent write that localStorage refuses also reports E-STO-UNAVAILABLE (R0-L2: consent then lasts for this tab
// only). The game never stops for storage (SC3). E-STO-UNAVAILABLE is terminal for this page: something now lives in
// memory only, and a later QUOTA/BLOCKED (or a QUOTA recovery) must not hide that from the banner.
//
// Connection lifecycle (story 4-1 AC-9, review m6 option ①): when another tab deletes the database (its wipeAll),
// this tab's connection is closed at once (so that tab is not blocked) and the NEXT call opens a new one — it sees
// the new, empty database; nothing in this tab goes dark. When another tab opens a NEWER database version, this
// (older) code cannot use it: E-STO-BLOCKED ("close other tabs and reload") and memory until the page reloads.
// E-STO-BLOCKED also shows while an open of ours waits on another tab, and goes back to null once an open succeeds.
//
// exportAll / importAll / wipeAll (story 4-1, I-21) are on the same object; their failures reject (S-02 shows them
// inline) and never go to the banner channel. A finished wipeAll is announced to the other tabs (wipe.ts, R3-L8).
import { CheckyError, isCheckyError } from '@checky/engine/util';
import { createConsentStore, createLangStore } from './consent';
import { createMemoryBackend, openIdbBackend, type Backend } from './db';
import { createDeviceStore } from './device';
import { createHandStore } from './hands';
import { DB_VERSION } from './migrations';
import { exportAll, importAll } from './porter';
import { createProfileStore } from './profile';
import { createSettingsStore } from './settings';
import type { StorageApi, StorageIssue } from './types';
import { announceWipe, deleteDatabase, removeWipeKeys } from './wipe';

export type {
  AppSettings,
  ConsentStore,
  DeviceStore,
  ExportBlob,
  HandCoaching,
  HandListItem,
  HandListOptions,
  HandStore,
  ImportOptions,
  ImportReport,
  LangStore,
  LocalProfile,
  ProfileStore,
  SettingsStore,
  ShortcutAction,
  ShortcutKeys,
  StorageApi,
  StorageIssue,
} from './types';
export { isShortcutKey } from './import-schema';
export { WIPE_CHANNEL, isWipeMessage, type WipeMessage } from './wipe';

export interface CreateStorageOptions {
  /** Test injection. An explicit `undefined` means "this browser has no IndexedDB" (memory backend). */
  indexedDB?: IDBFactory | undefined;
  localStorage?: Storage | undefined;
  /** wipeAll removes cp.session.v1 / cp.boot.v1 / cp.replay.v1 here. An explicit `undefined` = none. */
  sessionStorage?: Storage | undefined;
  /** wipeAll announces itself on this constructor's WIPE_CHANNEL. An explicit `undefined` = no announcement. */
  BroadcastChannel?: typeof BroadcastChannel | undefined;
}

/** globalThis.localStorage / sessionStorage — reading the property itself throws in some sandboxed contexts. */
function globalArea(name: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return globalThis[name];
  } catch {
    return undefined;
  }
}

function requestPersist(): void {
  const storage = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (typeof storage?.persist !== 'function') return;
  // Best effort: the browser may refuse silently; behaviour is identical either way (data-model quota).
  storage.persist().then(
    () => undefined,
    () => undefined,
  );
}

const isVersionError = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'VersionError';

export function createStorage(opts: CreateStorageOptions = {}): StorageApi {
  const factory = 'indexedDB' in opts ? opts.indexedDB : globalThis.indexedDB;
  const ls = 'localStorage' in opts ? opts.localStorage : globalArea('localStorage');
  const ss = 'sessionStorage' in opts ? opts.sessionStorage : globalArea('sessionStorage');
  const Channel = 'BroadcastChannel' in opts ? opts.BroadcastChannel : globalThis.BroadcastChannel;

  let issue: StorageIssue | null = null;
  const listeners = new Set<(i: StorageIssue | null) => void>();
  const setIssue = (next: StorageIssue | null): void => {
    if (issue === next || issue === 'E-STO-UNAVAILABLE') return;
    issue = next;
    for (const l of [...listeners]) l(next);
  };

  // IndexedDB failed to open (or does not exist): memory for the rest of the page, never retried.
  let idbBroken = factory === undefined;
  // Another tab holds a newer version: memory until reload, unless a wipe here removes that database.
  let newerElsewhere = false;
  // The open whose connection is the current one; a close reported by an older connection is ignored.
  let latest: object | null = null;

  const open = (): Promise<Backend> => {
    if (factory === undefined || idbBroken || newerElsewhere) {
      if (factory === undefined) setIssue('E-STO-UNAVAILABLE');
      return Promise.resolve(createMemoryBackend());
    }
    const token = {};
    latest = token;
    return openIdbBackend(factory, {
      onBlocked: () => setIssue('E-STO-BLOCKED'),
      onClosed: (upgradedTo) => {
        if (latest !== token) return;
        if (upgradedTo !== null && upgradedTo > DB_VERSION) {
          newerElsewhere = true;
          current = Promise.resolve(createMemoryBackend());
          setIssue('E-STO-BLOCKED');
        } else current = null; // deleted (another tab's wipe) or closed by the browser: reopen on the next call
      },
    }).then(
      (b) => {
        if (issue === 'E-STO-BLOCKED') setIssue(null);
        return b;
      },
      (e: unknown) => {
        if (isVersionError(e)) {
          newerElsewhere = true; // the database on disk is newer than this code
          setIssue('E-STO-BLOCKED');
        } else {
          idbBroken = true;
          setIssue('E-STO-UNAVAILABLE');
        }
        return createMemoryBackend();
      },
    );
  };

  let current: Promise<Backend> | null = open();
  const backend = (): Promise<Backend> => (current ??= open());

  const consent = createConsentStore(ls, () => setIssue('E-STO-UNAVAILABLE'));
  const lang = createLangStore(ls);
  const hands = createHandStore(backend, { afterFirstWrite: requestPersist });

  // The deletion in flight, shared by every wipeAll call until it settles (review m-2). A second call made while
  // another tab still blocks it must not queue a new delete request behind that one: IndexedDB would hold the new
  // request (and its `blocked` event) until the first completes, so the call would hang with no answer.
  let wiping: { deleted: Promise<void>; blocked: Promise<never> } | null = null;

  function startWipe(): { deleted: Promise<void>; blocked: Promise<never> } {
    const before = current;
    let rejectBlocked: (e: CheckyError) => void = () => undefined;
    const blocked = new Promise<never>((_, reject) => (rejectBlocked = reject));
    blocked.catch(() => undefined);
    const deleted = (async () => {
      // ① this tab's own connection first, or it would block its own deletion
      (await before)?.close();
      // ② the database, whenever this browser has IndexedDB — also when this tab failed to open it (memory twin):
      // a failed open says nothing about what an earlier visit left on disk (Michael SEC-R3-07).
      if (factory !== undefined) {
        await deleteDatabase(factory, () => rejectBlocked(new CheckyError('E-STO-BLOCKED')));
        newerElsewhere = false; // whatever version was there is gone
      }
    })();
    deleted.catch(() => undefined);
    // Every call from now on waits for the deletion, then gets a new empty database (or a new memory twin).
    // ponytail: while another tab blocks the deletion those calls wait with it (no banner: S-02 shows the wipe
    // error inline, PH-20); serve them from memory if a blocked wipe is ever seen leaving a screen waiting.
    current = deleted.then(open, open);
    const w = { deleted, blocked };
    const settled = (): void => {
      if (wiping === w) wiping = null;
    };
    deleted.then(settled, settled);
    return w;
  }

  async function wipeAll(): Promise<void> {
    // Still blocked from an earlier call: `blocked` has already rejected, so this answers E-STO-BLOCKED at once while
    // the deletion stays queued and completes when that tab lets go; the call after that finishes the wipe.
    wiping ??= startWipe();
    const { deleted, blocked } = wiping;
    let deleteFailure: { cause: unknown } | null = null;
    try {
      await Promise.race([deleted, blocked]);
    } catch (e) {
      if (isCheckyError(e) && e.code === 'E-STO-BLOCKED') throw e; // the deletion still completes once that tab closes
      deleteFailure = { cause: e };
    }
    // ③ the five non-key Web Storage entries, by name (wipe.ts). ④ in-memory overrides of consent and lang. These run
    // even when the deletion failed (review 4-1 r2 m-4): every step is tried, the first failure is reported, and
    // calling again retries what is left. Where IndexedDB refuses both open and delete, this tab's memory twin is
    // already empty, so stopping here would leave consent and lang behind with no way to finish.
    const removed = removeWipeKeys([ls, ss]);
    consent.forget();
    lang.forget();
    if (deleteFailure !== null) throw new CheckyError('E-STO-WIPE-FAILED', deleteFailure);
    if (!removed) throw new CheckyError('E-STO-WIPE-FAILED'); // calling again retries; what is gone stays gone
    announceWipe(Channel); // ⑤ only a finished wipe is announced (R3-L8)
  }

  return {
    profile: createProfileStore(backend, lang),
    device: createDeviceStore(backend),
    settings: createSettingsStore(backend),
    consent: { get: consent.get, accept: consent.accept, clear: consent.clear },
    lang: { get: lang.get, set: lang.set },
    hands: {
      ...hands,
      async put(rec) {
        try {
          await hands.put(rec);
          if (issue === 'E-STO-QUOTA') setIssue(null);
        } catch (e) {
          // Only this record is lost; the game goes on (exceptions 2.6).
          if (e instanceof CheckyError && e.code === 'E-STO-QUOTA') setIssue('E-STO-QUOTA');
          throw e;
        }
      },
    },
    exportAll: () => exportAll(backend),
    importAll: (file, o) => importAll(backend, lang, file, o),
    wipeAll,
    issue: () => issue,
    onIssue(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
