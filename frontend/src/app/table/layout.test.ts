// Seat geometry tests: ui-spec T-01 coordinate table, rotation formula, the B places and the A BetPill anchors
// (w5-r1-design-pre 9.1 ⑤ ⑥).
import { describe, expect, it } from 'vitest';
import { readRepoFile } from '../testing/node-fs';
import { B_ME, B_PLACES, feltCap, HIGH_FELT_W, LAYOUT_A, overBoard, pillAnchorA, screenPosition, seatPlaceB, seatPointA, sideInset } from './layout';

describe('layout A matches ui-spec T-01', () => {
  it.each([
    [6, [[50, 104], [6, 76], [12, 14], [50, -4], [88, 14], [94, 76]]],
    [5, [[50, 104], [6, 64], [26, -2], [74, -2], [94, 64]]],
    [4, [[50, 104], [2, 50], [50, -4], [98, 50]]],
    [3, [[50, 104], [12, 14], [88, 14]]],
    [2, [[50, 104], [50, -4]]],
  ] as const)('%d seats', (count, coords) => {
    expect(LAYOUT_A[count]?.map(({ x, y }) => [x, y])).toEqual(coords);
    coords.forEach(([x, y], i) => expect(seatPointA(i, count)).toEqual({ x, y }));
  });

  it('throws for a position outside the table', () => {
    expect(() => seatPointA(6, 6)).toThrow(RangeError);
  });
});

describe('screen position = (seat - me + n) % n', () => {
  it.each([
    [3, 3, 6, 0], // me at the bottom
    [4, 3, 6, 1],
    [0, 3, 6, 3],
    [2, 3, 6, 5],
    [0, null, 4, 0], // spectator: seat 0 at position 0
    [1, 0, 2, 1],
  ] as const)('seat %d, me %s, %d seats -> %d', (seat, me, n, expected) => {
    expect(screenPosition(seat, me, n)).toBe(expected);
  });
});

describe('layout B places (F-JN-B1, w5-r1-design-pre 2.4)', () => {
  // R1 close ⑥: the corners start 13 px under the board (56% + 31), 8 + the 5 a revealed card stands above the avatar
  // — at 39 the revealed corner cards came within 3 px of FeltCentre (M5, 360/375 x 5-6 seats).
  it('the top row grows up from 12 px inside the felt; the corners (board bottom + 13) and I grow down from under the board', () => {
    expect(B_PLACES.map((p) => [p.left, p.top, p.anchor])).toEqual([
      ['max(8%, 20px)', 'calc(56% + 44px)', 'top'],
      ['24%', '12px', 'bottom'],
      ['50%', '12px', 'bottom'],
      ['76%', '12px', 'bottom'],
      ['min(92%, calc(100% - 20px))', 'calc(56% + 44px)', 'top'],
    ]);
    expect(B_ME).toEqual({ left: '50%', top: 'calc(56% + 67px)', anchor: 'top' });
  });

  it.each([
    [2, [2]],
    [3, [1, 3]],
    [4, [1, 2, 3]],
    [5, [0, 1, 3, 4]],
    [6, [0, 1, 2, 3, 4]],
  ] as const)('%i seats (seatCount - 1 places, empty seats included): %j', (count, picks) => {
    expect(seatPlaceB(0, count)).toBe(B_ME);
    expect(Array.from({ length: count - 1 }, (_, i) => seatPlaceB(i + 1, count))).toEqual(picks.map((i) => B_PLACES[i]));
    expect(() => seatPlaceB(count, count)).toThrow(RangeError);
  });
});

describe('layout A side cap (F-JN-B1, ui-spec T-01 A)', () => {
  it.each([
    [2, null, '100%'],
    [3, 0.12, 'min(100%, calc((100% - var(--felt-side-gap)) / 0.76))'],
    [4, 0.02, 'min(100%, calc((100% - var(--felt-side-gap)) / 0.96))'],
    [5, 0.06, 'min(100%, calc((100% - var(--felt-side-gap)) / 0.88))'],
    [6, 0.06, 'min(100%, calc((100% - var(--felt-side-gap)) / 0.88))'],
  ] as const)('%i seats: s = %s -> %s', (count, s, cap) => {
    expect(sideInset(count)).toBe(s);
    expect(feltCap(count)).toBe(cap);
  });
});

describe('seats over the board (their hanging mark needs a high felt)', () => {
  it.each([
    [2, [1]],
    [3, []],
    [4, [2]],
    [5, [2, 3]],
    [6, [3]],
  ] as const)('%i seats: %j', (count, seats) => {
    expect(Array.from({ length: count }, (_, i) => i).filter((i) => overBoard(i, count))).toEqual(seats);
  });

  it('`high` asks the felt itself, for the same width as layout.ts, wherever `roomy` holds', () => {
    const css = readRepoFile('frontend/src/styles/tailwind.css').replace(/\s+/g, ' ');
    const roomy = /@custom-variant roomy \((@media [^;]+)\);/.exec(css)![1]!;
    expect(css).toContain(`@custom-variant high { ${roomy} { @container felt (min-width: ${HIGH_FELT_W}px) { @slot; } } }`);
    expect(readRepoFile('frontend/src/styles/theme.css')).toMatch(/\.table-felt \{\s*container: felt \/ inline-size;/);
  });
});

describe('layout A BetPill anchors (R1 close ⑤ — on the seat place, not a felt % point)', () => {
  it.each([
    [2, ['left', 'right']],
    [3, ['left', 'right', 'left']],
    [4, ['left', 'above', 'right', 'above']],
    [5, ['left', 'above', 'right', 'left', 'above']],
    [6, ['left', 'above', 'right', 'right', 'left', 'above']],
  ] as const)('%i seats: %j', (count, anchors) => {
    expect(Array.from({ length: count }, (_, i) => pillAnchorA(i, count))).toEqual(anchors);
  });

  it('the rule: me left; top row (y <= 14) toward the felt centre (x <= 50 -> right); lower side seats above', () => {
    for (const count of [2, 3, 4, 5, 6]) {
      for (let i = 1; i < count; i++) {
        const { x, y } = seatPointA(i, count);
        expect(pillAnchorA(i, count), `${count}:${i}`).toBe(y <= 14 ? (x <= 50 ? 'right' : 'left') : 'above');
        if (y > 14) expect(y, `${count}:${i}`).toBeGreaterThanOrEqual(50); // no seat point between the two rules
      }
    }
  });
});
