// ReplayStage (components.md 8, ui-spec V-02 / SH-02): one ReplayFrame drawn with the live table's pieces — Felt, Seat,
// BetPill, FeltCentre, the HandResult rows — without any interaction (no seat menus, no turn ring, no clock).
//   seats    who sat where and their names / bots come from record.seats; stack, bet, folded, all-in and the face-up
//            cards come from the frame only (my cards, showdown hands, bot reveals — never anything else, D12/D17)
//   pot      design-pre §7.3: settled pots + bets in front while the street is not COMPLETE (review/record.framePot)
//   result   on the COMPLETE frame, the live HandResult rows from the record (pots, returned, showdown), the rank
//            sentence from the engine's rankDetail([...cards, ...board]), the winning five from its bestFive; the felt
//            names the winner and marks those cards as the live table does
//   motion   the live table's M-BET, M-POT, M-BOARD and M-WIN on a single step forward (TableMotion); any other move is
//            instant, and there is no sound
//   thought  a bot's thought for the action this frame shows, as plain text under the felt
// Seat positions follow the live table: the recording seat at the bottom (screenPosition), the table's seat count for
// the layout, only the dealt seats drawn. Avatar seeds are the seat numbers (a record carries no avatar seed).
// "· You" marks the recording seat only on my own records: in a shared hand (mode 'shared') that seat is Hero, the
// person who shared it, not whoever is watching.
import { useMemo, type CSSProperties } from 'react';
import type { Occupant } from '@checky/engine/protocol';
import { bestFive, rankDetail, type HandRecordV1, type ReplayFrame } from '@checky/engine/record';
import { useI18n } from '../i18n/useT';
import { BetPill } from '../table/BetPill';
import { Felt } from '../table/Felt';
import { FeltCentreFrame } from '../table/FeltCentre';
import { rankPartsFromDetail, winOf } from '../table/format';
import { ResultRows, useRankSentence } from '../table/HandResult';
import { feltCap, screenPosition, seatPlaceB, seatPointA } from '../table/layout';
import { Seat } from '../table/Seat';
import { TableMotion } from '../table/TableMotion';
import { framePot, motionView } from './record';

const PLACE = 'absolute left-(--bx) top-(--by) -translate-x-1/2 translate-y-(--bty) md:left-(--x) md:top-(--y) md:-translate-y-1/2';

function occupantAt(seat: HandRecordV1['seats'][number], fs: ReplayFrame['seats'][number], shared: boolean): Occupant {
  return {
    kind: seat.kind === 'bot' ? 'bot' : 'human',
    name: seat.name,
    avatarSeed: seat.seat,
    isHost: false,
    isMe: seat.kind === 'me' && !shared,
    status: 'ACTIVE',
    connected: true,
    stack: fs.stack,
    bot: seat.bot,
    inHand: { bet: fs.bet, committed: 0, folded: fs.folded, allIn: fs.allIn, position: '', cards: fs.cards, lastActionIndex: null },
  };
}

/** Chips each seat won in the record's pots (the COMPLETE frame's "won" mark). */
function wonBy(record: HandRecordV1, seat: number): number | null {
  let total = 0;
  for (const pot of record.pots) pot.winners.forEach((w, k) => (total += w === seat ? (pot.shares[k] ?? 0) : 0));
  return total > 0 ? total : null;
}

export function ReplayStage({ record, frame }: { record: HandRecordV1; frame: ReplayFrame }) {
  const { t } = useI18n();
  const sentence = useRankSentence();
  const count = record.table.seatCount;
  const done = frame.street === 'COMPLETE';
  const nameOf = (seat: number) => record.seats.find((s) => s.seat === seat)?.name ?? '';
  const rankOf = (seat: number) => {
    const shown = record.showdown.find((s) => s.seat === seat);
    const detail = shown === undefined ? null : rankDetail([...shown.cards, ...record.board]);
    return detail === null ? null : sentence(rankPartsFromDetail(detail));
  };
  const win = done
    ? winOf(record.pots, (seat) => {
        const shown = record.showdown.find((s) => s.seat === seat);
        return shown === undefined ? null : bestFive([...shown.cards, ...record.board]);
      })
    : null;
  const winner = win?.seats[0] ?? -1;
  const motion = useMemo(() => motionView(record, frame), [record, frame]);
  const actor = frame.action === null ? null : nameOf(frame.action.seat);
  return (
    <div className="flex w-full flex-col items-center gap-3" data-testid="V-02.stage" data-frame={frame.i}>
      <div className="flex w-full justify-center pt-20 pb-18 md:pt-22 md:pb-22">
        <div className="relative flex w-full justify-center" style={{ '--felt-cap': feltCap(count) } as CSSProperties}>
          <Felt logo={false}>
            {record.seats.map((s) => {
              const fs = frame.seats.find((x) => x.seat === s.seat);
              if (fs === undefined) return null;
              const position = screenPosition(s.seat, record.me.seat, count);
              const a = seatPointA(position, count);
              const b = seatPlaceB(position, count);
              const style = { '--x': `${a.x}%`, '--y': `${a.y}%`, '--bx': b.left, '--by': b.top, '--bty': b.anchor === 'bottom' ? '-100%' : '0%' } as CSSProperties;
              return (
                <div key={s.seat} className={PLACE} style={style} data-fx-seat={s.seat}>
                  {fs.bet > 0 ? (
                    <div className={`absolute left-1/2 z-(--z-bet) flex -translate-x-1/2 ${position === 0 ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
                      <BetPill amount={fs.bet} />
                    </div>
                  ) : null}
                  <Seat
                    seat={s.seat}
                    occupant={occupantAt(s, fs, record.mode === 'shared')}
                    isToAct={false}
                    turn={null}
                    turnKey=""
                    frozen={false}
                    inPlay={!done}
                    lastAction={null}
                    isButton={record.table.buttonSeat === s.seat}
                    isSB={record.table.sbSeat === s.seat}
                    isBB={record.table.bbSeat === s.seat}
                    wonAmount={done ? wonBy(record, s.seat) : null}
                    cards={fs.cards}
                    winning={win?.cards ?? null}
                    dense
                  />
                </div>
              );
            })}
            <FeltCentreFrame
              board={frame.board}
              small
              pot={framePot(frame)}
              win={win === null ? null : { win, names: win.seats.map(nameOf), mine: win.seats.length === 1 && winner === record.me.seat && record.mode !== 'shared', rank: rankOf(winner) }}
            />
            {/* Keyed by hand, so opening another record moves nothing. Silent: motion-spec section 4. */}
            <TableMotion key={record.handId} view={motion} />
          </Felt>
        </div>
      </div>
      {frame.thought !== null && actor !== null ? (
        <p className="max-w-prose text-small break-words whitespace-pre-wrap text-foreground" lang={record.lang} data-testid="V-02.thought">
          <span className="font-medium text-muted-foreground">{t('reveal.thought')} · {actor}: </span>
          {frame.thought}
        </p>
      ) : null}
      {done ? <ResultRows pots={record.pots} returned={record.returned} showdown={record.showdown.length > 0} people={record.seats.some((s) => s.kind !== 'bot')} nameOf={nameOf} rankOf={rankOf} screen="V-02" /> : null}
    </div>
  );
}
