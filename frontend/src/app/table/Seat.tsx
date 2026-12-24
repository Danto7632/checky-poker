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
// (ui-spec T-01 interaction, US12 AC2, US25 AC3); on a bot's seat the host gets "Remove bot" and "Change model or
// style" (an AI bot) or "Change style" (a house bot) instead (US29, ui-spec T-04).
// Bots (story 3-3, components 6, US28): BotAvatar with the provider letters, the BotBadge ("House" / "AI · Claude")
// in the badge row from 768 (below 768 the B line is too short — the badge text is in the aria-label instead),
// "Thinking…" on its turn (static under reduced motion — it is text), "Backup move" (warn, with its tooltip) for the
// rest of a hand in which house rules decided one of its moves, and "Leaves after this hand" once the host removed it
// mid-hand. M-REVEAL: a bot's cards flip in its slot of the hand-end reveal (`reveal`, reveal/timeline.ts).
// Folded / sitting out (w5-r2-design-pre section 3, AC-22 ④): only the avatar picture is dimmed (0.5 / 0.6) — the
// block, the revealed cards, the D button, the rings and the chips stay opaque — and the name / stack step down to
// --text-muted / --text-subtle (6.9 / 4.8 on --ink-850). Whole-seat opacity used to take the stack to 2.68 and a
// revealed card to 2.99. Three signals, none colour-only: the dimmed picture, the quieter plate and the chip text.
import { clsx } from 'clsx';
import type { ActionLogEntry, Card, Occupant } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { BotBadge, botBadgeText } from '../bots/BotBadge';
import { PlayingCard } from '../cards/PlayingCard';
import { useI18n, useT, type MessageKey } from '../i18n/useT';
import { countKey } from '../i18n/plural';
import { Avatar } from '../ui/Avatar';
import { Badge } from '../ui/Badge';
import { Popover, PopoverClose } from '../ui/Popover';
import { Tooltip } from '../ui/Tooltip';
import { flipStyle } from '../reveal/timeline';
import { useChipFormat } from './chips';
import { seatVisualState, type SeatVisualState, type TurnClock } from './format';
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
  /** Friend room, not my seat: the seat Popover. `canKick` = I am the host and this is a person; `bot` = I am the
   *  host and this is a bot (its engine picks "Change model or style" or "Change style"). */
  menu?: SeatMenuSpec | null;
  /** This hand's log has a house-rules backup decision of this seat (ActionLogEntry.fallback). */
  backup?: boolean;
  /** The host removed this bot during the hand: it leaves when the hand ends. */
  leaving?: boolean;
  /** M-REVEAL slot of this bot's flipping cards ({i of n} in the reveal's order); null = no flip. */
  reveal?: { i: number; n: number } | null;
  /** Arena: the face-up cards come from view.arena.bots[].holeCards only (A-02); undefined = occupant.inHand.cards. */
  cards?: readonly [Card, Card] | null | undefined;
}

export interface SeatMenuSpec {
  muted: boolean;
  canKick: boolean;
  bot?: 'llm' | 'rule' | null;
}

const ITEM = 'flex min-h-11 w-full items-center rounded-md px-3 text-left text-body hover:bg-input';
/** B badge-line chip (below 768 only): opaque, 16 tall, pill. */
const CHIP_B = 'max-md:h-4 max-md:rounded-pill max-md:border max-md:border-border-strong max-md:bg-raised';

function SeatMenu({ seat, menu }: { seat: number; menu: SeatMenuSpec }) {
  const t = useT();
  const { toggleMute, askKick, removeBot, editBot } = useTableActions();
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
      {menu.bot ? (
        <>
          <li>
            <PopoverClose asChild>
              <button type="button" className={ITEM} onClick={() => editBot(seat)} data-testid={`T-01.botChange${seat}`}>
                {t(menu.bot === 'llm' ? 'bot.change' : 'bot.changeStyle')}
              </button>
            </PopoverClose>
          </li>
          <li>
            <PopoverClose asChild>
              <button type="button" className={`${ITEM} text-critical`} onClick={() => removeBot(seat)} data-testid={`T-01.botRemove${seat}`}>
                {t('bot.remove')}
              </button>
            </PopoverClose>
          </li>
        </>
      ) : null}
    </ul>
  );
}

/** M-THINK: "Thinking" and three dots that light up in turn; under reduced motion they stand still. In the narrow B line
 *  the word is cut before the dots are. */
function Thinking() {
  const t = useT();
  return (
    <span className="flex min-w-0 text-micro text-muted-foreground">
      <span className="overflow-hidden">{t('seat.thinking').replace(/…$/, '')}</span>
      <span className="motion-think">
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </span>
  );
}

export function Seat({ seat, occupant, isToAct, turn, turnKey, frozen, inPlay, isButton, isSB, isBB, wonAmount, menu = null, backup = false, leaving = false, reveal = null, cards: cardsOverride }: SeatProps) {
  const { t, lang } = useI18n();
  const chips = useChipFormat();
  const state = seatVisualState(occupant, isToAct, inPlay);
  const statusKey = STATUS_KEY[state];
  const mineTurn = occupant.isMe && isToAct;
  const sep = t('common.listSep');
  const tail = [
    isToAct ? t('seat.sr.toAct') : '',
    isToAct && turn !== null ? t(countKey(lang, 'seat.sr.left', secondsOf(turn.remainingMs)), { s: String(secondsOf(turn.remainingMs)) }) : '',
    statusKey ? `${sep}${t(statusKey)}` : '',
    occupant.bot !== null ? `${sep}${botBadgeText(occupant.bot.engine, occupant.bot.provider, t)}` : '',
    backup ? `${sep}${t('seat.backup')}` : '',
    leaving ? `${sep}${t('bot.removeAfterHand')}` : '',
  ].join('');
  // The plural follows the stack as read: "1 chip" (w5-r3-design-pre section 2; n is the seat number, not a count).
  const label = t(chips.unit === 'bb' ? 'seat.sr.bb' : countKey(lang, 'seat.sr', occupant.stack), { n: String(seat + 1), name: occupant.name, chips: chips.format(occupant.stack), status: tail });
  const cards = cardsOverride !== undefined ? cardsOverride : (occupant.inHand?.cards ?? null);
  // Only the picture dims (AC-22 ④); the plate's text steps down a tone instead.
  const quiet = state === 'folded' || state === 'sittingOut';
  const dim = clsx('size-full transition-opacity duration-(--dur-base) ease-(--ease-out)', state === 'folded' && 'opacity-50', state === 'sittingOut' && 'opacity-60');
  const avatar =
    occupant.kind === 'bot' ? (
      <BotAvatar seat={seat} size={40} engine={occupant.bot?.engine ?? 'rule'} provider={occupant.bot?.provider ?? null} className={dim} />
    ) : (
      <Avatar name={occupant.name} seed={occupant.avatarSeed} seat={seat} size={48} className={dim} />
    );
  return (
    <section
      aria-label={label}
      data-testid={`T-01.seat${seat}`}
      data-state={state}
      className={clsx('relative flex flex-col items-center gap-1 md:w-28', occupant.isMe ? 'w-24' : 'w-18')}
    >
      <div className={clsx('relative size-(--avatar) rounded-pill', wonAmount !== null && 'ring-2 ring-good')} data-fx="avatar">
        {/* M-TURN glow: its own box, so it can fade in; a new turn right after my last one fades it in again. */}
        {mineTurn ? <span key={turnKey} aria-hidden="true" className="motion-fade-in-base pointer-events-none absolute inset-0 rounded-pill shadow-turn motion-reduce:animate-none" /> : null}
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
            {/* The flip lives on an inner box: the outer one carries the centring translate, which an animated
                transform would replace. */}
            <div className={clsx('flex gap-0.5', reveal !== null && 'motion-reveal-flip')} data-fx="cards" data-motion={reveal !== null ? 'flip' : undefined} style={reveal !== null ? flipStyle(reveal.i, reveal.n) : undefined}>
              <PlayingCard card={cards[0]} size="mini" />
              <PlayingCard card={cards[1]} size="mini" />
            </div>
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
        <span className={clsx('w-full truncate text-center text-micro leading-ui font-semibold md:text-small md:leading-normal', quiet && 'text-muted-foreground')} data-testid={`T-01.seatName${seat}`}>
          {occupant.name}
          {occupant.isMe ? ` · ${t('seat.you')}` : ''}
        </span>
        <span className={clsx('num text-micro leading-ui md:text-small md:leading-normal', quiet ? 'text-subtle' : 'text-muted-foreground')} data-testid={`T-01.seatStack${seat}`} data-chips={occupant.stack} data-compact="">
          {chips.format(occupant.stack, { compact: true })}
        </span>
      </div>
      {/* B: one line over the avatar's bottom edge (absolute — the block keeps its height); A: a row under the plate. */}
      <div aria-hidden="true" className="absolute top-[calc(var(--avatar)-var(--s-2))] left-1/2 z-(--z-cards) flex h-4 w-full -translate-x-1/2 items-center justify-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap md:static md:h-auto md:translate-x-0 md:flex-wrap md:overflow-visible md:whitespace-normal">
        {isSB ? <Badge className={clsx(CHIP_B, 'max-md:text-foreground')}>SB</Badge> : null}
        {isBB ? <Badge className={clsx(CHIP_B, 'max-md:text-foreground')}>BB</Badge> : null}
        {state === 'thinking' ? <Thinking /> : null}
        {statusKey && state !== 'thinking' ? (
          <Badge tone={state === 'reconnecting' ? 'warn' : 'neutral'} caps={false} className={clsx(CHIP_B, state !== 'reconnecting' && 'max-md:text-foreground')}>
            {t(statusKey)}
          </Badge>
        ) : null}
        {occupant.bot !== null ? (
          <span className="hidden md:inline-flex">
            <BotBadge engine={occupant.bot.engine} provider={occupant.bot.provider} />
          </span>
        ) : null}
        {backup ? (
          <Tooltip content={t('seat.backup.tip')}>
            <span className="inline-flex" data-testid={`T-01.backup${seat}`}>
              <Badge tone="warn" caps={false} className={CHIP_B}>
                {t('seat.backup')}
              </Badge>
            </span>
          </Tooltip>
        ) : null}
        {leaving ? (
          <Badge tone="neutral" caps={false} className={clsx(CHIP_B, 'max-md:text-foreground')} data-testid={`T-01.leaving${seat}`}>
            {t('bot.removeAfterHand')}
          </Badge>
        ) : null}
        {wonAmount !== null ? (
          <span className={clsx('num text-small font-semibold text-good max-md:inline-flex max-md:items-center max-md:px-1.5 max-md:text-micro', CHIP_B)}>{chips.delta(wonAmount)}</span>
        ) : null}
      </div>
    </section>
  );
}
