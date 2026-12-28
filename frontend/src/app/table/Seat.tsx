// Seat (components.md 3.3). Visual state from format.seatVisualState; the turn ring only when `turn` is not null
// (seatTurnClock). My turn adds the --e-turn glow and the accent name plate even without a clock (No limit): the
// turn signal and the time signal are separate.
//
// a11y: <section aria-label> = seat.sr + tail (", to act", ", N seconds left" only with a clock, the status chip).
// Live changes are announced by TableAnnouncer, not by this label.
// Block: avatar and name plate, the same height whatever the seat shows, so nothing on the table moves when a mark comes
// or goes — A 112 wide, B compact (opponents 72, me 96; one --fs-micro line each for name and stack at --lh-ui, ja too).
// C (the live table on a phone held sideways, `flat`): the block lies down — the avatar, then B's compact plate beside
// it, 124 wide and as high as the avatar — so the top row hardly reaches into the felt and mine hardly below it. Shown
// cards (smaller there) start at the avatar's left edge and reach over the plate's start, whose words move over — a
// block at the column's edge has no room at its left, and one at the right must not reach further towards the board.
// My own shown cards are not drawn over my avatar there: my two cards lie right beside it.
// Revealed cards are drawn OVER the avatar (two mini cards, centred), so a seat does not grow at showdown either.
// Marks: the D, SB or BB of the hand is a round token on the avatar's corner, over revealed cards too (heads-up the
// button is the small blind and shows D). Everything else that can be said about a seat is ONE mark at a time (seatMark, most important first; the
// aria-label has them all). On a roomy A table it hangs under the plate, where the block's height does not count it; in B
// and on a phone held sideways — and with `dense`, a replay's small felt — it takes the stack's line inside the plate,
// so it never lies on the cards or runs past the screen edge. So does the mark of a seat over the board (`overBoard`)
// while the felt is low: hanging there it would lie on the winner's lines (WinBanner), and the AI badge is left out.
// Friend room, someone else's seat (`menu`): the avatar is a button named after the player that opens the seat
// Popover — Mute chat / Unmute (my screen only) and, for the host on a person's seat, "Remove from room…"
// (ui-spec T-01 interaction, US12 AC2, US25 AC3); on a bot's seat the host gets "Remove bot" and "Change model or
// style" (an AI bot) or "Change style" (a house bot) instead (US29, ui-spec T-04).
// Bots (story 3-3, components 6, US28): BotAvatar with the seat's own face, "Thinking…" on its turn, "Backup move" (warn,
// with its tooltip) after house rules decided one of its moves in this hand, and "Leaves after this hand" once the host
// removed it mid-hand. An AI bot also has the "AI" tag on its avatar and, on a roomy table and with nothing more urgent to
// say, its "AI · Claude" badge; a house bot has no badge, its face says it. M-REVEAL: a bot's cards flip in its slot of
// the hand-end reveal (`reveal`, reveal/timeline.ts). `winning`: the cards of the winning hand, once it is decided.
// Folded / sitting out (w5-r2-design-pre section 3, AC-22 ④): only the avatar picture is dimmed (0.5 / 0.6) — the
// block, the revealed cards, the D button, the rings and the chips stay opaque — and the name / stack step down to
// --text-muted / --text-subtle (6.9 / 4.8 on --ink-850). Whole-seat opacity used to take the stack to 2.68 and a
// revealed card to 2.99. Signals while the hand is played, none colour-only: the dimmed picture, the quieter plate and
// the word; once it is over the word goes (the stack counts again).
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import type { ActionLogEntry, Card, Occupant } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { BotBadge, botBadgeText } from '../bots/BotBadge';
import { PlayingCard } from '../cards/PlayingCard';
import { useI18n, useT, type MessageKey } from '../i18n/useT';
import { countKey } from '../i18n/plural';
import { Avatar } from '../ui/Avatar';
import { Popover, PopoverClose } from '../ui/Popover';
import { Tooltip } from '../ui/Tooltip';
import { flipStyle } from '../reveal/timeline';
import { useChipFormat } from './chips';
import { cardState, seatVisualState, type SeatVisualState, type TurnClock } from './format';
import { useTableActions } from './TableActionsContext';
import { TurnTimer } from './TurnTimer';
import { secondsOf } from './useCountdown';

const STATUS_KEY: Partial<Record<SeatVisualState, MessageKey>> = {
  waitingNext: 'seat.joinsNext',
  waitingBB: 'seat.waitingBB',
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
  winning?: ReadonlySet<Card> | null;
  /** Arena: one more line at the bottom of the plate, read by assistive tech (the rest of the plate is in the label). */
  foot?: ReactNode;
  /** A small felt (replays): the mark stays inside the plate at every width and an AI bot shows only its tag. */
  dense?: boolean;
  /** The block ends over the board (layout.ts overBoard): what hangs under the plate needs a high felt. */
  overBoard?: boolean;
}

export interface SeatMenuSpec {
  muted: boolean;
  canKick: boolean;
  bot?: 'llm' | 'rule' | null;
}

const ITEM = 'flex min-h-11 w-full items-center rounded-md px-3 text-left text-body hover:bg-input';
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
    <span className="flex min-w-0">
      <span className="overflow-hidden">{t('seat.thinking').replace(/…$/, '')}</span>
      <span className="motion-think">
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </span>
  );
}

type Mark = 'won' | 'backup' | 'leaving' | 'ai' | Exclude<SeatVisualState, 'active'>;

/** The one thing said about a seat besides its name and stack, most important first. */
function seatMark(state: SeatVisualState, has: { won: boolean; backup: boolean; leaving: boolean; ai: boolean }, inPlay: boolean): Mark | null {
  if (has.won) return 'won';
  if (state !== 'active' && state !== 'folded') return state;
  if (has.leaving) return 'leaving';
  if (has.backup) return 'backup';
  if (state === 'folded' && inPlay) return 'folded';
  return has.ai ? 'ai' : null;
}

/** The mark in the stack's place (B, dense) and, on a roomy table, hanging under the plate as a tag on the felt. */
const MARK_IN = 'flex w-full items-center justify-center truncate text-micro leading-ui font-semibold flat:text-micro flat:leading-ui';
const MARK_AI = 'absolute top-full left-1/2 mt-1 -translate-x-1/2';
const MARK_UNDER = 'md:text-small md:leading-normal roomy:absolute roomy:top-full roomy:left-1/2 roomy:mt-1 roomy:h-5 roomy:w-max roomy:max-w-40 roomy:-translate-x-1/2 roomy:rounded-xs roomy:border roomy:border-border-strong roomy:bg-raised roomy:px-1.5 roomy:text-micro';
/** The same tag for a seat over the board, on a high felt only (tailwind.css `high`). */
const MARK_UNDER_HIGH = 'md:text-small md:leading-normal high:absolute high:top-full high:left-1/2 high:mt-1 high:h-5 high:w-max high:max-w-40 high:-translate-x-1/2 high:rounded-xs high:border high:border-border-strong high:bg-raised high:px-1.5 high:text-micro';

export function Seat({ seat, occupant, isToAct, turn, turnKey, frozen, inPlay, isButton, isSB, isBB, wonAmount, menu = null, backup = false, leaving = false, reveal = null, cards: cardsOverride, winning = null, foot = null, dense = false, overBoard = false }: SeatProps) {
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
  const shown = seatMark(state, { won: wonAmount !== null, backup, leaving, ai: occupant.bot?.engine === 'llm' && !dense }, inPlay);
  // My own wait for the big blind is a full sentence beside my seat (TableScreen): not twice, next to each other.
  const mark = shown === 'waitingBB' && occupant.isMe ? null : shown;
  // The AI badge is an extra for wide screens and replaces nothing.
  const inPlate = mark !== null && mark !== 'ai';
  const token = isButton ? 'D' : isSB ? 'SB' : isBB ? 'BB' : null;
  const avatar =
    occupant.kind === 'bot' ? (
      <BotAvatar seat={seat} size={40} engine={occupant.bot?.engine ?? 'rule'} className={dim} />
    ) : (
      <Avatar name={occupant.name} seed={occupant.avatarSeed} seat={seat} size={48} className={dim} />
    );
  return (
    <section
      aria-label={label}
      data-testid={`T-01.seat${seat}`}
      data-state={state}
      className={clsx('relative flex flex-col items-center gap-1 md:w-28 flat:w-31 flat:flex-row', occupant.isMe ? 'w-24' : 'w-18')}
    >
      <div className={clsx('relative size-(--avatar) shrink-0 rounded-pill', wonAmount !== null && 'ring-2 ring-good')} data-fx="avatar">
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
          <div className={clsx('pointer-events-none absolute top-1/2 left-1/2 z-(--z-cards) flex -translate-x-1/2 -translate-y-1/2 gap-0.5 flat:left-0 flat:translate-x-0', occupant.isMe && !dense && 'flat:hidden')} data-testid={`T-01.seatCards${seat}`}>
            {/* The flip lives on an inner box: the outer one carries the centring translate, which an animated
                transform would replace. */}
            <div className={clsx('flex gap-0.5', reveal !== null && 'motion-reveal-flip')} data-fx="cards" data-motion={reveal !== null ? 'flip' : undefined} style={reveal !== null ? flipStyle(reveal.i, reveal.n) : undefined}>
              <PlayingCard card={cards[0]} size="mini" state={cardState(cards[0], winning)} />
              <PlayingCard card={cards[1]} size="mini" state={cardState(cards[1], winning)} />
            </div>
          </div>
        ) : null}
        <TurnTimer turn={turn} mine={occupant.isMe} turnKey={turnKey} frozen={frozen} />
        {token !== null ? (
          <span
            aria-hidden="true"
            className={clsx(
              'absolute -bottom-1 z-(--z-cards) inline-flex size-5.5 items-center justify-center rounded-pill text-micro font-bold',
              cards ? '-right-5.5 flat:-right-2' : '-right-2', // past the cards' suits: revealed cards are wider than the avatar (C: the plate is there)
              isButton ? 'bg-card-face text-suit-black' : 'border border-border-strong bg-raised text-foreground',
            )}
          >
            {token}
          </span>
        ) : null}
      </div>
      <div
        className={clsx(
          'relative flex w-full flex-col items-center rounded-md border px-1 py-0.5 flat:min-w-0 flat:flex-1',
          cards && !occupant.isMe && !dense && 'flat:pl-6', // C: the shown cards reach 22 px over the plate
          occupant.isMe ? 'border-foreground' : 'border-transparent',
          mineTurn ? 'bg-primary-soft' : 'bg-raised',
        )}
      >
        <span aria-hidden="true" className="contents">
        <span className={clsx('w-full truncate text-center text-micro leading-ui font-semibold md:text-small md:leading-normal flat:text-micro flat:leading-ui', quiet && 'text-muted-foreground')} data-testid={`T-01.seatName${seat}`}>
          {occupant.name}
          {occupant.isMe ? ` · ${t('seat.you')}` : ''}
        </span>
        <span
          className={clsx('num text-micro leading-ui md:text-small md:leading-normal flat:text-micro flat:leading-ui', quiet ? 'text-subtle' : 'text-muted-foreground', inPlate && (dense ? 'hidden' : overBoard ? 'hidden high:inline' : 'hidden roomy:inline'))}
          data-testid={`T-01.seatStack${seat}`}
          data-chips={occupant.stack}
          data-compact=""
        >
          {chips.format(occupant.stack, { compact: true })}
        </span>
        {mark === 'ai' ? (
          <span className={clsx('hidden', overBoard ? 'high:inline-flex' : 'roomy:inline-flex', MARK_AI)}>
            <BotBadge engine="llm" provider={occupant.bot?.provider ?? null} />
          </span>
        ) : mark !== null ? (
          <span
            className={clsx(MARK_IN, dense ? 'md:text-small md:leading-normal' : overBoard ? MARK_UNDER_HIGH : MARK_UNDER, mark === 'won' ? 'num text-good' : mark === 'reconnecting' || mark === 'backup' ? 'text-warn' : mark === 'allIn' ? 'text-foreground' : 'text-muted-foreground')}
            data-mark={mark}
            data-testid={`T-01.mark${seat}`}
          >
            {mark === 'won' ? (
              chips.delta(wonAmount ?? 0)
            ) : mark === 'thinking' ? (
              <Thinking />
            ) : mark === 'backup' ? (
              <Tooltip content={t('seat.backup.tip')}>
                <span className="truncate" data-testid={`T-01.backup${seat}`}>
                  {t('seat.backup')}
                </span>
              </Tooltip>
            ) : mark === 'leaving' ? (
              <span className="truncate" data-testid={`T-01.leaving${seat}`}>
                {t('bot.removeAfterHand')}
              </span>
            ) : (
              <span className="truncate" data-testid={mark === 'waitingBB' ? `T-01.waitingBb${seat}` : undefined}>
                {/* The plate has room for a word or two; the seat's label says it in full. */}
                {t(mark === 'waitingBB' ? 'seat.waitingBB.short' : STATUS_KEY[mark]!)}
              </span>
            )}
          </span>
        ) : null}
        </span>
        {foot}
      </div>
    </section>
  );
}
