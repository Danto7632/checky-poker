// Seat geometry and the felt budget (ui-spec T-01 layouts, components.md 3.1 / 3.3; F-JN-B1 — Jonnathan
// w5-r1-design-pre section 2). Screen position 0 = me, then clockwise.
//
// Layout A (>= 768 wide): the per-count table of ui-spec, percentages of the felt box at the avatar centre.
// Layout B (< 768 portrait): five places around the felt (B_PLACES), anchored by a block EDGE, not its centre: the top
// row grows upward from 12 px inside the felt's top, the bottom corners and my seat grow downward from just under the
// board — so no seat enters the pot + board band. Which places a table uses depends on seatCount - 1 (empty seats
// count — the host's "+" takes a place too): 1 -> 3 · 2 -> 2,4 · 3 -> 2,3,4 · 4 -> 1,2,4,5 · 5 -> all.
// BetPills hang on the seat place in every layout (B: under an opponent's block, over mine; A: pillAnchorA) — never at
// a felt percentage, because the felt shrinks to its floor while boards, blocks and pills keep their px size.
// Layout C minimum (landscape, height < 500): the A frame from 768 wide (B below), B-size tokens, felt height >= 180 —
// a deliberate stop short of ui-spec layout C; its ceiling and upgrade trigger are the ponytail marker in theme.css.
//
// FELT holds the budget constants (px). theme.css repeats them as custom properties for the felt-size formula and
// TableLayout encodes the paddings as Tailwind spacing classes; TableScreen.test.tsx checks all three agree.
export interface Point {
  x: number;
  y: number;
}

const p = (x: number, y: number): Point => ({ x, y });

/** Layout A, indexed by seat count (2..6), then by screen position. */
export const LAYOUT_A: Readonly<Record<number, readonly Point[]>> = {
  2: [p(50, 104), p(50, -4)],
  3: [p(50, 104), p(12, 14), p(88, 14)],
  4: [p(50, 104), p(2, 50), p(50, -4), p(98, 50)],
  5: [p(50, 104), p(6, 64), p(26, -2), p(74, -2), p(94, 64)],
  6: [p(50, 104), p(6, 76), p(12, 14), p(50, -4), p(88, 14), p(94, 76)],
};

/** Layout A seats whose block ends over the board: a mark hanging under the plate stands where the winner's lines go. */
export const overBoard = (position: number, seatCount: number): boolean => seatPointA(position, seatCount).y < 0;
/**
 * From this felt width (px, = 2 x its height) there is room for that mark; below it the mark stays inside the plate
 * (the `high` variant in tailwind.css, same number). From the board's centre up: 42 half a board + 12 + 48 the lines
 * + 4 + 20 the mark + 4 + 51 half a block = 181 = 58% of the height for the lowest of these seats (5 seats, y = -2).
 */
export const HIGH_FELT_W = 624;

/**
 * Felt budget (px). A: height = clamp(aMinH, 100dvh - aChrome, aMaxH), width = min(side cap, 2 x height); aChrome 414 =
 * HUD 56 + padding above aTop 88 + my area below the felt 150 + column bottom 8 + bottom slot 112. B: width =
 * min(100%, max(bMinW, (100dvh - bChrome) x 1.5)); bChrome 436 = HUD 48 + bTop 80 + bBelow 72 + 8 + my cards 108 +
 * slot 116 + 4. C minimum: cMinH replaces aMinH. Paddings: above the felt aTop / bTop, below the felt row aBelow /
 * bBelow (A's my-area row overlaps that padding: its top is the felt bottom + 8).
 */
export const FELT = {
  aChrome: 414,
  aMinH: 272,
  aMaxH: 560,
  cMinH: 180,
  bChrome: 436,
  bMinW: 280,
  aTop: 88,
  aBelow: 88,
  bTop: 80,
  bBelow: 72,
  /**
   * My area's reserved height, so the centred column never changes height: A = my cards (134) and LiveOdds (142); B = my
   * cards (100) with their tilt, and LiveOdds beside them (108 at most) — it joins them only on my turn, and anything
   * taller would move the centred felt every turn on tall phones (w5-r1-design-pre 9.1 ⑦).
   */
  aHero: 142,
  bHero: 108,
} as const;

/**
 * Bot-only tables: every plate has one more line (aFoot in A, bFoot in B), and the blocks grow by it away from the board
 * and from what stands under the felt. The room for it:
 * A: the bottom seat grows down, all others up, so a side seat's "+1,200" tag still ends where it does at other tables,
 * just above the result (aHeroTop is the 1 px it lacked at the smallest felt, and 1 more). 6 more above the felt, taken
 * from my area below it, which is empty there: the column keeps its height, so aChrome holds. A short table (`short:`)
 * keeps FELT.aTop: its top seat stands 11 px lower (4% of a smaller felt) and the result needs the height.
 * B: the anchored edges already grow outwards — the top row up, the others down; its column scrolls to the feed anyway.
 * Tightest: the top row, 80 + 30 + 5 (cards over the avatar) - 12 = 103; the corners with a bet, 44 + 110 + 28 - 44% of
 * the felt (>= 187) = 100, with the column's gap of 8.
 */
export const TALL = { aFoot: 20, bFoot: 30, aTop: 94, aHero: 136, aHeroTop: 2, bTop: 108, bBelow: 96 } as const;

/** Layout A seat block width, the scroll column's side padding and the slack kept at its edge (px). */
export const A_BLOCK_W = 112;
export const COLUMN_PAD = 16;
export const EDGE_SLACK = 2;
/**
 * A side block (half width R = 56) is centred on a point at s x W from the felt's side, so it reaches R - s x W past
 * the felt. Keeping that within COLUMN_PAD - EDGE_SLACK = 14 caps the felt: W <= (100% - SIDE_GAP) / (1 - 2s) with
 * SIDE_GAP = 2R - 28 = 84 (100% = the felt row's content width).
 */
export const SIDE_GAP = A_BLOCK_W - 2 * (COLUMN_PAD - EDGE_SLACK);

/** s for layout A: the smallest inset (fraction of the felt width) of the opponents' points; null = none reaches. */
export function sideInset(seatCount: number): number | null {
  const pts = (LAYOUT_A[seatCount] ?? []).slice(1);
  const s = Math.min(...pts.map((pt) => Math.min(pt.x, 100 - pt.x) / 100));
  return Number.isFinite(s) && 1 - 2 * s > 0 ? s : null;
}

/** The CSS value of the felt row's side cap (--felt-cap) for layout A: 3 seats / 0.76, 4 / 0.96, 5-6 / 0.88, 2 none. */
export function feltCap(seatCount: number): string {
  const s = sideInset(seatCount);
  return s === null ? '100%' : `min(100%, calc((100% - var(--felt-side-gap)) / ${+(1 - 2 * s).toFixed(4)}))`;
}

/** A layout B place: CSS left/top in the felt box and which block edge sits there. */
export interface PlaceB {
  left: string;
  top: string;
  /** 'bottom': the block grows up from `top` (top row); 'top': it grows down from `top` (corners, me). */
  anchor: 'top' | 'bottom';
}

/**
 * The five B places, left to right = clockwise from my left; me under the board. The corners start 13 px under the
 * board's bottom (56% + 31): 8 of room plus the 5 a revealed card (50) stands above the avatar (40) it is centred on
 * (w5-r1-design-pre 9.1 ⑥ — the card stays centred: aligned to the avatar's top it covered the name plate instead).
 */
export const B_PLACES: readonly PlaceB[] = [
  { left: 'max(8%, 20px)', top: 'calc(56% + 44px)', anchor: 'top' },
  { left: '24%', top: '12px', anchor: 'bottom' },
  { left: '50%', top: '12px', anchor: 'bottom' },
  { left: '76%', top: '12px', anchor: 'bottom' },
  { left: 'min(92%, calc(100% - 20px))', top: 'calc(56% + 44px)', anchor: 'top' },
];
export const B_ME: PlaceB = { left: '50%', top: 'calc(56% + 67px)', anchor: 'top' };
// Which places 1..5 opponents use (indices into B_PLACES).
const B_PICK: Readonly<Record<number, readonly number[]>> = {
  1: [2],
  2: [1, 3],
  3: [1, 2, 3],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
};

/**
 * FeltCentre anchor, every layout (W5 R0-2 R0-L19): the BOARD's centre. The pot is attached on top of the board
 * (FeltCentre.tsx) instead of having its own point, so with the pot above it the pair centres near the felt middle.
 */
export const BOARD_POINT: Point = p(50, 56);

/** Screen position of a contract seat: (seat − me.seat + seatCount) % seatCount. Spectators use me = 0. */
export function screenPosition(seat: number, meSeat: number | null, seatCount: number): number {
  const me = meSeat ?? 0;
  return (((seat - me) % seatCount) + seatCount) % seatCount;
}

export function seatPointA(position: number, seatCount: number): Point {
  const table = LAYOUT_A[seatCount];
  const point = table?.[position];
  if (point === undefined) throw new RangeError(`no layout A point for position ${position} of ${seatCount}`);
  return point;
}

/** Layout B place of a screen position: me under the board, opponents on the places picked for seatCount - 1. */
export function seatPlaceB(position: number, seatCount: number): PlaceB {
  if (position === 0) return B_ME;
  const index = B_PICK[seatCount - 1]?.[position - 1];
  const place = index === undefined ? undefined : B_PLACES[index];
  if (place === undefined) throw new RangeError(`no layout B place for position ${position} of ${seatCount}`);
  return place;
}

/** Where a layout A (and C minimum) BetPill hangs on its seat place. */
export type PillAnchorA = 'left' | 'right' | 'above';

/**
 * Layout A BetPill (w5-r1-design-pre 9.1 ⑤; replaces ui-spec's "30% toward the felt centre" point, which at the
 * 544 x 272 felt floor put side pills on the board and on their own name plates): me -> left of my avatar; top-row
 * seats (point y <= 14) -> beside the avatar on the felt-centre side (x <= 50 -> right); side seats lower down
 * (y >= 50) -> above the block. Beside = 12 px from the avatar (SeatRing PILL_A), centred on it, so a pill never rises
 * above the block.
 */
export function pillAnchorA(position: number, seatCount: number): PillAnchorA {
  if (position === 0) return 'left';
  const pt = seatPointA(position, seatCount);
  if (pt.y <= 14) return pt.x <= 50 ? 'right' : 'left';
  return 'above';
}
