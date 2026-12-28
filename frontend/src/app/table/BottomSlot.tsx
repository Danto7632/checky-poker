// BottomSlot — TableLayout's `actionBar` slot (components.md 3.1 "bottom slot modes", ui-spec T-01 "felt centre ·
// bottom slot"; W5 R0-2 R0-L19 / R0-L25 / R0-L18). It sits under the scrolling area and always holds what I can do
// next. First match wins:
//   act    my turn (me.legal)                       ActionBar, BetSizer inside   (its own 2 px accent top border)
//   pre    in the hand, not my turn, not all-in     Check/Fold toggle row
//   next   1.5 s after a refill                     "You have N chips."          (T-06.done)
//          me.canRefill                             RefillPrompt card            (the screen's only refill button)
//          sitting out with chips                   SitOutCard
//          sitting out, 0 chips, no refill offer    "You're sitting out until you get chips."
//          between hands or paused                  BetweenHandsCountdown pill  (Pause / Resume only)
//   empty  anything else                            nothing; the minimum height stays so the felt does not jump
// Being outside the scroll area, a card is on screen without scrolling at every width (MS-R0-3 O1), and no button
// of the slot can sit under the board (D4). A mode change fades the new content in (M-SLOT, --dur-base) and never
// moves focus.
// `nextTarget` (story 3-3, ui-spec T-02 placement): while the < 1024 reveal sheet covers the slot, the `next` content
// is rendered into the sheet's top block through a portal — the same element and state (useRefillDone stays here),
// in one place only — and the slot keeps its empty frame (data-mode "moved").
//
// Table toasts (components.md 1.10, R0-L18 / MS-R0-3 D5): while the table is up, `--toast-bottom` on :root is this
// slot's border-box height + 16 px, so a toast floats just above whatever the slot holds — an opened BetSizer lifts it
// too (ResizeObserver). An open BetSizer ([data-sizer]) that makes the slot taller than its minimum also sets
// `--slot-extra`: the felt gives up that height (theme.css .table-felt), and where even its smallest size is not enough
// the column scrolls to its end — my cards are never behind the sizer. Closing it puts the scroll position back.
// `data-table-toasts` on :root makes toasts click-through (theme.css), so even a toast that
// overlaps something never takes a click or a hover (hover used to freeze it for minutes over the confirm button).
// Layout C (a phone held sideways, `flat`): the slot is a column at the right of the felt column, 160 wide, scrolling
// inside when its content is higher. While the BetSizer is open it is 280 wide, and under the reveal panel (TableLayout
// `dock`) as wide as that panel: the felt column gives the width down to 500 px, and past that the column lies over
// the felt column's right end (theme.css --sizer-c-pull / --dock-c-pull). Standing beside the felt it takes no height
// from the felt, and toasts go under the HUD (TOAST_BESIDE). Above the next step the column also shows what has no room elsewhere there
// (`aside`): the hand result, a friend room's invite card or "You're watching" — a `data-wide` one gets the open sizer's
// width.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { PlayerView } from '@checky/engine/protocol';
import type { ClientNotice } from '@/session';
import { useT } from '../i18n/useT';
import { BetweenHandsCountdown } from './BetweenHandsCountdown';
import { RefillDone, RefillPrompt, useRefillDone } from './RefillPrompt';
import { SitOutCard } from './SitOutCard';

export type SlotMode = 'act' | 'pre' | 'next' | 'empty';

export interface BottomSlotProps {
  view: PlayerView;
  notices: readonly ClientNotice[];
  /** The ActionBar when it is my turn, else null. */
  act: ReactNode;
  /** The Check/Fold row while I am in the hand and waiting, else null. */
  pre: ReactNode;
  /** Play comfort 4 (practice): "Skip to the end" after I folded while the hand runs; shown where nothing else is. */
  skip?: ReactNode;
  /** My connection is reconnecting (friend room): the slot stays in view but cannot be used (ui-spec T-01 error row). */
  disabled?: boolean;
  /** The < 1024 reveal sheet's top block: `next` content goes there instead (null = here). */
  nextTarget?: HTMLElement | null;
  /** Layout C: drawn above the next step — the hand result, the invite card, "You're watching" (TableScreen gives it
   *  only there). */
  aside?: ReactNode;
}

/** Layout C: a toast's distance from the bottom when the slot stands beside the felt column. */
export const TOAST_BESIDE = 'calc(var(--app-h) - 6rem)';

/** Keeps --toast-bottom (and click-through toasts) in step with the slot while it is mounted (also the arena's
 *  SpectatorBar, which takes the slot's place — components 1.10 "table screens, arena included"). */
export function useToastsAbove(slot: RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const el = slot.current;
    if (el === null) return undefined;
    const root = document.documentElement;
    const column = el.parentElement?.querySelector<HTMLElement>('[data-fx="scope"]') ?? null;
    let scrolledFrom: number | null = null;
    const measure = () => {
      const { height, top } = el.getBoundingClientRect();
      // Layout C: the slot stands beside the felt column (it starts above that column's end), so the felt gives no
      // height, and a toast goes under the HUD instead (one line: 44 high, its foot 96 from the top) — at the bottom
      // it would lie on my cards, in the middle on the board.
      if (column !== null && height > 0 && top < column.getBoundingClientRect().bottom - 1) {
        root.style.setProperty('--toast-bottom', TOAST_BESIDE);
        root.style.setProperty('--slot-extra', '0px');
        scrolledFrom = null;
        return;
      }
      root.style.setProperty('--toast-bottom', `calc(${height}px + var(--s-4))`);
      const sizing = el.querySelector('[data-sizer]') !== null;
      root.style.setProperty('--slot-extra', `${sizing ? Math.max(0, height - (parseFloat(getComputedStyle(el).minHeight) || height)) : 0}px`);
      if (column === null || sizing === (scrolledFrom !== null)) return;
      const back = scrolledFrom;
      scrolledFrom = sizing ? column.scrollTop : null;
      column.scrollTop = back ?? column.scrollHeight;
    };
    measure();
    root.dataset.tableToasts = '';
    // Every supported browser has ResizeObserver; the guard only keeps environments without layout from throwing.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      root.style.removeProperty('--toast-bottom');
      root.style.removeProperty('--slot-extra');
      delete root.dataset.tableToasts;
    };
  }, [slot]);
}

function MissedLine() {
  const t = useT();
  return <p className="text-small text-muted-foreground" data-testid="T-06.missed">{t('refill.missed')}</p>;
}

/** The mode, a key for the content (a new key replays the fade-in) and the content — the table above, in order. */
function pick({ view, notices, act, pre, skip }: BottomSlotProps, done: number | null): [SlotMode, string, ReactNode] {
  if (act !== null) return ['act', 'act', act];
  if (pre !== null) return ['pre', 'pre', pre];
  if (done !== null) return ['next', 'done', <RefillDone chips={done} />];
  if (view.me.canRefill) return ['next', 'refill', <RefillPrompt view={view} />];
  if (view.me.status === 'SITTING_OUT') {
    const stack = view.seats.find((s) => s.occupant?.isMe)?.occupant?.stack ?? 0;
    return stack > 0 ? ['next', 'sitOut', <SitOutCard view={view} notices={notices} />] : ['next', 'missed', <MissedLine />];
  }
  if (view.room.phase === 'BETWEEN_HANDS' || view.room.phase === 'PAUSED') return ['next', 'pill', <BetweenHandsCountdown view={view} />];
  if (skip !== undefined && skip !== null) return ['next', 'skip', skip];
  return ['empty', 'empty', null];
}

/** Layout C: a column beside the felt column, wider while the BetSizer is open or the reveal panel lies over it. */
const COLUMN =
  'slot-col flat:relative flat:min-h-0 flat:w-40 flat:shrink-0 flat:overflow-y-auto flat:border-l flat:border-border flat:bg-surface flat:has-[[data-sizer],[data-wide]]:z-(--z-panel) flat:has-[[data-sizer],[data-wide]]:ml-(--sizer-c-pull) flat:has-[[data-sizer],[data-wide]]:w-(--sizer-c-w) flat:has-[[data-sizer]]:shadow-e3 flat:in-data-dock:ml-(--dock-c-pull) flat:in-data-dock:w-(--dock-c-w)';

export function BottomSlot(props: BottomSlotProps) {
  const ref = useRef<HTMLDivElement>(null);
  useToastsAbove(ref);
  const disabled = props.disabled === true;
  // `inert` (no focus, no clicks, hidden from the accessibility tree's actions) — set on the element because React 18
  // has no inert prop.
  useLayoutEffect(() => {
    if (ref.current !== null) ref.current.inert = disabled;
  }, [disabled]);
  const done = useRefillDone(props.view);
  const [mode, key, content] = pick(props, done);
  const target = props.nextTarget ?? null;
  if (mode === 'next' && target !== null) {
    return (
      <div ref={ref} className={`flex min-h-29 flex-col md:min-h-28 ${COLUMN}`} data-testid="T-01.slot" data-mode="moved" data-disabled={disabled}>
        {createPortal(<div key={key} className="motion-fade-in-base flex w-full max-w-160 items-center justify-center">{content}</div>, target)}
      </div>
    );
  }
  return (
    <div ref={ref} className={`flex min-h-29 flex-col md:min-h-28 ${COLUMN} ${disabled ? 'opacity-45' : ''}`} data-testid="T-01.slot" data-mode={mode} data-disabled={disabled}>
      {mode === 'act' ? (
        content
      ) : (
        <div key={key} className="motion-fade-in-base flex flex-1 border-t border-border bg-surface px-3 pt-3 pb-[max(var(--s-3),env(safe-area-inset-bottom))] md:px-6 flat:border-t-0 flat:px-3">
          <div className="mx-auto flex w-full max-w-160 items-center justify-center flat:flex-col flat:justify-end flat:gap-3">
            {props.aside ?? null}
            {content}
          </div>
        </div>
      )}
    </div>
  );
}
