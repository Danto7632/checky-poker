// Seat (components.md 3.3). Visual state from format.seatVisualState; the turn ring only when `turn` is not null
// (seatTurnClock). My turn adds the --e-turn glow and the accent name plate even without a clock (No limit): the
// turn signal and the time signal are separate.
//
// a11y: <section aria-label> = seat.sr + tail (", to act", ", N seconds left" only with a clock, the status chip).
// Live changes are announced by TableAnnouncer, not by this label.
// Block (F-JN-B1, components 3.3): A 112 wide; B compact — opponents 72, me 96, name and stack one --fs-micro line each
// at --lh-ui (ja too), and the badge line (SB/BB, status chip, Thinking…, won amount) laid over the avatar's bottom
// edge, one line, cut with an ellipsis (the full state is in the aria-label). Revealed cards are drawn OVER the avatar
// (two mini cards, centred) in every layout, so a seat does not grow at showdown and the felt never moves.
// B badge line over revealed cards (w5-r1-design-pre 9.1 ⑥b): it is drawn above them (z = --z-cards and later in the
// DOM), and every chip in it is opaque — --ink-850 + 1 px --line-strong, the tone in the text (accessibility.md 1:
// --text 14.8, --warn 9.3, --good 9.4) — so a winner's amount stays readable on a white card, where --good alone is
// about 1.6. The won amount is such a chip too (16 tall, pill, 6 px sides). A keeps the 1.12 badges in their own row.
// Friend room, someone else's seat (`menu`): the avatar is a button named after the player that opens the seat
// Popover — Mute chat / Unmute (my screen only) and, for the host on a person's seat, "Remove from room…"
// (ui-spec T-01 interaction, US12 AC2, US25 AC3). The bot items (remove, change) are 3-3's.
import { clsx } from 'clsx';
import type { ActionLogEntry, Occupant } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { PlayingCard } from '../cards/PlayingCard';
import { useI18n, useT, type MessageKey } from '../i18n/useT';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Popover, PopoverClose } from '../ui/Popover';
import { formatChips, formatDelta, seatVisualState, type SeatVisualState, type TurnClock } from './format';
import { useTableActions } from './TableActionsContext';
import { TurnTimer } from './TurnTimer';
import { secondsOf } from './useCountdown';

const STATUS_KEY: Partial<Record<SeatVisualState, MessageKey>> = {
  waitingNext: 'seat.joinsNext',
  sittingOut: 'seat.sittingOut',
  reconnecting: 'seat.reconnecting',
  folded: 'seat.folded',
  allIn: 'seat.allIn',
  thinking: 'seat.thinking',
};

export interface SeatProps {
  seat: number;
  occupant: Occupant;
  isToAct: boolean;
  turn: TurnClock | null;
  turnKey: string;
  frozen: boolean;
  /** format.handInPlay(room.phase): the All-in badge is a live-hand state only (R0-L15). */
  inPlay: boolean;
  lastAction: ActionLogEntry | null;
  isButton: boolean;
  isSB: boolean;
  isBB: boolean;
  wonAmount: number | null;
  /** Friend room, not my seat: the seat Popover. `canKick` = I am the host and this is a person. */
  menu?: { muted: boolean; canKick: boolean } | null;
}

const ITEM = 'flex min-h-11 w-full items-center rounded-md px-3 text-left text-body hover:bg-input';
/** B badge-line chip (below 768 only): opaque, 16 tall, pill. */
const CHIP_B = 'max-md:h-4 max-md:rounded-pill max-md:border max-md:border-border-strong max-md:bg-raised';

function SeatMenu({ seat, menu }: { seat: number; menu: { muted: boolean; canKick: boolean } }) {
  const t = useT();
  const { toggleMute, askKick } = useTableActions();
  return (
    <ul className="flex min-w-44 flex-col" data-testid={`T-01.seatMenu${seat}`}>
      <li>
        <PopoverClose asChild>
          <button type="button" className={ITEM} onClick={() => toggleMute(seat)} data-testid={`T-01.mute${seat}`}>
            {t(menu.muted ? 'chat.unmute' : 'chat.mute')}
          </button>
        </PopoverClose>
      </li>
      {menu.canKick ? (
        <li>
          <PopoverClose asChild>
            <button type="button" className={`${ITEM} text-critical`} onClick={() => askKick(seat)} data-testid={`T-01.kick${seat}`}>
              {t('kick.menu')}
            </button>
          </PopoverClose>
        </li>
      ) : null}
    </ul>
  );
}

export function Seat({ seat, occupant, isToAct, turn, turnKey, frozen, inPlay, isButton, isSB, isBB, wonAmount, menu = null }: SeatProps) {
  const { t, lang } = useI18n();
  const state = seatVisualState(occupant, isToAct, inPlay);
  const statusKey = STATUS_KEY[state];
  const mineTurn = occupant.isMe && isToAct;
  const sep = t('common.listSep');
  const tail = [
    isToAct ? t('seat.sr.toAct') : '',
    isToAct && turn !== null ? t('seat.sr.left', { s: String(secondsOf(turn.remainingMs)) }) : '',
    statusKey ? `${sep}${t(statusKey)}` : '',
  ].join('');
  const label = t('seat.sr', { n: String(seat + 1), name: occupant.name, chips: formatChips(occupant.stack, lang), status: tail });
  const cards = occupant.inHand?.cards ?? null;
  const avatar =
    occupant.kind === 'bot' ? (
      <BotAvatar seat={seat} size={40} className="size-full" />
    ) : (
      <Avatar name={occupant.name} seed={occupant.avatarSeed} seat={seat} size={48} className="size-full" />
    );
  return (
    <section
      aria-label={label}
      data-testid={`T-01.seat${seat}`}
      className={clsx(
        'relative flex flex-col items-center gap-1 transition-opacity motion-transition md:w-28',
        occupant.isMe ? 'w-24' : 'w-18',
        state === 'folded' && 'opacity-50',
        state === 'sittingOut' && 'opacity-60',
      )}
    >
      <div className={clsx('relative size-(--avatar) rounded-pill', mineTurn && 'shadow-turn', wonAmount !== null && 'ring-2 ring-good')}>
        {menu !== null ? (
          <Popover
            trigger={
              <button type="button" aria-label={occupant.name} aria-haspopup="dialog" className="size-full rounded-pill before:absolute before:-inset-1" data-testid={`T-01.seatButton${seat}`}>
                {avatar}
              </button>
            }
          >
            <SeatMenu seat={seat} menu={menu} />
          </Popover>
        ) : (
          avatar
        )}
        {cards ? (
          <div className="pointer-events-none absolute top-1/2 left-1/2 z-(--z-cards) flex -translate-x-1/2 -translate-y-1/2 gap-0.5" data-testid={`T-01.seatCards${seat}`}>
            <PlayingCard card={cards[0]} size="mini" />
            <PlayingCard card={cards[1]} size="mini" />
          </div>
        ) : null}
        <TurnTimer turn={turn} mine={occupant.isMe} turnKey={turnKey} frozen={frozen} />
        {isButton ? (
          <span aria-hidden="true" className="absolute -right-2 -bottom-1 inline-flex size-5.5 items-center justify-center rounded-pill bg-card-face text-micro font-bold text-suit-black">
            D
          </span>
        ) : null}
      </div>
      <div
        aria-hidden="true"
        className={clsx(
          'flex w-full flex-col items-center rounded-md border px-1.5 py-0.5',
          occupant.isMe ? 'border-foreground' : 'border-transparent',
          mineTurn ? 'bg-primary-soft' : 'bg-raised',
        )}
      >
        <span className="w-full truncate text-center text-micro leading-ui font-semibold md:text-small md:leading-normal">
          {occupant.name}
          {occupant.isMe ? ` · ${t('seat.you')}` : ''}
        </span>
        <span className="num text-micro leading-ui text-muted-foreground md:text-small md:leading-normal">{formatChips(occupant.stack, lang, true)}</span>
      </div>
      {/* B: one line over the avatar's bottom edge (absolute — the block keeps its height); A: a row under the plate. */}
      <div aria-hidden="true" className="absolute top-[calc(var(--avatar)-var(--s-2))] left-1/2 z-(--z-cards) flex h-4 w-full -translate-x-1/2 items-center justify-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap md:static md:h-auto md:translate-x-0 md:flex-wrap md:overflow-visible md:whitespace-normal">
        {isSB ? <Badge className={clsx(CHIP_B, 'max-md:text-foreground')}>SB</Badge> : null}
        {isBB ? <Badge className={clsx(CHIP_B, 'max-md:text-foreground')}>BB</Badge> : null}
        {state === 'thinking' ? <span className="text-micro text-muted-foreground">{t('seat.thinking')}</span> : null}
        {statusKey && state !== 'thinking' ? (
          <Badge tone={state === 'reconnecting' ? 'warn' : 'neutral'} caps={false} className={clsx(CHIP_B, state !== 'reconnecting' && 'max-md:text-foreground')}>
            {t(statusKey)}
          </Badge>
        ) : null}
        {wonAmount !== null ? (
          <span className={clsx('num text-small font-semibold text-good max-md:inline-flex max-md:items-center max-md:px-1.5 max-md:text-micro', CHIP_B)}>{formatDelta(wonAmount, lang)}</span>
        ) : null}
      </div>
    </section>
  );
}
