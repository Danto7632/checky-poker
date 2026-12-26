// A-APP-UNLOAD-GUARD (api.app.v1, US16 AC1, D-B2 / M3A-17): while the host's room is open the host cannot leave by
// accident.
//   1. Tab close / reload: `beforeunload` with preventDefault() + returnValue = true (the browser shows its own
//      wording). Residual risk (contract `residual`): browsers ask only after the page had a user interaction
//      (sticky activation) and mobile browsers may not ask at all — help.host.body says so.
//   2. In-app back / link: react-router useBlocker (data router) stops the move and the caller opens R-08. Cancel =
//      reset() (stay); closing the room also stays on /host so the host sees the summary (R-07) — the move the host
//      tried is not replayed, because a room closing "after this hand" is still running.
// Both are released as soon as the room is no longer open: closed (RoomSummary arrived), failed (Worker gone, relay
// registration failed) or handed over (it runs on another device now). The beforeunload question also stands down when "Delete everything" (any tab) sends this tab
// to /app (shell/leaving.ts — contract wipe_rule); the router blocker is not involved there, that move is a document
// navigation. The hook reads that from the client itself — the contract signature (api.app.v1
// `useHostUnloadGuard(client: HostTableClient)`), so a caller cannot guard a room that already ended.
import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import type { HostTableClient } from '@/session';
import { leavingWithoutAsking } from '../shell/leaving';
import { useTableClient } from '../table/useTableClient';

export interface UnloadGuard {
  /** An in-app navigation was stopped: show R-08. */
  blocked: boolean;
  /** Stay where we are (R-08 Cancel, or after closing). */
  reset(): void;
}

export function useHostUnloadGuard(client: HostTableClient): UnloadGuard {
  const snap = useTableClient(client);
  const open = snap.closed === null && snap.conn.stage !== 'failed' && (snap.handover ?? null) === null;
  useEffect(() => {
    if (!open) return undefined;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (leavingWithoutAsking()) return; // everything was deleted: leave without the question
      e.preventDefault();
      e.returnValue = true; // legacy browsers need it set
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [open]);
  const blocker = useBlocker(open);
  return {
    blocked: blocker.state === 'blocked',
    reset: () => {
      if (blocker.state === 'blocked') blocker.reset();
    },
  };
}
