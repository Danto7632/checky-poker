// Commands for table components (design-handoff 4.1): children get data as props and commands from this one context,
// so no component below TableScreen holds the client itself.
// `role` says who is looking: practice (the player controls the table: pause, resume, setOption), the friend-room
// host (the same pause table plus Host tools — `host`), or a guest (neither: no pause control, no host tools —
// hidden, not disabled, ui-spec T-05 "no permission"). pause/resume/setOption do nothing for a guest.
import { createContext, useContext } from 'react';
import type { EngineAction, SeatIndex } from '@checky/engine/protocol';
import type { Ack, HostTableClient } from '@/session';

export type TableRole = 'practice' | 'host' | 'guest';

export interface TableActions {
  role: TableRole;
  act(action: EngineAction): Promise<Ack>;
  sit(mode: 'out' | 'in'): void;
  refill(): void;
  pause(): void;
  resume(): void;
  setOption(opt: { liveEquity?: boolean; botChatter?: boolean }): void;
  /** Leave flow owned by the screen (guest/practice: confirm when in a hand, then leave; host: R-08 close). */
  requestLeave(): void;
  /** Friend-room host commands; null for practice and guests. */
  host: HostTableClient | null;
  /** Host: open R-08 (Close room…). */
  closeRoom(): void;
  /** Host: seat a house bot (`seat` = that empty seat, null = the first free one); a full room toasts. */
  addHouseBot(seat: SeatIndex | null): void;
  /** My screen only: fold this seat's chat lines (US25 AC3). */
  toggleMute(seat: SeatIndex): void;
  /** Host: ask to remove this seat's player (the kick alertdialog). */
  askKick(seat: SeatIndex): void;
}

export const TableActionsContext = createContext<TableActions | null>(null);

export function useTableActions(): TableActions {
  const value = useContext(TableActionsContext);
  if (value === null) throw new Error('useTableActions must be used inside TableActionsContext');
  return value;
}
