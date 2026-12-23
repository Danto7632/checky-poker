// Another tab's "Delete everything" (lead R3-L8, SEC-R3-08, w5-r3-design-pre §12.5): storage posts
// {type: 'storage.wiped'} on BroadcastChannel WIPE_CHANNEL each time a wipeAll resolves, and every open tab of this
// origin hears it. This tab then does what the deleting tab did — a full reload of /app — so no screen keeps showing
// (or writing) data that is gone; consent went with the shared localStorage, so the welcome notice (G-01) comes first
// and H-01 follows it. No toast, page or banner in between (§12.5: the deleting tab's dialog already said so).
//
// Before reloading, THIS tab's sessionStorage — the deleting tab could not reach it (Web Storage is per tab) and it
// survives the reload. Every `cp.` entry goes (storage.webstorage.v1: each one is `wipe: true`), removed by prefix and
// synchronously when the message is handled, so it does not depend on any chunk (lead decision on SEC-R3C-04, option a):
//   cp.boot.v1 / cp.replay.v1   an invite or a shared link waiting in this tab (app-owned, shell/boot.ts)
//   cp.session.v1               the friend room this tab sits in; left behind, H-01 would offer "Back to the table"
//                               after everything was deleted (§12.5, SEC-R3-08 probe H, Thomas N-3)
//   cp.byok.v1.<provider>       a remember-off AI key. The key store (ai/keys) clears it on the same message, but only
//                               once its chunk has loaded; a tab before warm-up (invite confirm step, chunk in flight or
//                               failed) kept it and K-01 said "Saved" (SEC-R3C-04, MS-R3 run 2 S2). The prefix sweep
//                               names no key, so ai/keys stays the only code that spells the key prefix (lint).
// Entries of any other name are left alone. A page that loaded the game services also clears cp.session.v1 through
// session's own clearActiveGuestRoom right before the reload (D-R3C-5), which also catches a guest join that
// completes in between.
//
// A host's tab goes without the "Leave site?" question: the room's unload guard stands down first (shell/leaving.ts,
// contract A-APP-UNLOAD-GUARD wipe_rule — the room then ends by host loss).
// Idempotent: the deleting tab hears its own message too and reloads to the same place it is already going.
// No BroadcastChannel (or a constructor that throws): nothing is heard and the tab notices on its next storage read,
// as before R3-L8 — the deletion itself has already happened.
import { useEffect } from 'react';
import { isWipeMessage, WIPE_CHANNEL } from '@/storage';
import { startedGameServices } from '../composition';
import { leaveWithoutAsking } from './leaving';

export interface WipeListenerProps {
  /** location.replace (tests inject a spy). */
  reload?: (path: string) => void;
  /** Test injection; the page's own constructor by default. */
  Channel?: typeof BroadcastChannel | undefined;
}

/** What a tab does when another tab (or this one) deleted everything. Resolves once the reload was asked for. */
export async function forgetThisTab(reload: (path: string) => void): Promise<void> {
  try {
    // Names first, then removals: removing while walking key(i) would shift the indexes and skip entries.
    const names = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i) ?? '');
    for (const name of names) if (name.startsWith('cp.')) sessionStorage.removeItem(name);
  } catch {
    // sessionStorage refused (privacy settings): nothing of ours could be in it
  }
  const game = startedGameServices();
  if (game !== null) {
    await game.then(
      (g) => g.clearActiveGuestRoom(),
      () => undefined, // the chunk never loaded: no room was ever joined through it
    );
  }
  leaveWithoutAsking();
  reload('/app');
}

const replace = (path: string): void => window.location.replace(path);

export function WipeListener({ reload = replace, Channel = globalThis.BroadcastChannel }: WipeListenerProps) {
  useEffect(() => {
    if (Channel === undefined) return undefined;
    let channel: BroadcastChannel;
    try {
      channel = new Channel(WIPE_CHANNEL);
    } catch {
      return undefined;
    }
    let done = false;
    channel.onmessage = (e: MessageEvent<unknown>) => {
      if (done || !isWipeMessage(e.data)) return;
      done = true; // one reload per page, however many tabs announce
      void forgetThisTab(reload);
    };
    return () => channel.close();
  }, [reload, Channel]);
  return null;
}
