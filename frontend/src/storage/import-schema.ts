// Strict checks for data that comes from outside this browser: export.file.v1 files (importAll) and the coaching
// block the app hands to attachCoaching. No schema library — a few guards over plain JSON values.
//
// Why strict (story 4-1 developer_context, D12): a record built on this device only ever holds what this device saw.
// A hand-made file must not be able to slip in anything else, so every object must have exactly its contract keys
// (an unknown key is a violation, never ignored) and the places that may carry cards are pinned structurally:
//   me.holeCards        only for the one seat of kind 'me'
//   botReveals[].seat   only seats of kind 'bot' (another human's unshown cards have no field to live in)
//   botChat[].seat      only seats of kind 'bot' (human chat is never stored, SS23 rule 4)
// and verifyReplay (the share decoder's check, C8) must reproduce board, pots, showdown and end stacks from the
// actions — so no future board card, pot or stack that the hand did not produce can be imported either.
//
// Failures throw SchemaError(path); porter.ts turns it into CheckyError('E-STO-IMPORT-CORRUPT'). The path names
// fields and indexes only — never a value (names, cards and text stay out of errors and logs).
//
// The same checks guard every write, not only an import (lead R3-L1): hands.put refuses what checkRecord refuses and
// exportAll leaves such a stored record out, so what this browser holds always imports again. Text is cleaned, not
// refused (R3-L2): cleanRecordText removes invisible characters from names, thoughts, metrics positions, chat and
// coaching (the engine's one rule, record/limits.ts) and cuts coaching text to its cap before checkRecord runs; the
// profile nickname gets the same rule before the Nickname rule (R3-L19), and a nickname that rule empties leaves the
// profile out rather than refusing the file (R4-L3). Settings are read leniently (R3-L3): a key this build does not
// know, or an llmCap out of range, is left out and counted, never a refusal.
import { normalizeNickname } from '@checky/engine/util';
import { stripInvisibleText, upgradeRecord, verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import type { BotSpec, Card, Lang, ProviderId, RecordMode, RoomSettings } from '@checky/engine/record';
import { ERROR_CODES, defaults } from '@/config';
import type { AppSettings, HandCoaching, ShortcutAction } from './types';

export class SchemaError extends Error {
  constructor(readonly path: string) {
    super(`schema violation at ${path}`);
    this.name = 'SchemaError';
  }
}

function need(ok: boolean, path: string): asserts ok {
  if (!ok) throw new SchemaError(path);
}

// storage may import only engine record/util, so the enums are restated here; Record<Union, true> makes a value
// added to the union a compile error until it is added here too (same pattern as consent.ts LANG_SET).
const LANGS: Record<Lang, true> = { en: true, ja: true, ko: true };
const MODES: Record<RecordMode, true> = { practice: true, friend: true, arena: true, shared: true };
const SPECTATOR_CARDS: Record<NonNullable<RoomSettings['spectatorCards']>, true> = { live: true, after: true, hidden: true };
const TOURNAMENT_MINUTES: Record<NonNullable<RoomSettings['tournamentMinutes']>, true> = { 3: true, 5: true, 10: true, 15: true };
const PROVIDERS: Record<ProviderId, true> = { openai: true, anthropic: true, gemini: true, local: true };
const ENGINES: Record<BotSpec['engine'], true> = { rule: true, llm: true };
const STYLES: Record<BotSpec['style'], true> = { balanced: true, aggressive: true, tight: true };
type ActionType = HandRecordV1['actions'][number]['type'];
const ACTION_TYPES: Record<ActionType, true> = { post_sb: true, post_bb: true, fold: true, check: true, call: true, bet: true, raise: true, allin: true };
const AUTO: Record<NonNullable<HandRecordV1['actions'][number]['auto']>, true> = { timeout: true, leave: true, kick: true };
type RankCode = HandRecordV1['showdown'][number]['rank'];
const RANKS: Record<RankCode, true> = {
  high_card: true, pair: true, two_pair: true, trips: true, straight: true, flush: true, full_house: true, quads: true, straight_flush: true,
};
/** Streets on which an action can be logged (the replay knows these four). */
const BETTING_STREETS = new Set(['PREFLOP', 'FLOP', 'TURN', 'RIVER']);
const TURN_SECONDS: readonly unknown[] = [15, 30, 60, null];
const ERROR_CODE_SET = new Set<string>(ERROR_CODES);
const CARD = /^[2-9TJQKA][shdc]$/;

// One limit per field. Record fields use the engine's RECORD_LIMITS — the numbers the protocol validator and the
// reducer apply to what a record is built from — so anything this app can record is accepted here (review M-1: a
// single 64 cap shared by ids and model names refused whole backups holding a 65..100-character bot model id).
// Never narrower than the producer: the import is all or nothing, so one refused record loses the whole file.
// Written as plain numbers because the share decoder's drift guard reads this file as text (share may not import
// storage); a drift guard in porter.roundtrip.test.ts fails when any of them differs from RECORD_LIMITS.
const NAME_MAX = 24; // RECORD_LIMITS.name: seats[].name, BotSpec.label, BotReveal.name
const MODEL_MAX = 100; // RECORD_LIMITS.model: BotSpec.model, BotReveal.model, coaching model, settings model ids
const THOUGHT_MAX = 200; // RECORD_LIMITS.thought
const BOT_CHAT_MAX = 120; // RECORD_LIMITS.botChat
const ID_MAX = 64; // RECORD_LIMITS.handId: id, handId ('shared:' + 22 for a shared record)
const ACTIONS_MAX = 500; // RECORD_LIMITS.actions; also bounds decisions, chat lines and coaching items of one hand
const COACHING_TEXT_MAX = 1000; // RECORD_LIMITS.coachingText: an imported coaching text is cut to it, never refused
// Fields no record limit covers: caps that only stop absurd values, kept wide so no stored value is newly refused.
const POSITION_MAX = 64; // MetricsLite.position (the protocol allows 16)
const APP_VERSION_MAX = 64; // config APP_VERSION: a git sha (40 hex, 64 in a SHA-256 repository) or 'dev'
const ISO_MAX = 64; // toISOString() is 24 characters (27 with a six-digit year)

const has = <T extends string>(set: Record<T, true>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(set, v);
/** A RecordMode value (hands.list checks its `mode` filter with it too). */
export const isRecordMode = (v: unknown): v is RecordMode => has(MODES, v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const cp = (s: string): number => [...s].length;
// A code point is one or two UTF-16 units, so a string longer than 2 * maxCp units is over the cap: answered without
// spreading it into an array (a 60-million-character field took 1.1 s and about 1 GB to refuse, review 4-1 r2 o-7).
const isStr = (v: unknown, maxCp: number): v is string => typeof v === 'string' && v.length <= 2 * maxCp && cp(v) <= maxCp;
/**
 * Exactly what Date#toISOString() prints for some instant — every ISO time this app writes ('2026-12-19T09:30:00.000Z',
 * or '+012345-…' far from now). Date.parse alone also took '1' and 'December 17, 2026' (review 4-1 o-4), which sort
 * out of place in the playedAt index.
 */
const isIso = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > ISO_MAX) return false;
  const t = Date.parse(v);
  return !Number.isNaN(t) && new Date(t).toISOString() === v;
};
/** The first `max` code points of `s` (never half a surrogate pair), walking at most `max` of them. */
function cutCodePoints(s: string, max: number): string {
  if (s.length <= max) return s;
  let at = 0;
  for (let n = 0; n < max && at < s.length; n += 1) at += s.codePointAt(at)! > 0xffff ? 2 : 1;
  return s.slice(0, at);
}
const isCard = (v: unknown): v is Card => typeof v === 'string' && CARD.test(v);
const isTwoCards = (v: unknown): v is [Card, Card] => Array.isArray(v) && v.length === 2 && v.every(isCard);

/** Exactly these keys: all of `required` present, nothing outside `required` ∪ `optional`. */
function exact(o: unknown, path: string, required: readonly string[], optional: readonly string[] = []): asserts o is Record<string, unknown> {
  need(isObj(o), path);
  for (const k of required) need(Object.hasOwn(o, k), `${path}.${k}`);
  for (const k of Object.keys(o)) need(required.includes(k) || optional.includes(k), `${path}.${k}`);
}

function arrayOf(v: unknown, path: string, max: number, each: (x: unknown, p: string, i: number) => void): asserts v is unknown[] {
  need(Array.isArray(v) && v.length <= max, path);
  v.forEach((x, i) => each(x, `${path}[${i}]`, i));
}

// ---- record.hand.v1 ----------------------------------------------------------------------------------------------

const RECORD_KEYS = [
  'v', 'id', 'handId', 'no', 'playedAt', 'mode', 'lang', 'appVersion', 'table', 'seats', 'me', 'actions', 'board',
  'showdown', 'pots', 'returned', 'endStacks', 'botReveals', 'botChat', 'coaching', 'shared',
] as const;
const METRICS_KEYS = ['equity', 'opponents', 'method', 'samples', 'halfWidth95', 'exact', 'potOdds', 'required', 'spr', 'position', 'inPosition'] as const;

function checkBotInfo(b: unknown, path: string): void {
  exact(b, path, ['engine', 'provider', 'model', 'label', 'style']);
  need(has(ENGINES, b.engine), `${path}.engine`);
  need(b.provider === null || has(PROVIDERS, b.provider), `${path}.provider`);
  need(b.model === null || isStr(b.model, MODEL_MAX), `${path}.model`);
  need(isStr(b.label, NAME_MAX), `${path}.label`);
  need(has(STYLES, b.style), `${path}.style`);
}

function checkMetrics(m: unknown, path: string): void {
  if (m === null) return;
  exact(m, path, METRICS_KEYS);
  need(isNum(m.equity) && m.equity >= 0 && m.equity <= 1, `${path}.equity`);
  need(isInt(m.opponents, 1, 5), `${path}.opponents`); // 1.0.4-p1 F-JN-01
  need(m.method === 'exact' || m.method === 'mc', `${path}.method`);
  need(m.samples === null || isInt(m.samples, 1), `${path}.samples`);
  need(m.halfWidth95 === null || (isNum(m.halfWidth95) && m.halfWidth95 >= 0), `${path}.halfWidth95`);
  need(typeof m.exact === 'boolean' && m.exact === (m.method === 'exact'), `${path}.exact`);
  need(m.potOdds === null || (Array.isArray(m.potOdds) && m.potOdds.length === 2 && m.potOdds.every((x) => isInt(x))), `${path}.potOdds`);
  need(m.required === null || isNum(m.required), `${path}.required`);
  need(m.spr === null || isNum(m.spr), `${path}.spr`);
  need(isStr(m.position, POSITION_MAX), `${path}.position`);
  need(m.inPosition === null || typeof m.inPosition === 'boolean', `${path}.inPosition`);
}

/** Throws SchemaError unless `c` is exactly a HandCoaching (also used by hands.attachCoaching). */
export function checkCoaching(c: unknown, path = 'coaching'): asserts c is HandCoaching {
  exact(c, path, ['lang', 'provider', 'model', 'createdAt', 'items']);
  need(has(LANGS, c.lang), `${path}.lang`);
  need(has(PROVIDERS, c.provider), `${path}.provider`);
  need(isStr(c.model, MODEL_MAX), `${path}.model`);
  need(isIso(c.createdAt), `${path}.createdAt`);
  arrayOf(c.items, `${path}.items`, ACTIONS_MAX, (it, p) => {
    exact(it, p, ['actionIndex', 'text', 'filtered']);
    need(isInt(it.actionIndex), `${p}.actionIndex`);
    need(typeof it.text === 'string', `${p}.text`);
    need(isInt(it.filtered), `${p}.filtered`);
  });
}

// ---- text clean-up (R3-L2) ----------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const strip = (v: unknown): unknown => (typeof v === 'string' ? stripInvisibleText(v) : v);
/** `o` with `key` replaced by edit(o[key]) when present; a copy, so the key order (and the JSON) stays the same. */
const editKey = (o: Obj, key: string, edit: (v: unknown) => unknown): Obj => (Object.hasOwn(o, key) ? { ...o, [key]: edit(o[key]) } : o);
/** Each object element of an array through `edit`; anything else is left for checkRecord to refuse. */
const eachObj = (edit: (o: Obj) => Obj) => (v: unknown): unknown => (Array.isArray(v) ? (v as unknown[]).map((x) => (isObj(x) ? edit(x) : x)) : v);

/**
 * A copy of a record (or of anything — wrong shapes are passed through for checkRecord to refuse) whose texts carry
 * no invisible character: seat names, bot labels and reveal names, thoughts, reveal and table bot chat, coaching text
 * (then cut to COACHING_TEXT_MAX), and the position name a bot decision's metrics chip shows (SEC-R3C-01). Text this
 * app made is already clean (bot text is sanitized when generated, positions come from positionLabels), so a clean
 * record comes out equal — key order included — and its export round-trips byte for byte. Model ids, ids and
 * versions are not text a person reads and are left alone. The profile nickname is cleaned in checkProfile (R3-L19).
 */
// Person seat names are cleaned too. Every way a person's name enters a record runs the same rule first — the P-01
// form and profile import (lead R3-L19 (b)) and the host engine's G.HELLO seating (R4-L5) — so only a record from an
// older or modified host can still carry such a character, and it comes in without it (not byte for byte).
export function cleanRecordText(r: unknown): unknown {
  if (!isObj(r)) return r;
  // A decision's thought, and its metrics chip's position (any string up to POSITION_MAX in a file — SEC-R3C-01).
  const decision = (d: Obj): Obj => editKey(editKey(d, 'thought', strip), 'metrics', (m) => (isObj(m) ? editKey(m, 'position', strip) : m));
  let out = editKey(r, 'seats', eachObj((s) => editKey(editKey(s, 'name', strip), 'bot', (b) => (isObj(b) ? editKey(b, 'label', strip) : b))));
  out = editKey(
    out,
    'botReveals',
    eachObj((b) =>
      editKey(
        editKey(editKey(b, 'name', strip), 'decisions', eachObj(decision)),
        'chat',
        eachObj((c) => editKey(c, 'text', strip)),
      ),
    ),
  );
  out = editKey(out, 'botChat', eachObj((c) => editKey(c, 'text', strip)));
  const cut = (v: unknown): unknown => (typeof v === 'string' ? cutCodePoints(stripInvisibleText(v), COACHING_TEXT_MAX) : v);
  return editKey(out, 'coaching', (c) => (isObj(c) ? editKey(c, 'items', eachObj((it) => editKey(it, 'text', cut))) : c));
}

/**
 * Throws SchemaError unless `r` is exactly a record.hand.v1 (1.0.4 fields) whose card-carrying fields sit where the
 * builder puts them and whose actions replay to its recorded result. `r` must already have passed upgradeRecord.
 */
export function checkRecord(r: unknown, path = 'record'): asserts r is HandRecordV1 {
  exact(r, path, RECORD_KEYS);
  need(r.v === 1, `${path}.v`);
  need(isStr(r.id, ID_MAX) && r.id !== '' && r.handId === r.id, `${path}.id`);
  const shared = r.mode === 'shared';
  need(has(MODES, r.mode), `${path}.mode`);
  need(r.id.startsWith('shared:') === shared, `${path}.id`);
  need(shared ? r.no === null : isInt(r.no, 1), `${path}.no`);
  need(isIso(r.playedAt), `${path}.playedAt`);
  need(has(LANGS, r.lang), `${path}.lang`);
  need(isStr(r.appVersion, APP_VERSION_MAX), `${path}.appVersion`);

  const t = r.table;
  exact(t, `${path}.table`, ['seatCount', 'sb', 'bb', 'buttonSeat', 'sbSeat', 'bbSeat']);
  need(isInt(t.seatCount, 2, 6), `${path}.table.seatCount`);
  const seatNo = (v: unknown): v is number => isInt(v, 0, (t.seatCount as number) - 1);
  need(isInt(t.sb, 1) && isInt(t.bb, t.sb), `${path}.table.bb`);
  for (const k of ['buttonSeat', 'sbSeat', 'bbSeat'] as const) need(seatNo(t[k]), `${path}.table.${k}`);

  const kinds = new Map<number, string>();
  arrayOf(r.seats, `${path}.seats`, 6, (s, p) => {
    exact(s, p, ['seat', 'kind', 'name', 'bot', 'startStack']);
    need(seatNo(s.seat) && !kinds.has(s.seat), `${p}.seat`);
    need(s.kind === 'me' || s.kind === 'human' || s.kind === 'bot', `${p}.kind`);
    need(isStr(s.name, NAME_MAX), `${p}.name`);
    // A bot seat carries its BotInfo; a person's seat never does (builder: kind 'bot' <=> bot info or a reveal).
    need((s.kind === 'bot') === (s.bot !== null), `${p}.bot`);
    if (s.bot !== null) checkBotInfo(s.bot, `${p}.bot`);
    need(isInt(s.startStack, 1), `${p}.startStack`);
    kinds.set(s.seat as number, s.kind);
  });
  need(kinds.size >= 2, `${path}.seats`);
  const inHand = (v: unknown): v is number => typeof v === 'number' && kinds.has(v);
  const botSeat = (v: unknown): boolean => inHand(v) && kinds.get(v) === 'bot';

  const me = r.me;
  exact(me, `${path}.me`, ['seat', 'holeCards']);
  const mine = [...kinds].filter(([, k]) => k === 'me').map(([seat]) => seat);
  if (me.seat === null) need(me.holeCards === null && mine.length === 0, `${path}.me`);
  else need(isTwoCards(me.holeCards) && mine.length === 1 && mine[0] === me.seat, `${path}.me`);

  arrayOf(r.actions, `${path}.actions`, ACTIONS_MAX, (a, p, i) => {
    exact(a, p, ['i', 'street', 'seat', 'type', 'to', 'added'], ['auto', 'fallback']);
    need(a.i === i, `${p}.i`);
    need(typeof a.street === 'string' && BETTING_STREETS.has(a.street), `${p}.street`);
    need(inHand(a.seat), `${p}.seat`);
    need(has(ACTION_TYPES, a.type), `${p}.type`);
    need(isInt(a.to) && isInt(a.added), `${p}.to`);
    need(!Object.hasOwn(a, 'auto') || has(AUTO, a.auto), `${p}.auto`);
    need(!Object.hasOwn(a, 'fallback') || typeof a.fallback === 'boolean', `${p}.fallback`);
  });
  need(r.actions.length >= 2, `${path}.actions`); // both blinds are always logged

  arrayOf(r.board, `${path}.board`, 5, (c, p) => need(isCard(c), p));
  need([0, 3, 4, 5].includes(r.board.length), `${path}.board`);

  arrayOf(r.showdown, `${path}.showdown`, 6, (s, p) => {
    exact(s, p, ['seat', 'cards', 'rank']);
    need(inHand(s.seat), `${p}.seat`);
    need(isTwoCards(s.cards), `${p}.cards`);
    need(has(RANKS, s.rank), `${p}.rank`);
  });

  arrayOf(r.pots, `${path}.pots`, 6, (pot, p) => {
    exact(pot, p, ['kind', 'amount', 'eligible', 'winners', 'shares']);
    need(pot.kind === 'main' || pot.kind === 'side', `${p}.kind`);
    need(isInt(pot.amount), `${p}.amount`);
    for (const k of ['eligible', 'winners'] as const) arrayOf(pot[k], `${p}.${k}`, 6, (x, q) => need(inHand(x), q));
    arrayOf(pot.shares, `${p}.shares`, 6, (x, q) => need(isInt(x), q));
    need((pot.shares as unknown[]).length === (pot.winners as unknown[]).length, `${p}.shares`);
  });
  need(r.pots.length >= 1, `${path}.pots`);
  for (const k of ['returned', 'endStacks'] as const) {
    const amount = k === 'returned' ? 'amount' : 'stack';
    arrayOf(r[k], `${path}.${k}`, 6, (x, p) => {
      exact(x, p, ['seat', amount]);
      need(inHand(x.seat) && isInt(x[amount]), p);
    });
  }

  arrayOf(r.botReveals, `${path}.botReveals`, 6, (b, p) => {
    exact(b, p, ['seat', 'name', 'engine', 'provider', 'model', 'style', 'holeCards', 'decisions', 'chat']);
    need(botSeat(b.seat), `${p}.seat`); // D12: the only route for unshown hole cards is a bot's own reveal
    need(isStr(b.name, NAME_MAX), `${p}.name`);
    need(has(ENGINES, b.engine), `${p}.engine`);
    need(b.provider === null || has(PROVIDERS, b.provider), `${p}.provider`);
    need(b.model === null || isStr(b.model, MODEL_MAX), `${p}.model`);
    need(has(STYLES, b.style), `${p}.style`);
    need(isTwoCards(b.holeCards), `${p}.holeCards`);
    arrayOf(b.decisions, `${p}.decisions`, ACTIONS_MAX, (d, q) => {
      exact(d, q, ['actionIndex', 'street', 'action', 'amount', 'thought', 'metrics', 'fallback', 'fallbackCode']);
      need(isInt(d.actionIndex), `${q}.actionIndex`);
      need(typeof d.street === 'string' && BETTING_STREETS.has(d.street), `${q}.street`);
      need(has(ACTION_TYPES, d.action), `${q}.action`);
      need(isInt(d.amount), `${q}.amount`);
      need(isStr(d.thought, THOUGHT_MAX), `${q}.thought`);
      checkMetrics(d.metrics, `${q}.metrics`);
      need(typeof d.fallback === 'boolean', `${q}.fallback`);
      need(d.fallbackCode === null || (typeof d.fallbackCode === 'string' && ERROR_CODE_SET.has(d.fallbackCode)), `${q}.fallbackCode`);
    });
    arrayOf(b.chat, `${p}.chat`, ACTIONS_MAX, (c, q) => {
      exact(c, q, ['actionIndex', 'text']);
      need(isInt(c.actionIndex) && isStr(c.text, BOT_CHAT_MAX), q);
    });
  });
  need(new Set(r.botReveals.map((b) => (b as { seat: number }).seat)).size === r.botReveals.length, `${path}.botReveals`);

  arrayOf(r.botChat, `${path}.botChat`, ACTIONS_MAX, (c, p) => {
    exact(c, p, ['seat', 'actionIndex', 'text']);
    need(botSeat(c.seat), `${p}.seat`); // bot lines only — human chat is never stored
    need(c.actionIndex === null || isInt(c.actionIndex), `${p}.actionIndex`);
    need(isStr(c.text, BOT_CHAT_MAX), `${p}.text`);
  });

  if (r.coaching !== null) checkCoaching(r.coaching, `${path}.coaching`);
  if (shared) {
    exact(r.shared, `${path}.shared`, ['importedAt', 'anonymized']);
    need(isIso(r.shared.importedAt) && r.shared.anonymized === true, `${path}.shared`);
  } else need(r.shared === null, `${path}.shared`);

  // Shape is right; now the content must be a real hand: the logged actions, replayed by the engine rules with only
  // the cards in the record, give exactly its board, pots, returns, showdown and end stacks (duplicates, a board card
  // the hand never dealt, an impossible pot all fail here).
  need(verifyReplay(r as unknown as HandRecordV1).ok, `${path}.replay`);
}

/**
 * The record an import makes of `raw` (upgraded, text cleaned), or a throw for one it refuses: SchemaError, or
 * CheckyError E-STO-IMPORT-NEWER / -CORRUPT from upgradeRecord. The one test of "storable" — importAll, exportAll
 * and hands.put all use it, so what is stored is exported and what is exported imports.
 */
export function importableRecord(raw: unknown, path = 'record'): HandRecordV1 {
  const rec = cleanRecordText(upgradeRecord(raw));
  checkRecord(rec, path);
  return rec;
}

// ---- export.file.v1 -----------------------------------------------------------------------------------------------

export const EXPORT_FORMAT = 'checky-poker-export';
export const EXPORT_FORMAT_VERSION = 1;

export interface ExportFileShape {
  format: typeof EXPORT_FORMAT;
  formatVersion: typeof EXPORT_FORMAT_VERSION;
  appVersion: string;
  exportedAt: string;
  profile: unknown;
  settings: unknown;
  hands: unknown[];
  favorites?: unknown;
}

/** The top level of a formatVersion 1 file (format and version already checked by the caller). */
export function checkFileShape(f: unknown): asserts f is ExportFileShape {
  exact(f, 'file', ['format', 'formatVersion', 'appVersion', 'exportedAt', 'profile', 'settings', 'hands'], ['favorites']);
  need(isStr(f.appVersion, APP_VERSION_MAX), 'file.appVersion');
  need(isIso(f.exportedAt), 'file.exportedAt');
  need(Array.isArray(f.hands), 'file.hands');
}

/** `favorites` (PH-16): absent = none (lenient reader); otherwise an array of strings. */
export function checkFavorites(v: unknown): string[] {
  if (v === undefined) return [];
  arrayOf(v, 'file.favorites', Number.MAX_SAFE_INTEGER, (x, p) => need(typeof x === 'string', p));
  return v as string[];
}

/**
 * The file's profile ({nickname, avatarSeed, lang}), or null — when the exporting browser had none, and when the
 * invisible-text rule alone empties the nickname (lead R4-L3: that profile is left out, the import goes on).
 */
export function checkProfile(p: unknown, path = 'profile'): { nickname: string; avatarSeed: number; lang: Lang } | null {
  if (p === null) return null;
  exact(p, path, ['nickname', 'avatarSeed', 'lang']);
  // Checked before the nickname: a profile that is left out must still be well formed.
  need(Number.isSafeInteger(p.avatarSeed), `${path}.avatarSeed`);
  need(has(LANGS, p.lang), `${path}.lang`);
  need(typeof p.nickname === 'string', `${path}.nickname`);
  // R3-L19 (b): the record text rule first, then the one Nickname rule, as where a person types the name (P-01) — so a
  // file cannot bring back a name the form would not keep. Stripping is linear and bounded by the 128 MiB file cap
  // (40 million characters: about 35 ms clean, up to about 1 s when most of them are invisible — review 5-1 o-1).
  const visible = stripInvisibleText(p.nickname);
  // R4-L3: a name the clean-up alone empties (invisible characters, perhaps with spaces — an R3 build could save one)
  // drops this profile, not the backup, as R3-L1 keeps every export importable: the importing browser keeps its own
  // profile (profileApplied false) and the hands and settings still come in, as for `profile: null`. A name that is
  // empty or blank as written was never storable and still refuses the file, like any other Nickname-rule miss.
  //   '\u200B' / ' \u202E ' -> null (profile dropped)    '' / '   ' -> SchemaError (E-STO-IMPORT-CORRUPT)
  if (visible.trim() === '' && p.nickname.trim() !== '') return null;
  const nickname = normalizeNickname(visible, defaults.DV16);
  need(nickname !== null, `${path}.nickname`);
  return { nickname, avatarSeed: p.avatarSeed as number, lang: p.lang };
}

function checkRoomSettings(v: unknown, path: string): void {
  // spectatorCards / tournamentMinutes (protocol 1.1) are optional: records of older builds have neither.
  exact(v, path, ['seatCount', 'sb', 'bb', 'startStack', 'turnSeconds', 'liveEquity', 'botChatter'], ['spectatorCards', 'tournamentMinutes']);
  need(isInt(v.seatCount, 2, 6) && isInt(v.sb, 1) && isInt(v.bb, 1) && isInt(v.startStack, 1), path);
  need(TURN_SECONDS.includes(v.turnSeconds), `${path}.turnSeconds`);
  need(typeof v.liveEquity === 'boolean' && typeof v.botChatter === 'boolean', path);
  need(v.spectatorCards === undefined || has(SPECTATOR_CARDS, v.spectatorCards), `${path}.spectatorCards`);
  need(v.tournamentMinutes === undefined || (isInt(v.tournamentMinutes, 1) && has(TOURNAMENT_MINUTES, String(v.tournamentMinutes))), `${path}.tournamentMinutes`);
}

function checkBotSpec(v: unknown, path: string): void {
  exact(v, path, ['engine', 'style', 'provider', 'model', 'label']);
  need(has(ENGINES, v.engine) && has(STYLES, v.style), path);
  need(v.provider === null || has(PROVIDERS, v.provider), `${path}.provider`);
  need(v.model === null || isStr(v.model, MODEL_MAX), `${path}.model`);
  need(isStr(v.label, NAME_MAX), `${path}.label`);
}

/** One AppSettings field: throws SchemaError unless `v` is a valid value of `key`. */
const SHORTCUT_ACTIONS: Record<ShortcutAction, true> = { fold: true, call: true, raise: true, unit: true, pause: true, mute: true, thoughts: true };

/** A key a shortcut may use: a letter, digit or symbol of the ASCII keyboard. Letters are stored in lower case. */
export const isShortcutKey = (v: unknown): v is string => typeof v === 'string' && /^[!-@[-~]$/.test(v);

// ponytail: every action must be there, so a build that adds one reads an older row as invalid and falls back to the
// default keys; when that happens, fill the missing action with its default (or a free key) here instead.
function checkShortcutKeys(v: unknown, path: string): void {
  need(isObj(v), path);
  const actions = Object.keys(v);
  need(actions.length === Object.keys(SHORTCUT_ACTIONS).length && actions.every((a) => has(SHORTCUT_ACTIONS, a)), path);
  for (const a of actions) need(isShortcutKey(v[a]), `${path}.${a}`);
  need(new Set(Object.values(v)).size === actions.length, path); // one key, one action
}

export function checkSettingValue(key: keyof AppSettings, v: unknown, path = `settings.${key}`): void {
  switch (key) {
    case 'sound':
    case 'muted':
    case 'shortcutsOn':
    case 'thoughtsOpen':
    case 'liveEquityPractice':
      need(typeof v === 'boolean', path);
      return;
    case 'musicVolume':
    case 'effectsVolume':
      need(isInt(v, 0, 100), path);
      return;
    case 'chipUnit':
      need(v === 'chips' || v === 'bb', path);
      return;
    case 'shortcutKeys':
      checkShortcutKeys(v, path);
      return;
    case 'llmCap':
      need(isLlmCap(v), path);
      return;
    case 'providerModels':
      need(isObj(v), path);
      for (const [k, m] of Object.entries(v)) need(has(PROVIDERS, k) && isStr(m, MODEL_MAX), `${path}.${k}`);
      return;
    case 'lastRoomSettings':
      if (v !== null) checkRoomSettings(v, path);
      return;
    case 'lastPracticeBots':
      if (v !== null) arrayOf(v, path, 6, checkBotSpec);
      return;
  }
}

export const SETTING_KEYS: readonly (keyof AppSettings)[] = [
  'sound',
  'musicVolume',
  'effectsVolume',
  'muted',
  'chipUnit',
  'shortcutsOn',
  'shortcutKeys',
  'thoughtsOpen',
  'liveEquityPractice',
  'lastRoomSettings',
  'lastPracticeBots',
  'providerModels',
  'llmCap',
];

// ponytail: llmCap is read as 1..DV10 (300, the default) because nothing stores a raised cap today (the host raises
// it per room, A-AI-BOT cap_rule) and a file from someone else must not lift a cost cap; widen the upper bound to the
// highest value the app can store once a raised cap is persisted.
const isLlmCap = (v: unknown): boolean => isInt(v, 1, defaults.DV10);

/**
 * The file's settings, leniently (R3-L3): a key this build does not know is left out unread (a newer build may add
 * keys under formatVersion 1), an llmCap out of range is left out too (the default stays), and both are counted in
 * `skipped`. Every other known key must hold a valid value (SchemaError otherwise); a missing key is left out (the
 * caller keeps defaults). Bot labels are names and are cleaned like record text. The values object is built fresh,
 * so an own "__proto__" key of the parsed file is never copied.
 */
export function checkSettings(s: unknown, path = 'settings'): { values: Partial<AppSettings>; skipped: number } {
  need(isObj(s), path);
  const values: Obj = {};
  let skipped = 0;
  for (const k of Object.keys(s)) {
    if (!(SETTING_KEYS as readonly string[]).includes(k) || (k === 'llmCap' && !isLlmCap(s[k]))) {
      skipped += 1;
      continue;
    }
    const v = k === 'lastPracticeBots' ? eachObj((bot) => editKey(bot, 'label', strip))(s[k]) : s[k]; // cleaned, then checked
    checkSettingValue(k as keyof AppSettings, v, `${path}.${k}`);
    values[k] = v;
  }
  return { values: values as Partial<AppSettings>, skipped };
}

