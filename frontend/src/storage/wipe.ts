// A-STO-WIPE building blocks (SS24 rule 4, US37): delete the `checky` database and the non-key cp.* Web Storage
// entries, then tell the other open tabs. index.ts orders them (close this tab's connection -> delete the database ->
// remove the entries -> drop the in-memory overrides -> announce) because it owns the connection.
//
// The entries are removed BY NAME from the contract list (data-model-erd section 8, every `wipe: true` key that is
// not an API key). A prefix scan ("cp.* but not the key prefix") would need the key prefix spelled out here, and only
// ai/keys may name it (lint, T-009); the app calls keys.wipeAll() itself, first. A cp.* name that is not in this list
// is left alone on purpose — unknown keys are never deleted by guess. A new Web Storage key in the contract means
// changing this list and wipe.test.ts together.
import { DB_NAME } from './migrations';

export const WIPE_KEYS = ['cp.consent.v1', 'cp.lang.v1', 'cp.session.v1', 'cp.boot.v1', 'cp.replay.v1'] as const;

/**
 * deleteDatabase('checky'). Resolves once it is gone. `onBlocked` runs when another tab keeps a connection open — the
 * request stays queued and completes as soon as that tab closes it.
 */
export function deleteDatabase(factory: IDBFactory, onBlocked: () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('indexedDB delete failed'));
    request.onblocked = () => onBlocked();
  });
}

/** Removes every WIPE_KEYS name from each area; false when an area refused a removal (the rest are still tried). */
export function removeWipeKeys(areas: readonly (Storage | undefined)[]): boolean {
  let ok = true;
  for (const area of areas) {
    if (area === undefined) continue;
    for (const key of WIPE_KEYS) {
      try {
        area.removeItem(key);
      } catch {
        ok = false;
      }
    }
  }
  return ok;
}

/**
 * The cross-tab "everything was deleted" message (lead R3-L8, SEC-R3-08): posted on BroadcastChannel WIPE_CHANNEL
 * each time wipeAll resolves. Every other BroadcastChannel object of this origin with that name receives it — the
 * spec skips only the posting object, so a listener in the tab that wiped gets it too and must be idempotent. The
 * key store drops its memory and session keys; the app goes back to H-01. Storage in a receiving tab needs nothing:
 * its connection was closed by the deletion and its next call opens the new, empty database (story 4-1 AC-9).
 * ai may not import storage, so it spells the name and the type out; keep them in step with these two literals.
 */
export const WIPE_CHANNEL = 'checky';
export interface WipeMessage {
  type: 'storage.wiped';
}

export const isWipeMessage = (data: unknown): data is WipeMessage =>
  typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'storage.wiped';

/**
 * Posts the message from a channel opened for it and closes that channel (messages already posted are still
 * delivered). Best effort: without BroadcastChannel, or when posting throws, the other tabs are not told — the wipe
 * itself has already succeeded, and their next storage call reopens the empty database anyway.
 */
export function announceWipe(Channel: typeof BroadcastChannel | undefined): void {
  if (Channel === undefined) return;
  try {
    const channel = new Channel(WIPE_CHANNEL);
    try {
      channel.postMessage({ type: 'storage.wiped' } satisfies WipeMessage);
    } finally {
      channel.close();
    }
  } catch {
    // a context without a working BroadcastChannel (see above)
  }
}
