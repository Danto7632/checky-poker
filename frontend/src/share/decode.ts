// A-SHR-DECODE (I-19, SS26, US41): '<ver>.<payload>' (the part of a /replay link after '#') -> a HandRecordV1 that
// can go straight into hands.put (record_fill, M43-07), or a code. Never rejects; no storage, no network.
//
//   form is not '<ver>.<base64url>', not a Checky payload, schema broken, replay mismatch -> E-SHR-CORRUPT
//   ver newer than this build knows                                                       -> E-SHR-NEWER
//   a known ver, but no DecompressionStream('deflate-raw') in this browser                   -> E-SHR-UNSUPPORTED
//
// A link is untrusted input (kickoff L6): its size is capped before and after inflating, every field is checked
// against share.payload.v1 (types, ranges, cross-references, card uniqueness, the botMeta rule M17R-05) with no
// default filled in for a missing value, and the hand must replay through the engine (verifyReplay) to the pots,
// returns and showdown the link claims. Texts must fit the record limits (RECORD_LIMITS: thought 200, chat 120,
// label 24 code points) and break no part of the record text rule (hasInvisibleText: control, format and other
// invisible characters, @checky/engine record/limits.ts — lead R3-L4): no link our encoder makes has one (it strips
// them from every text it packs, and bot text was cleaned with the same rule when it was made), so they can only
// come from a hand-made link and could hide bytes, or reorder or hide what the replay screen shows.
//
// The decoded record is what SH-02 "Save to my history" stores, and an export holding a record the import schema
// refuses can never be imported again (import is all or nothing). So nothing is accepted that a record may not hold
// (storage checkRecord, SEC-R3-01): at most RECORD_LIMITS.actions actions and as many bot chat lines; thoughts,
// reveals, pots and returns are bounded by those, by seats and uniqueness, and by the replay. The limits and the
// text rule are the ones the import check uses (both read @checky/engine record/limits.ts).
//
// Decoders are kept per version forever (SS26 rule 2): a new payload shape gets decodeV2 next to decodeV1, never
// an edit of decodeV1, and v1 goldens (__golden__/v1) stay.
import { APP_VERSION, defaults } from '@/config';
import {
  hasInvisibleText,
  rankCode,
  RECORD_LIMITS,
  replayFrames,
  verifyReplay,
  type ActionLogEntry,
  type BotReveal,
  type Card,
  type HandRecordV1,
  type Lang,
  type ProviderId,
} from '@checky/engine/record';
import { base64urlDecode, base64urlEncode } from '@checky/engine/util';
import { inflateRaw, isDeflateRawSupported } from './compress';

export type ShareDecodeResult = { ok: true; record: HandRecordV1 } | { ok: false; code: 'E-SHR-CORRUPT' | 'E-SHR-NEWER' | 'E-SHR-UNSUPPORTED' };

/**
 * Size caps for an untrusted link. A real link is <= 2,000 characters (DV15); an overLimit one can be longer, and the
 * longest hand a record may hold (ACTIONS_MAX, every thought at 40 characters) stays far below both caps. JSON for
 * such a hand is tens of kilobytes.
 */
const MAX_FRAGMENT_CHARS = 65_536;
const MAX_JSON_BYTES = 1_048_576;
/**
 * Actions, and bot chat lines, a record may hold (RECORD_LIMITS.actions = 500): the view envelope carries no more
 * actions and the import check refuses more of either. The engine itself does not cap raises, so this is the
 * record's limit, not the game's. It also bounds the decode time: the replay check is superlinear in actions, and a
 * hand-made 13,004-action link took 2.7 s before this cap (Thomas R3 m1).
 */
const ACTIONS_MAX = RECORD_LIMITS.actions;
const ID_CHARS = 22;

const FORM = /^(0|[1-9][0-9]{0,8})\.([A-Za-z0-9_-]+)$/;
const CARDS = /^(?:[2-9TJQKA][shdc])*$/;
const TOKEN = /^([0-5])([sBfkcbraFK])([0-9a-z]{0,9})$/;
const STREETS = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'] as const;
const TYPE = { s: 'post_sb', B: 'post_bb', f: 'fold', k: 'check', c: 'call', b: 'bet', r: 'raise', a: 'allin', F: 'fold', K: 'check' } as const;
const NEEDS_TO = new Set(['s', 'B', 'c', 'b', 'r', 'a']);
const MODE = { p: 'practice', f: 'friend', a: 'arena' } as const;
const KIND = { h: 'me', p: 'human', b: 'bot' } as const;
const ENGINE = { r: 'rule', l: 'llm' } as const;
const STYLE = { b: 'balanced', a: 'aggressive', t: 'tight' } as const;
const LANGS: readonly Lang[] = ['en', 'ja', 'ko'];
const PROVIDERS: readonly ProviderId[] = ['openai', 'anthropic', 'gemini', 'local'];

type Kind = keyof typeof KIND;
type Seat = HandRecordV1['seats'][number];

class Corrupt extends Error {}
/** Throws inside decodeV1; the decoder turns it into E-SHR-CORRUPT. */
const fail = (): never => {
  throw new Corrupt();
};
const check = (ok: boolean): void => {
  if (!ok) fail();
};

const isArr = (v: unknown): v is unknown[] => Array.isArray(v);
const int = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): number => (Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fail());
const oneOf = <K extends string>(v: unknown, table: Readonly<Record<K, unknown>>): K => (typeof v === 'string' && Object.hasOwn(table, v) ? (v as K) : fail());
const tuple = (v: unknown, n: number): unknown[] => (isArr(v) && v.length === n ? v : fail());

function cards(v: unknown, counts: readonly number[]): Card[] {
  if (typeof v !== 'string' || !CARDS.test(v) || !counts.includes(v.length / 2)) fail();
  return ((v as string).match(/../g) ?? []) as Card[];
}

function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || hasInvisibleText(v) || [...v].length > max) fail();
  return v as string;
}

/** Action string -> log entries. `to` and the street totals give `added`; a fold or check keeps the seat's total. */
function parseActions(v: unknown, n: number): { entries: ActionLogEntry[]; folds: number[] } {
  if (typeof v !== 'string') fail();
  const streets = (v as string).split('/');
  check(streets.length <= STREETS.length);
  const entries: ActionLogEntry[] = [];
  const folds: number[] = [];
  streets.forEach((part, s) => {
    const bets = new Array<number>(n).fill(0);
    for (const token of part === '' ? [] : part.split('.')) {
      check(entries.length < ACTIONS_MAX);
      const m = TOKEN.exec(token) ?? fail();
      const seat = int(Number(m[1]), 0, n - 1);
      const t = m[2] as keyof typeof TYPE;
      const hasTo = m[3] !== '';
      check(hasTo === NEEDS_TO.has(t));
      const to = hasTo ? int(parseInt(m[3]!, 36), 0) : bets[seat]!;
      const added = to - bets[seat]!;
      check(added >= 0);
      bets[seat] = to;
      const entry: ActionLogEntry = { i: entries.length, street: STREETS[s]!, seat, type: TYPE[t], to, added };
      if (t === 'F' || t === 'K') entry.auto = 'timeout';
      if (t === 'f' || t === 'F') folds.push(seat);
      entries.push(entry);
    }
  });
  return { entries, folds };
}

/** Everything in a v1 payload except the replay: the record with placeholder pot eligibility and end stacks. */
function readV1(json: unknown, id: string, importedAt: string): HandRecordV1 {
  check(isArr(json) && (json.length === 15 || json.length === 16));
  const p = json as unknown[];
  check(p[0] === 1);
  const mode = MODE[oneOf(p[1], MODE)];
  const lang = typeof p[2] === 'string' && (LANGS as readonly string[]).includes(p[2]) ? (p[2] as Lang) : fail();
  const [sbRaw, bbRaw] = tuple(p[3], 2);
  const sb = int(sbRaw, 1);
  const bb = int(bbRaw, sb);

  // Seats: payload index = seat number of the shared record (the original numbers are not in the link).
  check(isArr(p[6]));
  const rawSeats = p[6] as unknown[];
  const n = rawSeats.length;
  check(n >= defaults.DV1.min && n <= defaults.DV1.max);
  const kinds: Kind[] = [];
  let humans = 0;
  const seats: Seat[] = rawSeats.map((raw, seat) => {
    const [k, label, stack] = tuple(raw, 3);
    const kind = oneOf(k, KIND);
    kinds.push(kind);
    const startStack = int(stack, 1);
    if (kind !== 'b') {
      check(label === '');
      const name = kind === 'h' ? 'Hero' : `Player ${String.fromCharCode(65 + humans++)}`;
      return { seat, kind: KIND[kind], name, bot: null, startStack };
    }
    // The bot's engine, provider and style are filled from botMeta below.
    return { seat, kind: 'bot', name: text(label, RECORD_LIMITS.name), bot: null, startStack };
  });
  const button = int(p[4], 0, n - 1);
  const hero = int(p[5], -1, n - 1);
  check(kinds.filter((k) => k === 'h').length === (hero >= 0 ? 1 : 0) && (hero < 0 || kinds[hero] === 'h'));
  const heroCards = cards(p[7], hero >= 0 ? [2] : [0]) as [Card, Card] | [];
  const board = cards(p[8], [0, 3, 4, 5]);

  const { entries: actions, folds } = parseActions(p[9], n);
  const sbSeat = actions.find((a) => a.type === 'post_sb')?.seat ?? fail();
  const bbSeat = actions.find((a) => a.type === 'post_bb')?.seat ?? fail();

  check(isArr(p[10]));
  const revealed = new Map<number, [Card, Card]>();
  for (const raw of p[10] as unknown[]) {
    const [s, c] = tuple(raw, 2);
    const seat = int(s, 0, n - 1);
    check(!revealed.has(seat));
    const hole = cards(c, [2]) as [Card, Card];
    // The sharer's own cards are in heroCards; a showdown reveal of them must say the same.
    if (seat === hero) check(hole.join('') === heroCards.join(''));
    revealed.set(seat, hole);
  }
  const all = [...heroCards, ...board, ...[...revealed].filter(([s]) => s !== hero).flatMap(([, c]) => c)];
  check(new Set(all).size === all.length);

  check(isArr(p[11]) && (p[11] as unknown[]).length > 0);
  const pots = (p[11] as unknown[]).map((raw, k): HandRecordV1['pots'][number] => {
    const [a, w, sh] = tuple(raw, 3);
    const amount = int(a, 1);
    check(isArr(w) && isArr(sh) && w.length > 0 && w.length === (sh as unknown[]).length);
    const winners = (w as unknown[]).map((x) => int(x, 0, n - 1));
    check(new Set(winners).size === winners.length);
    const shares = (sh as unknown[]).map((x) => int(x, 0));
    check(shares.reduce((x, y) => x + y, 0) === amount);
    return { kind: k === 0 ? 'main' : 'side', amount, eligible: [], winners, shares };
  });
  check(isArr(p[12]));
  const returned = (p[12] as unknown[]).map((raw) => {
    const [s, a] = tuple(raw, 2);
    return { seat: int(s, 0, n - 1), amount: int(a, 1) };
  });
  check(new Set(returned.map((r) => r.seat)).size === returned.length);

  // botMeta: exactly one entry per bot seat, nothing for other seats, every value defined (M17R-05). A payload
  // without field 15 reads as [] and so fails as soon as it has a bot seat.
  const meta = new Map<number, NonNullable<Seat['bot']>>();
  check(p[15] === undefined || isArr(p[15]));
  for (const raw of (p[15] as unknown[] | undefined) ?? []) {
    const [s, e, pr, st] = tuple(raw, 4);
    const seat = int(s, 0, n - 1);
    check(kinds[seat] === 'b' && !meta.has(seat));
    const engine = ENGINE[oneOf(e, ENGINE)];
    const provider = pr === '' ? null : typeof pr === 'string' && (PROVIDERS as readonly string[]).includes(pr) ? (pr as ProviderId) : fail();
    check((engine === 'rule') === (provider === null));
    meta.set(seat, { engine, provider, model: null, label: seats[seat]!.name, style: STYLE[oneOf(st, STYLE)] });
  }
  kinds.forEach((k, seat) => {
    if (k === 'b') seats[seat] = { ...seats[seat]!, bot: meta.get(seat) ?? fail() };
  });

  const isBot = (seat: number): boolean => kinds[seat] === 'b';
  check(isArr(p[13]));
  const thoughts = (p[13] as unknown[]).map((raw) => {
    const [s, ai, t, f] = tuple(raw, 4);
    const seat = int(s, 0, n - 1);
    const actionIndex = int(ai, 0, actions.length - 1);
    check(isBot(seat) && actions[actionIndex]!.seat === seat);
    return { seat, actionIndex, thought: text(t, RECORD_LIMITS.thought), flags: int(f, 0, 3) };
  });
  check(new Set(thoughts.map((t) => t.actionIndex)).size === thoughts.length);
  check(isArr(p[14]) && (p[14] as unknown[]).length <= ACTIONS_MAX);
  const botChat = (p[14] as unknown[]).map((raw) => {
    const [s, ai, t] = tuple(raw, 3);
    const seat = int(s, 0, n - 1);
    check(isBot(seat));
    return { seat, actionIndex: ai === null ? null : int(ai, 0, actions.length - 1), text: text(t, RECORD_LIMITS.botChat) };
  });

  // Every bot seat that thought aloud must have shown its cards: a BotReveal cannot exist without them.
  const botReveals: BotReveal[] = [];
  for (let seat = 0; seat < n; seat += 1) {
    if (!isBot(seat)) continue;
    const hole = revealed.get(seat);
    if (hole === undefined) {
      check(!thoughts.some((t) => t.seat === seat));
      continue;
    }
    const bot = seats[seat]!.bot!;
    botReveals.push({
      seat,
      name: seats[seat]!.name,
      engine: bot.engine,
      provider: bot.provider,
      model: null,
      style: bot.style,
      holeCards: hole,
      decisions: thoughts
        .filter((t) => t.seat === seat)
        .map((t) => {
          const a = actions[t.actionIndex]!;
          return { actionIndex: t.actionIndex, street: a.street, action: a.type, amount: a.to, thought: t.thought, metrics: null, fallback: (t.flags & 1) === 1, fallbackCode: null };
        }),
      chat: botChat.filter((c): c is { seat: number; actionIndex: number; text: string } => c.seat === seat && c.actionIndex !== null).map((c) => ({ actionIndex: c.actionIndex, text: c.text })),
    });
  }

  // Showdown = the revealed seats that never folded, in the link's order (the encoder lists the record's showdown
  // first, in the engine's show order), when more than one seat was left.
  const live = [...revealed.keys()].filter((s) => !folds.includes(s));
  const alive = Array.from({ length: n }, (_, s) => s).filter((s) => !folds.includes(s));
  const showdown =
    alive.length < 2
      ? []
      : live.map((seat) => {
          const hole = revealed.get(seat)!;
          return { seat, cards: hole, rank: rankCode([...hole, ...board]) ?? fail() };
        });
  // A person's cards are in a link only when they reached the showdown.
  check([...revealed.keys()].every((s) => isBot(s) || showdown.some((x) => x.seat === s)));

  return {
    v: 1,
    id,
    handId: id,
    no: null,
    playedAt: importedAt,
    mode: 'shared',
    lang,
    appVersion: APP_VERSION,
    table: { seatCount: n, sb, bb, buttonSeat: button, sbSeat, bbSeat },
    seats,
    me: hero >= 0 ? { seat: hero, holeCards: heroCards as [Card, Card] } : { seat: null, holeCards: null },
    actions,
    board,
    showdown,
    pots,
    returned,
    endStacks: [],
    botReveals,
    botChat,
    coaching: null,
    shared: { importedAt, anonymized: true },
  };
}

/**
 * Pot eligibility and end stacks from the engine's replay, then the full consistency check. null = the hand does
 * not replay to what the link says.
 */
function replayed(draft: HandRecordV1): HandRecordV1 | null {
  try {
    const last = replayFrames(draft).at(-1)!;
    if (last.pots.length !== draft.pots.length || last.pots.some((pot, k) => pot.amount !== draft.pots[k]!.amount)) return null;
    const record: HandRecordV1 = {
      ...draft,
      pots: draft.pots.map((pot, k) => ({ ...pot, eligible: [...last.pots[k]!.eligible] })),
      endStacks: last.seats.map((s) => ({ seat: s.seat, stack: s.stack })),
    };
    return verifyReplay(record).ok ? record : null;
  } catch {
    return null;
  }
}

/**
 * An automatic fold (F) does not say why. It is restored as a timeout; if the hand only replays with forced folds
 * (a player who left or was removed while it was not their turn, which the engine logs out of turn), every F is
 * restored as 'leave' instead, the reason that replays both in and out of turn.
 */
function withReplay(draft: HandRecordV1): HandRecordV1 | null {
  const first = replayed(draft);
  if (first !== null || !draft.actions.some((a) => a.type === 'fold' && a.auto === 'timeout')) return first;
  return replayed({ ...draft, actions: draft.actions.map((a) => (a.type === 'fold' && a.auto === 'timeout' ? { ...a, auto: 'leave' as const } : a)) });
}

async function decodeV1(payload: string, fragment: string): Promise<HandRecordV1 | null> {
  const packed = base64urlDecode(payload) as Uint8Array<ArrayBuffer>;
  const bytes = await inflateRaw(packed, MAX_JSON_BYTES);
  if (bytes === null) return null;
  const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fragment)));
  const id = `shared:${base64urlEncode(digest).slice(0, ID_CHARS)}`;
  try {
    return withReplay(readV1(json, id, new Date().toISOString()));
  } catch (e) {
    if (e instanceof Corrupt) return null;
    throw e;
  }
}

/** Every link version this build can read, kept forever. */
const DECODERS: Readonly<Record<number, (payload: string, fragment: string) => Promise<HandRecordV1 | null>>> = { 1: decodeV1 };
const LATEST = 1;

export async function decodeShare(fragment: string): Promise<ShareDecodeResult> {
  const corrupt = { ok: false, code: 'E-SHR-CORRUPT' } as const;
  // location.hash includes the '#'; the id hashes what follows it.
  const text = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const m = text.length <= MAX_FRAGMENT_CHARS ? FORM.exec(text) : null;
  if (m === null) return corrupt;
  const ver = Number(m[1]);
  const decoder = DECODERS[ver];
  if (decoder === undefined) return ver > LATEST ? { ok: false, code: 'E-SHR-NEWER' } : corrupt;
  if (!isDeflateRawSupported()) return { ok: false, code: 'E-SHR-UNSUPPORTED' };
  try {
    const record = await decoder(m[2]!, text);
    return record === null ? corrupt : { ok: true, record };
  } catch {
    // Bad base64url, bytes that are not UTF-8, text that is not JSON: not a Checky payload.
    return corrupt;
  }
}
