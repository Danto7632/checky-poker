// Where the after-hand reveal shows, as state (ui-spec T-02 placement, components 5.1):
//   >= 1024  the side panel switches to its "Bot thoughts" tab
//   <  1024  a bottom sheet rises half-way (RevealDock) and takes the hand result and the bottom slot's next step
//            into its top block (one place only — `moved`)
// `open` is the player's own choice to have the thoughts unfolded (preference thoughtsOpen, kept across hands and visits).
// While they are folded neither place opens by itself: the tab is still chosen, so unfolding shows the hand just played,
// and the badge says a reveal is waiting. Closing the sheet folds them, the "Bot thoughts" button unfolds them.
// both happen once per result that carries reveals (keyed by its handId). Input protection: when the user typed in chat
// within the last 3 s, neither happens; the tab / the "Bot thoughts" button only gets a badge until it is looked at.
// When the next hand starts the result goes, and with it the panel and the sheet (no exit motion — R0-L1); a PAUSED
// table after the hand keeps both (the result stays in the view).
// >= 1024 friend room: at that moment a side panel left on "Bot thoughts" goes back to "Table talk" (design-pre §11.4 —
// what the system opened, the system closes, like the < 1024 sheet). Unconditional: during a hand Bot thoughts is only
// the empty sentence, so there is no choice of the user's worth keeping, and a tab picked by hand mid-hand stays until
// the next reveal (the switch happens on that one change only). No focus move (Radix moves the selection, not the
// focus), no announcement (TableAnnouncer speaks the new hand), no motion. No unread count on Table talk this round —
// CONCERNS (design-pre §11.4): lines that arrive while Bot thoughts shows after a hand are hidden until then.
import { useEffect, useRef, useState } from 'react';
import type { BotReveal, PlayerView } from '@checky/engine/protocol';
import { typedWithin } from '../chat/typing';

export type SideTab = 'chat' | 'thoughts';
const TYPING_MS = 3000;
const NONE: readonly BotReveal[] = [];

export interface RevealState {
  reveals: readonly BotReveal[];
  /** < 1024 and the sheet is up: the hand result and the slot's next step live in the sheet. */
  moved: boolean;
  dockOpen: boolean;
  /** Fold or unfold: remembers the choice, and below 1024 closes or raises this hand's sheet. */
  setOpen(open: boolean): void;
  /** The shortcut: whatever is on screen goes, or comes back. Below 1024 only while there is a reveal to show. */
  toggle(): void;
  tab: SideTab;
  setTab(tab: SideTab): void;
  /** A reveal arrived while the user was typing or had the thoughts folded, and has not been looked at yet. */
  badge: boolean;
}

export function useReveal(view: PlayerView | null, wide: boolean, open: boolean, onOpen: (open: boolean) => void): RevealState {
  const result = view?.result ?? null;
  const reveals = result?.botReveals ?? NONE;
  const key = reveals.length > 0 && result !== null ? result.handId : null;
  const [dockOpen, setDockOpenState] = useState(false);
  const [tab, setTabState] = useState<SideTab>('chat');
  const [badge, setBadge] = useState(false);
  const openNow = useRef(open);
  openNow.current = open;
  useEffect(() => {
    if (key === null) {
      setDockOpenState(false);
      setBadge(false);
      setTabState('chat');
      return;
    }
    if (typedWithin(TYPING_MS)) {
      setBadge(true);
      return;
    }
    setTabState('thoughts');
    setDockOpenState(openNow.current);
    setBadge(!openNow.current);
  }, [key]);
  const setOpen = (next: boolean) => {
    onOpen(next);
    setDockOpenState(next);
    if (next && (!wide || tab === 'thoughts')) setBadge(false);
  };
  return {
    reveals,
    moved: !wide && dockOpen && key !== null,
    dockOpen: dockOpen && key !== null,
    setOpen,
    toggle: () => {
      if (wide) setOpen(!open);
      else if (key !== null) setOpen(!dockOpen);
    },
    tab,
    setTab: (next) => {
      setTabState(next);
      if (next === 'thoughts') setBadge(false);
    },
    badge,
  };
}
