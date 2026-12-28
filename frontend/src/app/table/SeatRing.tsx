// Places every seat and its BetPill on the felt (layout.ts). Positions are CSS custom properties so one element
// serves layout B (< 768: --bx/--by + --bty, the block edge that sits on the place) and layouts A/C (>= 768: --x/--y,
// the avatar centre) without re-rendering on resize.
// BetPill: hung on the place wrapper, 4 px from what it sits against, so a growing block never meets it — B: below an
// opponent's block, above mine (F-JN-B1); A and C minimum: layout.ts pillAnchorA — beside the avatar, clear of its
// turn ring and corner token (centred on it: the A wrapper's top is the avatar's top and its centre the avatar's centre) or above the block
// (w5-r1-design-pre 9.1 ⑤); C (a phone held sideways): B's pill, on the block's side that faces the felt's middle
// (layout.ts pillSideC). Both pills are rendered and CSS shows the one of the current layout. Their wrappers are
// flex boxes: as block boxes the inline-flex pill sat on a text baseline, up to 3 px off the edge it is measured from
// (the ja font's taller line box brought the pill within 3.1 px of a D button — measured).
// `muted` is given in friend rooms only: then every other seat gets its Popover (Seat `menu`).
// Bots (story 3-3): the seat's "Backup move" (any fallback entry of this seat in the hand's log), "Leaves after this
// hand" (`leaving`), its M-REVEAL flip slot (its index in result.botReveals — not in the arena, where every card is
// open all hand) and its speech bubble (`speech`, drawn on the felt side: below a seat in the top half, above one in
// the bottom half — the bubble never covers the seat it belongs to).
import type { CSSProperties, ReactNode } from 'react';
import type { Card, HandResult, HandView, PlayerView, RoomPhase } from '@checky/engine/protocol';
import { defaults } from '@/config';
import { BotSpeechBubble } from '../chat/BotSpeechBubble';
import { BetPill } from './BetPill';
import { winOfView } from './FeltCentre';
import { handInPlay, seatTurnClock } from './format';
import { overBoard, pillAnchorA, pillSideC, screenPosition, seatPlaceB, seatPointA, seatPointC, type PillAnchorA, type PlaceB, type Point } from './layout';
import { Seat } from './Seat';
import { SeatEmpty } from './SeatEmpty';
import { useTableActions } from './TableActionsContext';

function wonBySeat(result: HandResult | null, seat: number): number | null {
  if (result === null) return null;
  let total = 0;
  for (const pot of result.pots) {
    pot.winners.forEach((w, i) => {
      if (w === seat) total += pot.shares[i] ?? 0;
    });
  }
  return total > 0 ? total : null;
}

function lastActionOf(hand: HandView | null, seat: number) {
  if (hand === null) return null;
  for (let i = hand.actions.length - 1; i >= 0; i--) {
    const a = hand.actions[i];
    if (a !== undefined && a.seat === seat) return a;
  }
  return null;
}

/** This seat's place in the hand-end reveal, or null when its cards do not flip. */
function revealSlot(reveals: readonly { seat: number }[], seat: number): { i: number; n: number } | null {
  const i = reveals.findIndex((r) => r.seat === seat);
  return i < 0 ? null : { i, n: reveals.length };
}

const pos = (a: Point, b: PlaceB, c: Point): CSSProperties =>
  ({ '--x': `${a.x}%`, '--y': `${a.y}%`, '--bx': b.left, '--by': b.top, '--bty': b.anchor === 'bottom' ? '-100%' : '0%', '--cx': `${c.x}%`, '--cy': `${c.y}%` }) as CSSProperties;

const PLACE = 'absolute left-(--bx) top-(--by) -translate-x-1/2 translate-y-(--bty) md:left-(--x) md:top-(--y) md:-translate-y-1/2 flat:left-(--cx) flat:top-(--cy) flat:-translate-y-1/2';
/** Layout C shows B's pill (also from 768, where A's would show) on the side layout.ts pillSideC gives. */
const PILL_C = { above: 'flat:flex flat:top-auto flat:bottom-full flat:mt-0 flat:mb-1', below: 'flat:flex flat:top-full flat:bottom-auto flat:mt-1 flat:mb-0' };
/**
 * Layout A pill against the place wrapper, measured from its centre line (the avatar's): half the avatar + 12 px, which
 * clears the turn ring (4 px, TurnTimer -inset-1) and the D / SB / BB token (8 px). Beside the avatar the pill is
 * centred in the avatar's height, so a taller pile does not move its amount; mine sits higher, clear of my big cards.
 */
const PILL_A: Record<PillAnchorA, string> = {
  left: 'top-0 h-(--avatar) items-center right-[calc(50%+var(--avatar)/2+var(--s-3))]',
  right: 'top-0 h-(--avatar) items-center left-[calc(50%+var(--avatar)/2+var(--s-3))]',
  above: 'bottom-full left-1/2 mb-1 -translate-x-1/2',
};

export interface SeatRingBots {
  speech: ReadonlyMap<number, string>;
  leaving: ReadonlySet<number>;
  /** Arena (A-02): the last line of every seat's plate (ArenaMiniOdds, the "Refilled" tag). The seats grow by it
   *  (layout.ts TALL), so TableLayout needs `tallSeats`. */
  foot?: ReadonlyMap<number, ReactNode>;
  /** Arena: face-up cards by seat from view.arena (the only card source there). */
  cards?: ((seat: number) => readonly [Card, Card] | null) | undefined;
}

const NO_BOTS: SeatRingBots = { speech: new Map(), leaving: new Set() };

export function SeatRing({ view, phase, muted = null, bots = NO_BOTS }: { view: PlayerView; phase: RoomPhase; muted?: ReadonlySet<number> | null; bots?: SeatRingBots }) {
  const { seats, hand, result, room, me } = view;
  const { role } = useTableActions();
  const count = seats.length;
  const turnKey = hand === null ? 'none' : `${hand.handId}:${hand.turnSeq}`;
  const winning = winOfView(view)?.cards ?? null;
  // Layout A centres a block on its point: half of TALL.aFoot makes it grow one way only (layout.ts).
  const grow = (position: number) => (bots.foot === undefined ? '' : position === 0 ? ' md:mt-2.5 flat:mt-0' : ' md:-mt-2.5 flat:mt-0');
  const reveals = view.arena === null ? (result?.botReveals ?? []) : [];
  return (
    <>
      {seats.map((s) => {
        const position = screenPosition(s.seat, me.seat, count);
        const a = seatPointA(position, count);
        const b = seatPlaceB(position, count);
        const bet = s.occupant?.inHand?.bet ?? 0;
        const anchor = pillAnchorA(position, count);
        return (
          <div key={s.seat} className={`${PLACE}${grow(position)}`} style={pos(a, b, seatPointC(position, count))} data-testid={`T-01.place${s.seat}`} data-fx-seat={s.seat}>
            {bet > 0 ? (
              <>
                <div className={`absolute left-1/2 z-(--z-bet) flex -translate-x-1/2 md:hidden ${position === 0 ? 'bottom-full mb-1' : 'top-full mt-1'} ${PILL_C[pillSideC(position, count)]}`} data-pill-side={pillSideC(position, count)}>
                  <BetPill amount={bet} />
                </div>
                <div className={`absolute z-(--z-bet) hidden md:flex flat:hidden ${PILL_A[anchor]} ${position === 0 ? 'md:-mt-3' : ''}`} data-pill-anchor={anchor}>
                  <BetPill amount={bet} />
                </div>
              </>
            ) : null}
            {s.occupant === null ? (
              <SeatEmpty seat={s.seat} canSit={room.seatsOpen === true && me.seat === null} canAdd={room.seatsOpen !== false} />
            ) : (
              <Seat
                seat={s.seat}
                occupant={s.occupant}
                isToAct={hand?.toAct === s.seat}
                turn={seatTurnClock(s, hand, room.settings, defaults)}
                turnKey={turnKey}
                frozen={phase === 'PAUSED'}
                inPlay={handInPlay(phase)}
                lastAction={lastActionOf(hand, s.seat)}
                isButton={hand?.buttonSeat === s.seat}
                isSB={hand?.sbSeat === s.seat}
                isBB={hand?.bbSeat === s.seat}
                wonAmount={wonBySeat(result, s.seat)}
                menu={
                  muted !== null && !s.occupant.isMe
                    ? { muted: muted.has(s.seat), canKick: role === 'host' && s.occupant.kind !== 'bot', bot: role === 'host' ? (s.occupant.bot?.engine ?? null) : null }
                    : null
                }
                backup={hand?.actions.some((x) => x.seat === s.seat && x.fallback === true) ?? false}
                leaving={bots.leaving.has(s.seat)}
                reveal={revealSlot(reveals, s.seat)}
                cards={bots.cards?.(s.seat)}
                winning={winning}
                foot={bots.foot?.get(s.seat)}
                overBoard={overBoard(position, count)}
              />
            )}
            {bots.speech.has(s.seat) ? <BotSpeechBubble text={bots.speech.get(s.seat)!} lang={room.lang} below={a.y < 50} seat={s.seat} /> : null}
          </div>
        );
      })}
    </>
  );
}
