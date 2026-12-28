// TableLayout (components.md 3.1): HUD on top, felt + my area in the middle (the only part that scrolls), the bottom
// slot (`actionBar`: action bar, Check/Fold, or the next step — BottomSlot) pinned under it, so the slot is always in
// view. Seats are placed by SeatRing inside the felt; the felt row keeps room above and below so the seat blocks drawn
// outside the felt box are not clipped. Friend rooms add banners under the HUD, an overlay on the felt (R-02) and the
// >= 1024 side panel.
//
// The budget (F-JN-B1, Jonnathan w5-r1-design-pre section 2; constants in layout.ts FELT, theme.css repeats them):
// - Room above and below the felt is a constant now: A 88 / 88, B 80 / 72. Revealed cards are drawn over the avatar
//   (Seat), so a block no longer grows at showdown and the felt does not move (the R0-L28 per-state room and the 32 px
//   showdown shift are gone).
// - The felt's size comes from the viewport (theme.css .table-felt), and in A from a side cap per seat count:
//   --felt-cap = min(100%, (100% - 84px) / (1 - 2s)) (layout.ts feltCap) keeps the side seat blocks within the
//   column's 16 px (the D-R3-1 SIDE_ROOM steps are gone). B blocks are 72 wide and need no cap.
// - My area (`heroCards` + `heroInfo`): A — a 3-column grid `1fr | 128 | 1fr` beside my seat, its top at the felt's
//   bottom + 8 (it overlaps the 88 below the felt), my cards end-aligned left, live odds / the result / "joins next
//   hand" start-aligned right; so below the felt the column needs max(88, 8 + 142) = 150, not 222. B — one centred row
//   under the felt row.
// - Centring stays safe (R0-L28): auto margins (mt-auto / mb-auto) centre the column while it fits and let it start at
//   the top once it overflows, the extra below where it scrolls into view. My area keeps its budgeted height
//   (--hero-min-h: A 142; B 108) even when it holds less, so the
//   centred felt does not move at showdown (measured 25.7 px at 1280x757 without it, when LiveOdds gave way to the
//   shorter result) nor when B's LiveOdds joins my cards on my turn (w5-r1-design-pre 9.1 ⑦).
// - Layout C (the live table on a phone held sideways, height < 500 — the `flat` variant): the HUD is 44
//   high, the bottom slot is a column at the right of the felt column (the row under the banners), and the felt row
//   takes all the height that is left, the felt filling it (theme.css .table-felt-row, layout.ts FELT). Seat blocks lie down, so 36 above and below the
//   felt hold them. My area lies over the felt's lower edge, its foot at the felt row's: my cards left of my seat,
//   live odds (one line there) right of it; the row takes no pointer, its contents do, and it keeps its height —
//   what the right cell holds more (a friend room's reactions, "Bot thoughts") lines up beside or grows up over the felt. Everything is on screen without
//   scrolling from 296 px of height (felt floor 176). The open bet sizer and the reveal panel make the slot's column
//   wider (BottomSlot), the felt column giving the width down to 500 px.
// The overlay yields to keyboard focus (WCAG 2.2 SC 2.4.11, MS-R2 run 2 O-1, w5-r3-design-pre §1): when a control on
// the felt row, outside the overlay, gets :focus-visible focus (ui/Tooltip isKeyboardFocus — the same judgement and
// test hook) and its box overlaps an overlay child by >= 1 px, the overlay's children turn transparent and stop
// taking the pointer (data-yield="true"; DOM, accessibility tree and Tab order unchanged — no visibility, display or
// inert, or Tab would skip the card's own buttons). They come back when focus moves elsewhere inside the layout root
// (off the felt row, or into the overlay — the card), on a pointerdown in the root, or when the overlay goes. Focus
// and pointerdowns that happen outside the root's DOM (portals: the "+" menu Popover, sheets) change nothing, so
// opening the seat menu from a yielded "+" keeps the card out of the way — also while the menu is used with a pointer
// — and Esc back to the "+" too. React events bubble through portals, hence the DOM `contains` tests. Pointer focus never yields: a mouse user clicking a "+" beside the card keeps the
// card (R2-L4 D-1 path).
// ponytail: the overlap is measured at the moment of focus only — a viewport change (rotation, resize) while focus
// stays does not measure again; if MS or W6 report a covered control after a resize, re-check with a ResizeObserver.
import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from 'react';
import { isKeyboardFocus } from '../ui/Tooltip';
import { feltCap } from './layout';

function overlapsAny(el: Element, overlay: Element): boolean {
  const r = el.getBoundingClientRect();
  return [...overlay.children].some((c) => {
    const o = c.getBoundingClientRect();
    return Math.min(r.right, o.right) - Math.max(r.left, o.left) >= 1 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) >= 1;
  });
}

export interface TableLayoutProps {
  hud: ReactNode;
  felt: ReactNode;
  /** My hole cards (A: the left cell beside my seat). */
  heroCards: ReactNode;
  /** Live odds, the hand result, "joins next hand" (A: the right cell). */
  heroInfo: ReactNode;
  actionBar: ReactNode;
  /** Banners under the HUD (friend room: reconnecting, host isolated, closing after this hand, cancelled hand). */
  banners?: ReactNode;
  /** Centred over the felt (R-02 InviteCard, the guest's "Waiting for the host to start"); the felt stays clickable
   *  around it — only the overlay's own elements take the pointer. */
  overlay?: ReactNode;
  /** The >= 1024 side panel, 360 wide (ChatPanel); below 1024 the screen puts it in a bottom sheet instead. */
  side?: ReactNode;
  /** Folded, the side panel is a rail as wide as its buttons and the felt takes the room. */
  sideOpen?: boolean;
  /** A seat shows its cards (kept as data-seat-cards for measurement only — the room no longer depends on it). */
  seatCards: boolean;
  /** Bot-only tables: the seats have a line more (SeatRing `foot`), so the felt gets the room of layout.ts TALL. */
  tallSeats?: boolean;
  /** Seats on the table (PlayerView.seats.length, empty ones included): picks the A side cap. */
  seatCount: number;
  /** Layout C: the reveal panel is up at the right, over the slot's column — the column keeps its width for it. */
  dock?: boolean;
}

export function TableLayout({ hud, felt, heroCards, heroInfo, actionBar, banners = null, overlay = null, side = null, sideOpen = true, seatCards, tallSeats = false, seatCount, dock = false }: TableLayoutProps) {
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  const [yielded, setYielded] = useState(false);
  const hasOverlay = overlay !== null;
  useEffect(() => {
    if (!hasOverlay) setYielded(false);
  }, [hasOverlay]);
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const target = e.target;
    if (!hasOverlay || root.current === null || !root.current.contains(target)) return; // a portal: ignore
    const onRow = row.current?.contains(target) === true && cover.current?.contains(target) !== true;
    if (!onRow) setYielded(false);
    else if (cover.current !== null && isKeyboardFocus(target) && overlapsAny(target, cover.current)) setYielded(true);
  };
  return (
    <div
      ref={root}
      onFocusCapture={onFocus}
      onPointerDownCapture={(e) => {
        if (root.current?.contains(e.target as Node) === true) setYielded(false);
      }}
      className="table-live flex h-(--app-h) flex-col overflow-hidden bg-background"
    >
      {hud}
      <div className="flex min-h-0 flex-1">
        {/* One <main> landmark for the felt, my area and the action bar (axe "region"). tabIndex -1: the table has no
            heading, so a confirmation whose opener is gone gives focus back here (ui/return-focus.ts, components 1.9). */}
        <main tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {banners}
          {/* The felt column and the bottom slot: one under the other, side by side in layout C. */}
          <div className="flex min-h-0 flex-1 flex-col flat:flex-row" data-dock={dock ? '' : undefined} data-testid="T-01.body">
          <div className={`flex min-h-0 min-w-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-4 pb-2 flat:pb-(--felt-c-foot) ${tallSeats ? 'pt-27 md:pt-23.5 short:pt-22 flat:pt-10' : 'pt-20 md:pt-22 flat:pt-9'}`} data-testid="T-01.scroll" data-fx="scope" data-seat-cards={seatCards}>
            <div ref={row} className={`table-felt-row relative mt-auto flex w-full justify-center md:pb-22 flat:pb-9 ${tallSeats ? 'pb-24' : 'pb-18'}`} style={{ '--felt-cap': feltCap(seatCount) } as CSSProperties} data-testid="T-01.feltRow">
              {felt}
              {/* The wrapper only centres the card over the felt; it is transparent and covers the whole felt row, so it
                  must not take the pointer (pointer-events-none) — otherwise the empty seats' "+" that show around the
                  R-02 card cannot be clicked while the room waits (MS-R2 run 1 D-1, lead R2-L4). Its children (the card,
                  the guest's waiting line, the arena's PausedAwayCard) take it back (*:pointer-events-auto). */}
              {overlay !== null ? (
                <div
                  ref={cover}
                  className={`pointer-events-none absolute inset-0 z-(--z-panel) flex items-center justify-center p-2 *:transition-opacity *:duration-(--dur-fast) *:ease-(--ease-out) ${yielded ? '*:pointer-events-none *:opacity-0' : '*:pointer-events-auto'}`}
                  data-yield={yielded ? 'true' : undefined}
                  data-testid="T-01.overlay"
                >
                  {overlay}
                </div>
              ) : null}
            </div>
            <div
              className={`mb-auto flex min-h-(--hero-min-h) w-full max-w-table flex-wrap items-start justify-center gap-4 md:-mt-22 md:grid md:grid-cols-(--hero-cols) md:gap-0 flat:pointer-events-none flat:relative flat:z-(--z-cards) flat:-mt-23.5 flat:grid flat:h-(--hero-min-h) flat:min-h-0 flat:grid-cols-(--hero-cols) flat:items-end flat:gap-0 flat:pt-0 ${tallSeats ? 'md:min-h-34 md:pt-0.5' : ''}`}
              data-testid="T-01.hero"
            >
              <div className="flex justify-center md:justify-end md:pr-2 flat:justify-end flat:pr-2 flat:*:pointer-events-auto">{heroCards}</div>
              <div aria-hidden="true" className="hidden md:block flat:block" />
              <div className="flex flex-col items-center gap-4 md:items-start md:pl-2 flat:flex-row flat:flex-wrap flat:content-end flat:items-end flat:gap-2 flat:pl-2 flat:*:pointer-events-auto">{heroInfo}</div>
            </div>
          </div>
          {actionBar}
          </div>
        </main>
        {side !== null ? (
          <aside className={`hidden shrink-0 flex-col border-l border-border bg-surface lg:flex ${sideOpen ? 'w-(--side-panel-w)' : 'w-14'}`} data-testid="T-01.side">
            {side}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
