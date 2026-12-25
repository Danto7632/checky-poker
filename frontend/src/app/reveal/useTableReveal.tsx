// The live table's reveal pieces (ui-spec T-02 placement; components 4.1, 5.1), for TableScreen to place:
//   side        the >= 1024 side panel: Table talk + Bot thoughts tabs (friend room) or Bot thoughts alone (practice);
//               null below 1024 (the chat is the HUD sheet there, the reveal the RevealDock)
//   sideOpen    false: the panel is folded to its rail
//   toggle      the shortcut that folds and unfolds the thoughts
//   heroResult  HandResult in my area — null while the < 1024 sheet holds it
//   dock        the < 1024 sheet (RevealDock) while it is up
//   reopen      < 1024, sheet closed, reveals on screen: a "Bot thoughts" button in my area to bring it back (with the
//               typing-protection dot, and "Bot thoughts, {n} new" as its name while the dot shows). It is the only
//               way in below 1024 — no HUD 💭 (design-pre §11.2, §11.5), so before the first reveal there is none.
//   slotTarget  where BottomSlot renders its next step while the sheet is up (the sheet's top block), else null
// Focus (design-pre §11.2): when the user closes the sheet (its close button or Esc) focus goes to the reopen button,
// which appears in the same render — the close button is gone, so focus would otherwise drop to <body>. When that
// button reopens it, focus goes to the sheet (tabIndex -1, named "Bot thoughts"; it is DOM-last on the table, a long
// Tab away otherwise). The sheet rising by itself moves nothing (input protection, T-01 "no focus move on my turn"),
// and the next hand removes both with no move (R0-L1).
// The panel's props are built here from the live view (outcomesFromResult, "Hand #n"); RevealPanel itself never sees
// the view (4-3 / 5-3 reuse it with records). `share` (story 4-3, share/ShareFromResult) adds "Share this hand".
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlayerView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { HandResult } from '../table/HandResult';
import { usePreferences } from '../shell/preferences';
import { SidePanel, ThoughtsEmpty } from '../table/SidePanel';
import { Button } from '../ui/Button';
import { useMinWidth } from '../ui/useMinWidth';
import { outcomesFromResult } from './format';
import { RevealDock } from './RevealDock';
import { RevealPanel } from './RevealPanel';
import { useReveal } from './useReveal';

export interface TableReveal {
  side: ReactNode;
  sideOpen: boolean;
  toggle: () => void;
  heroResult: ReactNode;
  dock: ReactNode;
  reopen: ReactNode;
  slotTarget: HTMLElement | null;
}

const EMPTY: TableReveal = { side: null, sideOpen: true, toggle: () => undefined, heroResult: null, dock: null, reopen: null, slotTarget: null };

/** `view` null (loading) gives nothing; the hooks still run so TableScreen can call this before its early returns. */
export function useTableReveal(view: PlayerView | null, chat: ReactNode, share?: { onShare: (() => void) | undefined; note: string | null }, unread = 0): TableReveal {
  const { t, lang } = useI18n();
  const wide = useMinWidth(1024);
  const { prefs, update } = usePreferences();
  const state = useReveal(view, wide, prefs.thoughtsOpen, (thoughtsOpen) => update({ thoughtsOpen }));
  const [top, setTop] = useState<HTMLElement | null>(null);
  const topRef = useCallback((el: HTMLDivElement | null) => setTop(el), []);
  const { reveals } = state;
  const result = view?.result ?? null;
  // The focus move the user's own close / reopen asked for, tagged with its reveal's hand: a stale one must not pull
  // focus to a later hand's button that appears by itself (a reveal kept off screen while the user typed).
  const revealHand = reveals.length > 0 && result !== null ? result.handId : null;
  const focusNext = useRef<{ to: 'reopen' | 'sheet'; hand: string } | null>(null);
  const focusOnMount = useCallback(
    (to: 'reopen' | 'sheet') => (el: HTMLElement | null) => {
      const want = focusNext.current;
      if (el === null || want === null || want.to !== to || want.hand !== revealHand) return;
      focusNext.current = null;
      el.focus();
    },
    [revealHand],
  );
  const reopenRef = useMemo(() => focusOnMount('reopen'), [focusOnMount]);
  const sheetRef = useMemo(() => focusOnMount('sheet'), [focusOnMount]);
  const ask = (to: 'reopen' | 'sheet') => {
    focusNext.current = revealHand === null ? null : { to, hand: revealHand };
  };
  const actions = view?.hand?.actions;
  const outcomes = useMemo(
    () => (result === null ? {} : outcomesFromResult(result, actions ?? [], reveals.map((r) => r.seat))),
    [result, actions, reveals],
  );
  if (view === null) return EMPTY;
  // Bots in a reveal that is not on screen yet (input protection, or folded); the dot's news in words for the tab / button name.
  const fresh = state.badge ? reveals.length : 0;
  const panel =
    reveals.length > 0 ? (
      <RevealPanel
        reveals={reveals}
        outcomes={outcomes}
        handLabel={view.hand !== null ? t('reveal.hand', { no: new Intl.NumberFormat(lang).format(view.hand.no) }) : null}
        onShare={share?.onShare}
        shareNote={share?.note ?? null}
      />
    ) : null;
  const handResult = <HandResult view={view} />;
  return {
    // >= 1024 only: below it the aside is not shown, and a second RevealPanel there would duplicate the sheet's.
    side: wide ? <SidePanel chat={chat} thoughts={panel ?? <ThoughtsEmpty />} tab={state.tab} onTab={state.setTab} fresh={fresh} open={prefs.thoughtsOpen} onOpen={state.setOpen} unread={unread} /> : null,
    sideOpen: prefs.thoughtsOpen,
    toggle: () => {
      if (!wide) ask(state.dockOpen ? 'reopen' : 'sheet');
      state.toggle();
    },
    heroResult: state.moved ? null : handResult,
    dock:
      state.moved && panel !== null ? (
        <RevealDock
          onClose={() => {
            ask('reopen');
            state.setOpen(false);
          }}
          topRef={topRef}
          sectionRef={sheetRef}
          result={handResult}
          panel={panel}
        />
      ) : null,
    reopen:
      !wide && !state.dockOpen && panel !== null ? (
        <Button
          ref={reopenRef}
          size="sm"
          onClick={() => {
            ask('sheet');
            state.setOpen(true);
          }}
          aria-label={fresh > 0 ? t('table.thoughts.openNew', { n: new Intl.NumberFormat(lang).format(fresh) }) : undefined}
          data-testid="T-02.reopen"
        >
          {t('table.thoughts.open')}
          {fresh > 0 ? <span aria-hidden="true" className="motion-pulse-once size-2 rounded-pill bg-primary" data-testid="T-02.reopenBadge" /> : null}
        </Button>
      ) : null,
    slotTarget: state.moved ? top : null,
  };
}
