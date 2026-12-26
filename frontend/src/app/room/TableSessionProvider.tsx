// The tab's active friend room (design-handoff 4.1, AC-14). R-01 opens the host client on /app and the table shows
// on /host; a guest's client is made on /join. Route components come and go with navigation, so the client lives
// here, above the router (App.tsx), and only these end it:
//   end()        Leave, an R-04 / R-05 / R-07 exit, Cancel on R-03 — dispose() exactly once, then forget it;
//   begin()      a new room replaces the old one (the old client is disposed first — a live guest leaves first);
//   unmount      the app going away.
// dispose() gives the tab's shared dealer Worker back (session 2-1 AC-20), so practice after a friend room reuses it.
// The provider holds no snapshot: screens subscribe to the client themselves (useTableClient). A host room also keeps
// the decider it was made with (3-3: its usage meter and cap banners outlive route changes like the client does).
// begin() also starts the client's chat memory (chat/chat-memory), so chat entries that arrive while no table screen is
// mounted (H-01 "Back to the table") are still pinned to the bot that was seated when they came (3-3 AC-21).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RoomSettings } from '@checky/engine/protocol';
import type { BotDecider, HostTableClient, TableClient } from '@/session';
import { chatMemory } from '../chat/chat-memory';

export type ActiveRoom =
  | { role: 'host'; client: HostTableClient; settings: RoomSettings; decider?: BotDecider }
  | { role: 'guest'; client: TableClient; code: string };

export interface TableSession {
  room: ActiveRoom | null;
  begin(room: ActiveRoom): void;
  end(): void;
  /**
   * Host handover: the old client is disposed without leave() (its seat moves with the room); next may be null.
   * `from`: only while that client is still the session's (the next screen may have begun its own already).
   */
  handoff(next: ActiveRoom | null, from?: TableClient): void;
}

const TableSessionContext = createContext<TableSession | null>(null);

/**
 * Ends a room that a new one replaces (H-01 "Play with friends" while still seated, another room's link on /join). A
 * guest who still holds a place in it gives that place up first, by the H-01 "Leave table" rule: leave() whether
 * seated, waiting for a hand or watching (ux37: cancelWait is gone). G.LEAVE frees the seat for the others — no
 * "disconnected" seat the host waits on — and clears the stored reconnect, so a reload does not rejoin the old room.
 * Not for a guest with no view yet (still joining: nothing to give up, design-pre §4.2 replaces it at once), nor one
 * already gone (closed — a caller that called leave() itself, as /join does before joining — or failed). dispose()
 * right after is safe: leave() has already stopped the client (its transport closes after the leave grace) and
 * dispose() of a stopped client adds nothing. A host is only disposed (its page is the room).
 */
function retire(room: ActiveRoom): void {
  const { view, closed, conn } = room.client.getSnapshot();
  if (room.role === 'guest' && view !== null && closed === null && conn.stage !== 'closed' && conn.stage !== 'failed') {
    // Seated, waiting for a hand or only watching: leave() tells the host, so no seat or watcher is left behind.
    void room.client.leave().catch(() => undefined);
  }
  room.client.dispose();
}

export function TableSessionProvider({ children }: { children: ReactNode }) {
  const [room, setRoom] = useState<ActiveRoom | null>(null);
  // The live value for callbacks and the unmount cleanup (state may lag one render behind).
  const current = useRef<ActiveRoom | null>(null);
  const end = useCallback(() => {
    const r = current.current;
    current.current = null;
    r?.client.dispose();
    setRoom(null);
  }, []);
  const begin = useCallback((next: ActiveRoom) => {
    const old = current.current;
    current.current = next;
    if (old !== null && old.client !== next.client) retire(old);
    chatMemory(next.client);
    setRoom(next);
  }, []);
  const handoff = useCallback((next: ActiveRoom | null, from?: TableClient) => {
    const old = current.current;
    if (from !== undefined && old?.client !== from) return;
    current.current = next;
    if (old !== null && old.client !== next?.client) old.client.dispose();
    if (next !== null) chatMemory(next.client);
    setRoom(next);
  }, []);
  useEffect(
    () => () => {
      current.current?.client.dispose();
      current.current = null;
    },
    [],
  );
  const value = useMemo(() => ({ room, begin, end, handoff }), [room, begin, end, handoff]);
  return <TableSessionContext.Provider value={value}>{children}</TableSessionContext.Provider>;
}

export function useTableSession(): TableSession {
  const value = useContext(TableSessionContext);
  if (value === null) throw new Error('useTableSession must be used inside TableSessionProvider');
  return value;
}
