// The tab's active friend room (design-handoff 4.1, AC-14). R-01 opens the host client on /app and the table shows
// on /host; a guest's client is made on /join. Route components come and go with navigation, so the client lives
// here, above the router (App.tsx), and only these end it:
//   end()        Leave, an R-04 / R-05 / R-07 exit, Cancel on R-03 — dispose() exactly once, then forget it;
//   begin()      a new room replaces the old one (the old client is disposed first);
//   unmount      the app going away.
// dispose() gives the tab's shared dealer Worker back (session 2-1 AC-20), so practice after a friend room reuses it.
// The provider holds no snapshot: screens subscribe to the client themselves (useTableClient).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RoomSettings } from '@checky/engine/protocol';
import type { HostTableClient, TableClient } from '@/session';

export type ActiveRoom =
  | { role: 'host'; client: HostTableClient; settings: RoomSettings }
  | { role: 'guest'; client: TableClient; code: string };

export interface TableSession {
  room: ActiveRoom | null;
  begin(room: ActiveRoom): void;
  end(): void;
}

const TableSessionContext = createContext<TableSession | null>(null);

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
    if (old !== null && old.client !== next.client) old.client.dispose();
    setRoom(next);
  }, []);
  useEffect(
    () => () => {
      current.current?.client.dispose();
      current.current = null;
    },
    [],
  );
  const value = useMemo(() => ({ room, begin, end }), [room, begin, end]);
  return <TableSessionContext.Provider value={value}>{children}</TableSessionContext.Provider>;
}

export function useTableSession(): TableSession {
  const value = useContext(TableSessionContext);
  if (value === null) throw new Error('useTableSession must be used inside TableSessionProvider');
  return value;
}
