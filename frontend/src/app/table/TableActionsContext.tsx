// Commands for table components (design-handoff 4.1): children get data as props and commands from this one context,
// so no component below TableScreen holds the client itself.
// `role` says who is looking: practice (the player controls the table: pause, resume, setOption), the friend-room
// host (the same pause table plus Host tools — `host`), or a guest (neither: no pause control, no host tools —
// hidden, not disabled, ui-spec T-05 "no permission"). pause/resume/setOption do nothing for a guest.
import { createContext, useContext, type ReactNode } from 'react';
import type { EngineAction, SeatIndex } from '@checky/engine/protocol';
import type { Ack, HostTableClient } from '@/session';
import { BigBlindProvider } from './chips';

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
  /** Host: the add-seat menu's AI item (AddBotSheet, or the K-01 sheet first when no key is saved — 3-3). */
  addAiBot(seat: SeatIndex | null): void;
  /** Host: remove a bot (Ack refusals are silent + a diagnostic line; the seat follows the next snapshot). */
  removeBot(seat: SeatIndex): void;
  /** Host: change a bot — model or style (AI bot) or style (house bot). */
  editBot(seat: SeatIndex): void;
  /** Whether the host's add-seat menu offers "AI bot" and if a key is saved; null = not offered. */
  aiItem: { hasKey: boolean } | null;
  /** Play comfort 3: between hands, deal at once (practice, arena, friend host); absent = not offered. */
  dealNow?: (() => void) | undefined;
  /** Friend room, watching: take this empty seat (asks now / next big blind once a game runs). Absent elsewhere. */
  sitAt?: ((seat: SeatIndex) => void) | undefined;
  /** Friend room, seated: stand up and watch (confirms when it folds a hand). Absent elsewhere. */
  standUp?: () => void;
  /** Friend room: the big screen view of the table (session only). Absent elsewhere. */
  bigScreen?: { on: boolean; toggle: () => void };
}

export const TableActionsContext = createContext<TableActions | null>(null);

/** Both contexts of a live table: its commands, and the big blind its amounts convert with (table/chips). */
export function TableContexts({ actions, bigBlind, children }: { actions: TableActions; bigBlind: number; children: ReactNode }) {
  return (
    <TableActionsContext.Provider value={actions}>
      <BigBlindProvider bigBlind={bigBlind}>{children}</BigBlindProvider>
    </TableActionsContext.Provider>
  );
}

export function useTableActions(): TableActions {
  const value = useContext(TableActionsContext);
  if (value === null) throw new Error('useTableActions must be used inside TableActionsContext');
  return value;
}
