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
//   (--hero-min-h: A 142; B 98, or 142 with `heroOdds` — data-odds="on", theme.css) even when it holds less, so the
//   centred felt does not move at showdown (measured 25.7 px at 1280x757 without it, when LiveOdds gave way to the
//   shorter result) nor when B's LiveOdds joins my cards on my turn (w5-r1-design-pre 9.1 ⑦).
// - Layout C minimum (landscape, height < 500, theme.css): the A frame from 768 wide with B-size tokens and a felt floor
//   of 180, so the felt is never 0 wide; my cards and odds are reached by scrolling (accepted, section 2.5).
import type { CSSProperties, ReactNode } from 'react';
import { feltCap } from './layout';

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
  /** A seat shows its cards (kept as data-seat-cards for measurement only — the room no longer depends on it). */
  seatCards: boolean;
  /** Seats on the table (PlayerView.seats.length, empty ones included): picks the A side cap. */
  seatCount: number;
  /** LiveOdds can appear in my area (it is on and I am seated): B reserves its 142 instead of 98. */
  heroOdds?: boolean;
}

export function TableLayout({ hud, felt, heroCards, heroInfo, actionBar, banners = null, overlay = null, side = null, seatCards, seatCount, heroOdds = false }: TableLayoutProps) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      {hud}
      <div className="flex min-h-0 flex-1">
        {/* One <main> landmark for the felt, my area and the action bar (axe "region"). tabIndex -1: the table has no
            heading, so a confirmation whose opener is gone gives focus back here (ui/return-focus.ts, components 1.9). */}
        <main tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {banners}
          <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto px-4 pt-20 pb-2 md:pt-22" data-testid="T-01.scroll" data-seat-cards={seatCards}>
            <div className="relative mt-auto flex w-full justify-center pb-18 md:pb-22" style={{ '--felt-cap': feltCap(seatCount) } as CSSProperties} data-testid="T-01.feltRow">
              {felt}
              {/* The wrapper only centres the card over the felt; it is transparent and covers the whole felt row, so it
                  must not take the pointer (pointer-events-none) — otherwise the empty seats' "+" that show around the
                  R-02 card cannot be clicked while the room waits (MS-R2 run 1 D-1, lead R2-L4). Its children (the card,
                  the guest's waiting line, the arena's PausedAwayCard) take it back (*:pointer-events-auto). */}
              {overlay !== null ? <div className="pointer-events-none absolute inset-0 z-(--z-panel) flex items-center justify-center p-2 *:pointer-events-auto" data-testid="T-01.overlay">{overlay}</div> : null}
            </div>
            <div className="mb-auto flex min-h-(--hero-min-h) w-full max-w-table flex-wrap items-start justify-center gap-4 md:-mt-22 md:grid md:grid-cols-(--hero-cols) md:gap-0" data-testid="T-01.hero" data-odds={heroOdds ? 'on' : 'off'}>
              <div className="flex justify-center md:justify-end md:pr-2">{heroCards}</div>
              <div aria-hidden="true" className="hidden md:block" />
              <div className="flex flex-col items-center gap-4 md:items-start md:pl-2">{heroInfo}</div>
            </div>
          </div>
          {actionBar}
        </main>
        {side !== null ? (
          <aside className="hidden w-(--side-panel-w) shrink-0 flex-col border-l border-border bg-surface lg:flex" data-testid="T-01.side">
            {side}
          </aside>
        ) : null}
      </div>
    </div>
  );
}
