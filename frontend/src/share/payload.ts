// share.payload.v1 (data-model-erd section 6): HandRecordV1 -> the positional JSON array, fields 0..15.
//
// The source is the sharer's own record only (D17). Seats are indexed in seat-number order and every seat
// reference below (button, hero, action tokens, reveals, pots, thoughts, chat, botMeta) is that index, not the
// seat number. Never included: other people's names (label ''; the decoder shows Hero / Player A, B...), the
// sharer's own nickname, unshown human cards (a record holds none), human chat (a record holds none), keys, rpk,
// coaching, playedAt, the room code, and no / appVersion / id / bot model (the decoder fills or leaves them null).
//
// Texts (bot labels, thoughts, chat) go through the record text rule (stripInvisibleText, lead R3-L4) before they
// are packed, so every link this makes passes the decoder's check (Thomas R3 N1). Bot text was cleaned with that rule
// when it was made, but a bot label is a picker label or a typed model id, and a guest's record holds the host's
// text as received; neither went through it. Clean text is packed unchanged (the v1 goldens did not move).
import { RECORD_LIMITS, stripInvisibleText, type ActionLogEntry, type HandRecordV1, type Lang, type ProviderId } from '@checky/engine/record';

type SeatKind = 'h' | 'p' | 'b';
type Engine = 'r' | 'l';
type Style = 'b' | 'a' | 't';

export type SharePayloadV1 = [
  v: 1,
  mode: 'p' | 'f' | 'a',
  lang: Lang,
  blinds: [sb: number, bb: number],
  button: number,
  hero: number,
  seats: [kind: SeatKind, label: string, startStack: number][],
  heroCards: string,
  board: string,
  actions: string,
  reveals: [seat: number, cards: string][],
  pots: [amount: number, winners: number[], shares: number[]][],
  returned: [seat: number, amount: number][],
  /** flags: 1 = replaced (fallback) decision, 2 = shortened to fit the link. */
  thoughts: [seat: number, actionIndex: number, text: string, flags: number][],
  botChat: [seat: number, actionIndex: number | null, text: string][],
  botMeta: [seat: number, engine: Engine, provider: ProviderId | '', style: Style][],
];

/** Field positions used by trim.ts and encode.ts. */
export const F = { seats: 6, heroCards: 7, thoughts: 13, botChat: 14 } as const;

const MODE = { practice: 'p', friend: 'f', arena: 'a' } as const;
const KIND = { me: 'h', human: 'p', bot: 'b' } as const;
const ENGINE = { rule: 'r', llm: 'l' } as const;
const STYLE = { balanced: 'b', aggressive: 'a', tight: 't' } as const;
const TOKEN = { post_sb: 's', post_bb: 'B', fold: 'f', check: 'k', call: 'c', bet: 'b', raise: 'r', allin: 'a' } as const;
const NEEDS_TO = new Set(['s', 'B', 'c', 'b', 'r', 'a']);
const STREETS = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'] as const;

/**
 * One action: <seat index><type>[<to in base36>]. A timed-out or forced fold/check (auto set) is F / K. `to` is
 * the street total after the action, so the decoder recomputes `added` from the previous total.
 */
function token(a: ActionLogEntry, idx: (seat: number) => number): string {
  let t: string = TOKEN[a.type];
  if (a.auto !== undefined) {
    if (t !== 'f' && t !== 'k') throw new RangeError('share: an automatic action other than fold or check');
    t = t.toUpperCase();
  }
  return `${idx(a.seat)}${t}${NEEDS_TO.has(t) ? a.to.toString(36) : ''}`;
}

/** Streets joined by '/', actions by '.'; trailing streets without an action (an all-in runout) are left off. */
function actionString(actions: readonly ActionLogEntry[], idx: (seat: number) => number): string {
  const parts: string[][] = STREETS.map(() => []);
  for (const a of actions) {
    const s = STREETS.indexOf(a.street as (typeof STREETS)[number]);
    if (s < 0) throw new RangeError('share: an action outside a betting street');
    parts[s]!.push(token(a, idx));
  }
  let last = parts.length;
  while (last > 1 && parts[last - 1]!.length === 0) last -= 1;
  return parts
    .slice(0, last)
    .map((p) => p.join('.'))
    .join('/');
}

/** Throws RangeError on a record that contradicts itself (a seat reference that is not a dealt seat). */
export function toPayload(record: HandRecordV1): SharePayloadV1 {
  if (record.mode === 'shared') throw new RangeError('share: a shared record is not re-encoded');
  const seats = [...record.seats].sort((a, b) => a.seat - b.seat);
  const index = new Map(seats.map((s, i) => [s.seat, i]));
  const idx = (seat: number): number => {
    const i = index.get(seat);
    if (i === undefined) throw new RangeError('share: a seat that was not dealt in');
    return i;
  };

  const reveals: [number, string][] = [];
  const shown = new Set<number>();
  for (const x of [...record.showdown.map((s) => ({ seat: s.seat, cards: s.cards })), ...record.botReveals.map((b) => ({ seat: b.seat, cards: b.holeCards }))]) {
    if (shown.has(x.seat)) continue; // a bot that went to showdown is listed once
    shown.add(x.seat);
    reveals.push([idx(x.seat), x.cards.join('')]);
  }

  const botMeta: SharePayloadV1[15] = [];
  for (const s of seats) {
    if (s.kind !== 'bot') continue;
    if (s.bot === null) throw new RangeError('share: a bot seat without its bot info');
    botMeta.push([idx(s.seat), ENGINE[s.bot.engine], s.bot.provider ?? '', STYLE[s.bot.style]]);
  }

  return [
    1,
    MODE[record.mode],
    record.lang,
    [record.table.sb, record.table.bb],
    idx(record.table.buttonSeat),
    record.me.seat === null ? -1 : idx(record.me.seat),
    // A bot label in the link is its display name, cut to the BotSpec.label limit after the clean-up.
    seats.map((s) => [KIND[s.kind], s.kind === 'bot' ? [...stripInvisibleText(s.name)].slice(0, RECORD_LIMITS.name).join('') : '', s.startStack]),
    record.me.holeCards?.join('') ?? '',
    record.board.join(''),
    actionString(record.actions, idx),
    reveals,
    record.pots.map((p) => [p.amount, p.winners.map(idx), [...p.shares]]),
    record.returned.map((r) => [idx(r.seat), r.amount]),
    record.botReveals.flatMap((b) => b.decisions.map((d): [number, number, string, number] => [idx(b.seat), d.actionIndex, stripInvisibleText(d.thought), d.fallback ? 1 : 0])),
    record.botChat.map((c) => [idx(c.seat), c.actionIndex, stripInvisibleText(c.text)]),
    botMeta,
  ];
}
