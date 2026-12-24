// FeltCentre (components.md 3.6, ui-spec T-01 "felt centre · bottom slot", W5 R0-2 R0-L19): the one element in the
// middle of the felt. The Board is the anchor — centred at layout.BOARD_POINT (50 %, 56 %) — and the PotDisplay is
// attached to the board's top edge (bottom: 100 % + 8 px). Being one box in one flow, the pot can never overlap the
// board, and the board does not move when the pot appears or goes.
//
// Nothing with a button lives on the felt any more: the between-hands pill, the refill card and the sit-out card are
// in the bottom slot (BottomSlot.tsx), so no button can end up under the board cards (MS-R0-3 D4).
// The pot shows only while a hand is played (format.handInPlay): between hands its chips are already shared out (the
// amounts are in HandResult), and a leftover "POT" met the badges of a top seat whose cards were revealed (O2).
// FeltCentreFrame is the same placement from plain values: the replay (V-02, SH-02) decides "hand in play" from the
// frame's street instead of a room phase (w5-r3-design-pre §7.3) and passes pot = null on its COMPLETE frame.
// Once the hand is decided the pot's place says who won it, how much and with what (WinBanner), and the board shows which
// of its cards made the hand (format.winOf).
// The pot leaves the view the moment the hand ends; M-WIN (TableMotion) shows its last moments with a silent copy.
import type { Card, PlayerView } from '@checky/engine/protocol';
import { Board } from './Board';
import { handInPlay, potTotal, winOf, type Win } from './format';
import { useRankText } from './HandResult';
import { BOARD_POINT } from './layout';
import { PotDisplay } from './PotDisplay';
import { WinBanner } from './WinBanner';

export interface FeltCentreFrameProps {
  board: readonly Card[];
  pot: { total: number; pots: readonly { amount: number }[] } | null;
  /** The decided hand; `rank` is the winning hand in words, null without a showdown. */
  /** A replay's small felt: the winner's lines stay at their phone size, clear of the top seat. */
  small?: boolean;
  win?: { win: Win; names: readonly string[]; mine: boolean; rank: string | null } | null;
}

export function FeltCentreFrame({ board, pot, small = false, win = null }: FeltCentreFrameProps) {
  return (
    <div className="absolute z-(--z-cards) -translate-x-1/2 -translate-y-1/2" style={{ left: `${BOARD_POINT.x}%`, top: `${BOARD_POINT.y}%` }}>
      {pot !== null ? (
        <div className="absolute bottom-full left-1/2 mb-2 w-max max-w-full -translate-x-1/2">
          <PotDisplay total={pot.total} pots={pot.pots} />
        </div>
      ) : win !== null ? (
        <div className={`absolute bottom-full left-1/2 w-full -translate-x-1/2 ${small ? 'mb-2.5' : 'mb-3'}`}>
          <WinBanner amount={win.win.amount} names={win.names} mine={win.mine} rank={win.rank} small={small} />
        </div>
      ) : null}
      <Board cards={board} winning={win?.win.cards ?? null} />
    </div>
  );
}

/** The live table's decided hand, or null while it is played. */
export function winOfView(view: PlayerView): Win | null {
  const { result } = view;
  return result === null || handInPlay(view.room.phase) ? null : winOf(result.pots, (seat) => result.showdown.find((s) => s.seat === seat)?.best5 ?? null);
}

export function FeltCentre({ view }: { view: PlayerView }) {
  const rankText = useRankText();
  const hand = view.hand;
  const win = winOfView(view);
  const shown = view.result?.showdown.find((s) => s.seat === win?.seats[0]);
  return (
    <FeltCentreFrame
      board={hand?.board ?? []}
      pot={handInPlay(view.room.phase) ? { total: potTotal(hand, view.seats), pots: hand?.pots ?? [] } : null}
      win={
        win === null
          ? null
          : {
              win,
              names: win.seats.map((seat) => view.seats.find((s) => s.seat === seat)?.occupant?.name ?? ''),
              mine: view.me.seat !== null && win.seats.length === 1 && win.seats[0] === view.me.seat,
              rank: shown === undefined ? null : rankText(shown),
            }
      }
    />
  );
}
