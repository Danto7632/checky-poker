// Story 4-2 AC-9 (I-19 decodeShare, SS26 rules 1-2, US41 AC1-AC3, FS-RPL-1/2) and AC-16 (one meaning of
// E-SHR-UNSUPPORTED), plus the untrusted-input rules of kickoff L6: size caps, schema checks with no defaults
// filled in, replay consistency, no side effect.
//
// Links are made two ways: encodeShare on the fixed records (real links), and `link(payload)` straight from a
// payload array (hand-edited links: one field changed at a time, so each check is shown to bite on its own).
import { APP_VERSION } from '@/config';
import { hasInvisibleText, rankCode, RECORD_LIMITS, stripInvisibleText, summarizeRecord, verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { base64urlEncode } from '@checky/engine/util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARENA, EXAMPLE, HEADSUP, LONG, RECORDS, SIDEPOTS, SIX, warWith, words } from './__tests__/records';
import { deflateRaw } from './compress';
import { decodeShare } from './decode';
import { encodeShare } from './encode';
import { toPayload, type SharePayloadV1 } from './payload';

const ORIGIN = 'https://checkypoker.pages.dev';
const NOW = new Date('2026-12-18T09:30:00.000Z');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** '1.<payload>' for any JSON value, packed exactly like encode.ts does. */
async function link(value: unknown, ver = 1): Promise<string> {
  return `${ver}.${base64urlEncode(await deflateRaw(new TextEncoder().encode(JSON.stringify(value))))}`;
}
async function fragmentOf(r: HandRecordV1): Promise<string> {
  const { url } = await encodeShare(r, { origin: ORIGIN });
  return url.slice(url.indexOf('#') + 1);
}
const payload = (r: HandRecordV1): SharePayloadV1 => toPayload(structuredClone(r));
async function decoded(fragment: string): Promise<HandRecordV1> {
  const r = await decodeShare(fragment);
  if (!r.ok) throw new Error(`expected ok, got ${r.code}`);
  return r.record;
}
const CORRUPT = { ok: false, code: 'E-SHR-CORRUPT' };

/**
 * What a shared copy of `r` must look like, written from the record_fill table (not from decode.ts): people become
 * Hero / Player A..., bots keep their label, the model is gone, the payload-free fields are filled, BotReveal
 * amounts are the action's street total, a bot's chat is its botChat lines that belong to an action.
 */
function anonymized(r: HandRecordV1, id: string): Omit<HandRecordV1, 'playedAt' | 'appVersion' | 'shared'> {
  let k = 0;
  const names = new Map(r.seats.map((s) => [s.seat, s.kind === 'me' ? 'Hero' : s.kind === 'human' ? `Player ${String.fromCharCode(65 + k++)}` : s.name]));
  return {
    v: 1,
    id,
    handId: id,
    no: null,
    mode: 'shared',
    lang: r.lang,
    table: r.table,
    seats: r.seats.map((s) => ({ ...s, name: names.get(s.seat)!, bot: s.bot === null ? null : { ...s.bot, model: null } })),
    me: r.me,
    actions: r.actions,
    board: r.board,
    showdown: r.showdown,
    pots: r.pots,
    returned: r.returned,
    endStacks: r.endStacks,
    botReveals: r.botReveals.map((b) => ({
      ...b,
      model: null,
      decisions: b.decisions.map((d) => ({ ...d, amount: r.actions[d.actionIndex]!.to, metrics: null, fallbackCode: null })),
      chat: r.botChat.filter((c) => c.seat === b.seat && c.actionIndex !== null).map((c) => ({ actionIndex: c.actionIndex!, text: c.text })),
    })),
    botChat: r.botChat,
    coaching: null,
  };
}

describe('decodeShare — real links (record_fill)', () => {
  it.each(Object.entries(RECORDS))('%s: decodes to the anonymized record, ready for hands.put', async (_, source) => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const fragment = await fragmentOf(source);
    const rec = await decoded(fragment);
    const { playedAt, appVersion, shared, ...rest } = rec;
    expect(rest).toEqual(anonymized(source, rec.id));
    expect(rec.id).toMatch(/^shared:[A-Za-z0-9_-]{22}$/);
    expect(shared).toEqual({ importedAt: NOW.toISOString(), anonymized: true });
    expect(playedAt).toBe(NOW.toISOString());
    expect(appVersion).toBe(APP_VERSION);
    expect(verifyReplay(rec)).toEqual({ ok: true });
    for (const s of rec.showdown) expect(s.rank).toBe(rankCode([...s.cards, ...rec.board]));
    expect(() => summarizeRecord(rec)).not.toThrow(); // what hands.put computes before writing
  });

  it('id = "shared:" + the first 22 base64url characters of SHA-256 over "<ver>.<payload>" (the part after #)', async () => {
    const fragment = await fragmentOf(EXAMPLE);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fragment)));
    const want = `shared:${btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 22)}`;
    expect((await decoded(fragment)).id).toBe(want);
    expect((await decoded(`#${fragment}`)).id).toBe(want); // location.hash with its '#' works the same
    expect((await decoded(await fragmentOf(LONG))).id).not.toBe(want);
  });

  it('field 14 null rows come back as botChat actionIndex null, and stay out of the BotReveal chat (p4 S-BC)', async () => {
    const rec = await decoded(await fragmentOf(HEADSUP));
    expect(rec.botChat).toEqual([
      { seat: 1, actionIndex: null, text: 'Good luck, have fun.' },
      { seat: 1, actionIndex: 9, text: 'Pay me.' },
    ]);
    expect(rec.botReveals[0]!.chat).toEqual([{ actionIndex: 9, text: 'Pay me.' }]);
  });

  it('a shared record keeps no fallback code, metrics or model: values the link does not carry are never invented', async () => {
    const rec = await decoded(await fragmentOf(RECORDS.LONG));
    for (const b of rec.botReveals) {
      expect(b.model).toBeNull();
      for (const d of b.decisions) expect([d.metrics, d.fallbackCode]).toEqual([null, null]);
    }
    expect(rec.botReveals.find((b) => b.seat === 4)!.decisions[1]!.fallback).toBe(true); // flag 1 survives
  });

  it('an automatic fold or check (F / K) comes back as a timeout', async () => {
    const r = structuredClone(EXAMPLE);
    r.actions[12] = { ...r.actions[12]!, auto: 'timeout' };
    expect(verifyReplay(r)).toEqual({ ok: true });
    const rec = await decoded(await fragmentOf(r));
    expect(rec.actions[12]).toEqual({ i: 12, street: 'RIVER', seat: 0, type: 'fold', to: 0, added: 0, auto: 'timeout' });
  });

  it('a forced fold out of turn (a player left) still replays: F comes back as leave when only that replays', async () => {
    const r = structuredClone(EXAMPLE);
    // The BB leaves while the SB is to act; the SB then calls the raise and the hand goes on as in EXAMPLE.
    r.actions[3] = { i: 3, street: 'PREFLOP', seat: 1, type: 'fold', to: 100, added: 0, auto: 'leave' };
    r.actions[4] = { i: 4, street: 'PREFLOP', seat: 0, type: 'call', to: 300, added: 250 };
    expect(verifyReplay(r)).toEqual({ ok: true });
    const rec = await decoded(await fragmentOf(r));
    expect(rec.actions[3]!.auto).toBe('leave');
    expect(verifyReplay(rec)).toEqual({ ok: true });
  });

  it('an over-limit link (4,800+ characters) still decodes', async () => {
    const fragment = await fragmentOf(warWith((k) => words(900 + k, 14), 'chat'));
    expect(fragment.length).toBeGreaterThan(2000);
    expect((await decoded(fragment)).actions).toHaveLength(202);
  });

  it('decoding touches no storage and no network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const open = vi.fn();
    vi.stubGlobal('indexedDB', { open });
    const before = [localStorage.length, sessionStorage.length];
    for (const r of [EXAMPLE, ARENA, SIDEPOTS, SIX]) await decoded(await fragmentOf(r));
    await decodeShare('1.AAAA');
    await decodeShare('#abc');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect([localStorage.length, sessionStorage.length]).toEqual(before);
  });
});

describe('decodeShare — not a Checky link, newer, unsupported (AC-9, AC-16)', () => {
  it.each([
    ['#abc', 'not "<ver>.<payload>"'],
    ['', 'empty'],
    ['1.', 'no payload'],
    ['1.ab+/', 'not base64url'],
    ['x.abc', 'not a number'],
    ['01.abc', 'leading zero'],
    ['0.abc', 'version 0'],
    ['1.AAAA', 'not deflate-raw'],
  ])('%s -> E-SHR-CORRUPT (%s)', async (fragment) => {
    await expect(decodeShare(fragment)).resolves.toEqual(CORRUPT);
  });

  it('random base64url bytes and well-formed deflate of something else are not Checky payloads', async () => {
    const random = base64urlEncode(Uint8Array.from({ length: 300 }, (_, i) => (i * 167 + 13) % 256));
    await expect(decodeShare(`1.${random}`)).resolves.toEqual(CORRUPT);
    for (const value of [{ a: 1 }, 'hello', [2, 'f'], [], null]) await expect(decodeShare(await link(value))).resolves.toEqual(CORRUPT);
    const notUtf8 = `1.${base64urlEncode(await deflateRaw(Uint8Array.from([0x5b, 0xff, 0xfe, 0x5d])))}`;
    await expect(decodeShare(notUtf8)).resolves.toEqual(CORRUPT);
  });

  it('a truncated link is corrupt', async () => {
    const fragment = await fragmentOf(LONG);
    for (const cut of [10, Math.floor(fragment.length / 2), fragment.length - 3]) await expect(decodeShare(fragment.slice(0, cut))).resolves.toEqual(CORRUPT);
  });

  it('a payload that inflates past 1 MiB is refused before it is parsed', async () => {
    const bomb = `1.${base64urlEncode(await deflateRaw(new TextEncoder().encode(`[${'0,'.repeat(600_000)}0]`)))}`;
    expect(bomb.length).toBeLessThan(65_536);
    const parse = vi.spyOn(JSON, 'parse');
    await expect(decodeShare(bomb)).resolves.toEqual(CORRUPT);
    expect(parse.mock.calls.filter(([text]) => typeof text === 'string' && text.length > 1_048_576)).toEqual([]);
  });

  it('a fragment over 65,536 characters is refused before anything is decoded', async () => {
    const made: unknown[] = [];
    const Real = DecompressionStream;
    vi.stubGlobal(
      'DecompressionStream',
      class extends Real {
        constructor(format: CompressionFormat) {
          super(format);
          made.push(format);
        }
      },
    );
    await expect(decodeShare(`1.${'A'.repeat(65_535)}`)).resolves.toEqual(CORRUPT);
    expect(made).toEqual([]);
  });

  it('a version this build does not know yet -> E-SHR-NEWER (even where deflate-raw is missing)', async () => {
    const v1 = await fragmentOf(EXAMPLE);
    await expect(decodeShare(`2.${v1.slice(2)}`)).resolves.toEqual({ ok: false, code: 'E-SHR-NEWER' });
    await expect(decodeShare('999.AAAA')).resolves.toEqual({ ok: false, code: 'E-SHR-NEWER' });
    vi.stubGlobal('DecompressionStream', undefined);
    await expect(decodeShare('2.AAAA')).resolves.toEqual({ ok: false, code: 'E-SHR-NEWER' });
  });

  it.each(['CompressionStream', 'DecompressionStream'])(
    'no %s: a v1 link is E-SHR-UNSUPPORTED (update the browser); a non-Checky fragment is still E-SHR-CORRUPT',
    async (name) => {
      const v1 = await fragmentOf(EXAMPLE);
      vi.stubGlobal(name, undefined);
      await expect(decodeShare(v1)).resolves.toEqual({ ok: false, code: 'E-SHR-UNSUPPORTED' });
      await expect(decodeShare('#abc')).resolves.toEqual(CORRUPT);
      await expect(decodeShare('1.')).resolves.toEqual(CORRUPT);
    },
  );
});

describe('decodeShare — hand-edited links (one field at a time)', () => {
  type Edit = [string, (p: SharePayloadV1 & unknown[]) => void];
  const base = (): SharePayloadV1 & unknown[] => payload(EXAMPLE) as SharePayloadV1 & unknown[];

  it('the unedited payload decodes (the edits below are the only difference)', async () => {
    expect((await decodeShare(await link(base()))).ok).toBe(true);
  });

  it.each<Edit>([
    // Chips: the replay no longer matches what the link claims.
    ['pot amount +100 (and its share)', (p) => (p[11] = [[1200, [2], [1200]]])],
    ['a bet changed (2r8c -> 2r8d)', (p) => (p[9] = (p[9] as string).replace('2r8c', '2r8d'))],
    ['returned amount', (p) => (p[12] = [[2, 400]])],
    ['pot winner', (p) => (p[11] = [[1100, [0], [1100]]])],
    ['a second pot that does not exist', (p) => (p[11] = [[1100, [2], [1100]], [100, [2], [100]]])],
    ['shares that do not add up', (p) => (p[11] = [[1100, [2], [1000]]])],
    ['a start stack too small for the calls it made', (p) => (p[6][0]![2] = 200)],
    ['an illegal action (check facing a raise)', (p) => (p[9] = (p[9] as string).replace('0c8c', '0k'))],
    ['blinds missing', (p) => (p[9] = (p[9] as string).replace('0s1e.1B2s.', ''))],
    // Shape.
    ['14 fields', (p) => p.splice(14)],
    ['17 fields', (p) => p.push([])],
    ['v 2 inside a v1 link', (p) => (p[0] = 2 as 1)],
    ['mode x', (p) => (p[1] = 'x' as 'f')],
    ['lang de', (p) => (p[2] = 'de' as 'en')],
    ['blinds not [sb, bb]', (p) => (p[3] = [50] as unknown as [number, number])],
    ['bb smaller than sb', (p) => (p[3] = [100, 50])],
    ['button out of range', (p) => (p[4] = 3)],
    ['one seat', (p) => (p[6] = [p[6][0]!])],
    ['seven seats', (p) => (p[6] = Array.from({ length: 7 }, () => ['p', '', 10000] as [ 'p', string, number ]))],
    ['hero index is not the h seat', (p) => (p[5] = 1)],
    ['two h seats', (p) => (p[6][1] = ['h', '', 10000])],
    ['a person with a name', (p) => (p[6][1] = ['p', 'Jun', 10000])],
    ['seat kind z', (p) => (p[6][1] = ['z' as 'p', '', 10000])],
    ['negative stack', (p) => (p[6][1] = ['p', '', -5])],
    ['fractional stack', (p) => (p[6][1] = ['p', '', 100.5])],
    ['bot label over 24 characters', (p) => (p[6][2] = ['b', 'x'.repeat(25), 10000])],
    ['hero cards on an arena link', (p) => (p[5] = -1)],
    ['three hero cards', (p) => (p[7] = 'AsKdQh')],
    ['bad card', (p) => (p[7] = 'AsKx')],
    ['two-card board', (p) => (p[8] = 'QsJs')],
    ['duplicate card (board = hero)', (p) => (p[8] = 'AsJsTs2h5c')],
    ['reveal duplicates the board', (p) => (p[10] = [[2, 'Qs2d']])],
    ['the same seat revealed twice', (p) => (p[10] = [[2, '7c2d'], [2, '8c3d']])],
    ['a folded person revealed', (p) => (p[10] = [[2, '7c2d'], [1, '8c3d']])],
    ['hero reveal different from heroCards', (p) => (p[10] = [[2, '7c2d'], [0, 'AhKh']])],
    ['token with a seat past the table', (p) => (p[9] = (p[9] as string).replace('2r8c', '5r8c'))],
    ['token type q', (p) => (p[9] = (p[9] as string).replace('2r8c', '2q8c'))],
    ['call without its amount', (p) => (p[9] = (p[9] as string).replace('0c8c', '0c'))],
    ['fold with an amount', (p) => (p[9] = (p[9] as string).replace('1f', '1f5'))],
    ['amount going down on a street', (p) => (p[9] = (p[9] as string).replace('0c8c', '0c1e').replace('2r8c', '2r2s'))],
    ['five streets', (p) => (p[9] = `${p[9] as string}/0k`)],
    ['thought on a person', (p) => (p[13] = [[1, 4, 'x', 0]])],
    ['thought on an action of another seat', (p) => (p[13] = [[2, 5, 'x', 0]])],
    ['thought action index past the log', (p) => (p[13] = [[2, 99, 'x', 0]])],
    ['two thoughts for one action', (p) => (p[13] = [[2, 6, 'a', 0], [2, 6, 'b', 0]])],
    ['thought flags 4', (p) => (p[13] = [[2, 6, 'x', 4]])],
    ['thought over 200 characters', (p) => (p[13] = [[2, 6, 'x'.repeat(201), 0]])],
    ['thought with a control character', (p) => (p[13] = [[2, 6, 'a\u0007b', 0]])],
    ['thought with a bidi override', (p) => (p[13] = [[2, 6, 'a\u202Eb', 0]])],
    ['chat with a zero-width space', (p) => (p[14] = [[2, 11, 'a\u200Bb']])],
    // Default-ignorable characters the bot-text clean-up removes (Thomas m2, SEC-R3-05): each can hide a byte.
    ['thought with a variation selector 17', (p) => (p[13] = [[2, 6, 'a\u{E0100}b', 0]])],
    ['chat with a combining grapheme joiner', (p) => (p[14] = [[2, 11, 'a\u034Fb']])],
    ['bot label with a Hangul filler', (p) => (p[6][2] = ['b', 'Clau\u3164de', 10000])],
    ['bot label with a variation selector 1 after a letter', (p) => (p[6][2] = ['b', 'C\uFE00laude', 10000])],
    ['chat with VS16 after a letter', (p) => (p[14] = [[2, 11, 'a\uFE0Fb']])],
    ['chat over 120 characters', (p) => (p[14] = [[2, 11, 'x'.repeat(121)]])],
    ['chat from a person', (p) => (p[14] = [[1, 4, 'hi']])],
    ['chat action index past the log', (p) => (p[14] = [[2, 13, 'hi']])],
    ['thought of a bot whose cards are not in the link', (p) => (p[10] = [])],
    // botMeta (M17R-05): exactly one per bot seat, defined values only.
    ['no field 15 with a bot seat', (p) => p.splice(15)],
    ['botMeta missing for the bot', (p) => (p[15] = [])],
    ['botMeta twice for the bot', (p) => (p[15] = [[2, 'l', 'anthropic', 'b'], [2, 'l', 'anthropic', 'b']])],
    ['botMeta on a person', (p) => (p[15] = [[2, 'l', 'anthropic', 'b'], [1, 'r', '', 'b']])],
    ['botMeta engine x', (p) => (p[15] = [[2, 'x' as 'l', 'anthropic', 'b']])],
    ['botMeta provider mistral', (p) => (p[15] = [[2, 'l', 'mistral' as 'openai', 'b']])],
    ['botMeta style z', (p) => (p[15] = [[2, 'l', 'anthropic', 'z' as 'b']])],
    ['rule bot with a provider', (p) => (p[15] = [[2, 'r', 'openai', 'b']])],
    ['LLM bot without a provider', (p) => (p[15] = [[2, 'l', '', 'b']])],
  ])('%s -> E-SHR-CORRUPT', async (_, edit) => {
    const p = base();
    edit(p);
    await expect(decodeShare(await link(p))).resolves.toEqual(CORRUPT);
  });

  it('an emoji with its presentation selector (what the bot-text clean-up keeps) decodes', async () => {
    const p = base();
    p[14] = [[2, 11, 'nice \u2764\uFE0F \u263A\uFE0E']];
    const rec = await decoded(await link(p));
    expect(rec.botChat[0]!.text).toBe('nice \u2764\uFE0F \u263A\uFE0E');
  });

  // Thomas m4: the hero-reveal check must bite where the hero reaches the showdown (EXAMPLE's hero folds, so the
  // row above is caught by "a person's cards only at a showdown" first).
  it("a hero showdown reveal that differs from the hero's cards -> E-SHR-CORRUPT", async () => {
    const p = payload(warWith((k) => `w${k}`)) as SharePayloadV1 & unknown[];
    expect((await decodeShare(await link(p))).ok).toBe(true);
    const reveals = p[10] as [number, string][];
    expect(reveals.find(([seat]) => seat === 0)).toEqual([0, 'QcQh']);
    p[10] = reveals.map(([seat, c]) => [seat, seat === 0 ? 'QdQs' : c]);
    await expect(decodeShare(await link(p))).resolves.toEqual(CORRUPT);
  });

  it('a bot-free payload without field 15 reads it as [] and decodes', async () => {
    const r = structuredClone(EXAMPLE);
    r.seats[2] = { seat: 2, kind: 'human', name: 'Kai', bot: null, startStack: 10000 };
    r.botReveals = [];
    r.botChat = [];
    const p = payload(r) as unknown[];
    expect(p[15]).toEqual([]);
    p.splice(15);
    const rec = await decoded(await link(p));
    expect(rec.seats.map((s) => s.name)).toEqual(['Hero', 'Player A', 'Player B']);
  });
});

// SEC-R3-01 (Michael, blocking) and Thomas m1: a link is decoded into a record that "Save to my history" stores as
// is, and an export holding a record the import check refuses can never be imported again (import is all or
// nothing). So the decoder may accept nothing the import check (storage checkRecord) refuses: at most 500 actions and
// 500 bot chat lines (the other arrays are bounded by seats, uniqueness and the replay), and texts within the record
// limits. Both read RECORD_LIMITS (@checky/engine record/limits.ts, lead R3-L4), so there is one number to agree on.
// Rows on both sides of each limit, made from legal hands.
describe('decodeShare — never accepts more than a record may hold (SEC-R3-01)', () => {
  const ACTIONS_MAX = RECORD_LIMITS.actions;

  it('500 actions (a legal heads-up min-raise war) decode; 501 are refused', async () => {
    const at500 = warWith(() => 'x', undefined, 49800);
    const at501 = warWith(() => 'x', undefined, 49900);
    expect([at500.actions.length, at501.actions.length]).toEqual([ACTIONS_MAX, ACTIONS_MAX + 1]);
    expect(verifyReplay(at501).ok).toBe(true); // a real hand, refused for its length only
    const t0 = performance.now();
    expect((await decoded(await fragmentOf(at500))).actions).toHaveLength(ACTIONS_MAX);
    // Thomas m1: the longest link the decoder takes stays far from a long task (13,004 actions took 2.7 s).
    expect(performance.now() - t0).toBeLessThan(1000);
    await expect(decodeShare(await fragmentOf(at501))).resolves.toEqual(CORRUPT);
  });

  it('500 bot chat lines decode; 501 are refused (a 342-character link used to carry 501)', async () => {
    const lines = (n: number) => {
      const p = payload(EXAMPLE) as SharePayloadV1 & unknown[];
      p[14] = Array.from({ length: n }, () => [2, 11, 'gg']);
      return link(p);
    };
    const ok = await decoded(await lines(ACTIONS_MAX));
    expect([ok.botChat.length, ok.botReveals[0]!.chat.length]).toEqual([ACTIONS_MAX, ACTIONS_MAX]);
    const over = await lines(ACTIONS_MAX + 1);
    expect(over.length).toBeLessThan(400);
    await expect(decodeShare(over)).resolves.toEqual(CORRUPT);
  });

  // R3-L4: the decoder reads RECORD_LIMITS itself (no copy to drift), so these rows pin each text limit on both
  // sides at the shared value: at the limit decodes, one code point more is refused.
  it.each([
    ['bot label', RECORD_LIMITS.name, (p: SharePayloadV1 & unknown[], t: string) => (p[6][2] = ['b', t, 10000])],
    ['thought', RECORD_LIMITS.thought, (p: SharePayloadV1 & unknown[], t: string) => (p[13] = [[2, 6, t, 0]])],
    ['bot chat line', RECORD_LIMITS.botChat, (p: SharePayloadV1 & unknown[], t: string) => (p[14] = [[2, 11, t]])],
  ] as const)('%s: RECORD_LIMITS (%i code points) decodes, one more is refused', async (_, max, put) => {
    const at = payload(EXAMPLE) as SharePayloadV1 & unknown[];
    put(at, '\u{1F600}'.repeat(max)); // astral: code points, not UTF-16 units, are counted
    expect((await decodeShare(await link(at))).ok).toBe(true);
    const over = payload(EXAMPLE) as SharePayloadV1 & unknown[];
    put(over, '\u{1F600}'.repeat(max + 1));
    await expect(decodeShare(await link(over))).resolves.toEqual(CORRUPT);
  });

  it('every record decoded in this file fits the import limits on counts and lengths', async () => {
    const fragments = [
      ...(await Promise.all(Object.values(RECORDS).map(fragmentOf))),
      await fragmentOf(warWith(() => 'x', undefined, 49800)),
      await fragmentOf(warWith((k) => words(900 + k, 14), 'chat')),
    ];
    for (const fragment of fragments) {
      const r = await decoded(fragment);
      const cp = (t: string) => [...t].length;
      expect(r.actions.length).toBeLessThanOrEqual(ACTIONS_MAX);
      expect(r.botChat.length).toBeLessThanOrEqual(ACTIONS_MAX);
      for (const k of ['seats', 'showdown', 'pots', 'returned', 'endStacks', 'botReveals'] as const) expect(r[k].length, k).toBeLessThanOrEqual(6);
      for (const b of r.botReveals) {
        expect(b.decisions.length).toBeLessThanOrEqual(ACTIONS_MAX);
        expect(b.chat.length).toBeLessThanOrEqual(ACTIONS_MAX);
        expect(b.decisions.every((d) => cp(d.thought) <= RECORD_LIMITS.thought)).toBe(true);
      }
      expect(r.seats.every((s) => cp(s.name) <= RECORD_LIMITS.name) && r.botChat.every((c) => cp(c.text) <= RECORD_LIMITS.botChat)).toBe(true);
      expect(r.id.length).toBeLessThanOrEqual(RECORD_LIMITS.handId);
    }
  });
});

// R3-L4 (SEC-R3-05, Thomas R3 N1): one invisible-text rule (hasInvisibleText / stripInvisibleText, @checky/engine
// record/limits.ts) for the decoder's check, the encoder's clean-up and the bot-text sanitizer. Each part of the rule
// has a row on each side: refused/stripped (invisible) and a look-alike that is kept. The engine's own test compares
// the rule with every code point; these rows show that share applies it on both ends.
describe('decodeShare / encodeShare \u2014 the shared invisible-text rule (R3-L4)', () => {
  const RULE: [name: string, text: string, invisible: boolean][] = [
    ['control character (BEL)', 'a\u0007b', true],
    ['line feed (Cc)', 'a\nb', true],
    ['plain space', 'a b', false],
    ['zero-width space (Cf)', 'a\u200Bb', true],
    ['soft hyphen (Cf)', 'a\u00ADb', true],
    ['visible hyphen U+2010', 'a\u2010b', false],
    ['right-to-left override (Cf)', 'a\u202Eb', true],
    ['combining grapheme joiner (default-ignorable)', 'a\u034Fb', true],
    ['combining acute accent (visible mark)', 'e\u0301', false],
    ['Hangul filler (default-ignorable)', 'Mo\u3164del', true],
    ['Hangul syllable', '\uAC00', false],
    ['ideographic variation selector after a kanji', '\u845B\u{E0100}\u98FE', true],
    ['tag block letter', 'a\u{E0041}b', true],
    ['VS1 after an emoji (not VS15/16)', '\u2764\uFE00', true],
    ['VS16 after a letter', 'Model\uFE0F', true],
    ['VS16 after an emoji', 'Bot \u2764\uFE0F', false],
    ['VS15 after an emoji', '\u263A\uFE0E', false],
    ['keycap (digit is an emoji)', '1\uFE0F\u20E3', false],
    ['a second VS16 in a row', '\u2764\uFE0F\uFE0F', true],
    ['ZWJ in an emoji sequence (ponytail in limits.ts)', '\u{1F468}\u200D\u{1F469}', true],
  ];

  it('the table agrees with the shared rule', () => {
    expect(RULE.map(([n, t]) => [n, hasInvisibleText(t)])).toEqual(RULE.map(([n, , inv]) => [n, inv]));
  });

  it.each(RULE)('decoder, %s: refused exactly when the rule says invisible (thought, chat line, bot label)', async (_, t, invisible) => {
    const put: ((p: SharePayloadV1 & unknown[]) => void)[] = [(p) => (p[13] = [[2, 6, `x ${t}`, 0]]), (p) => (p[14] = [[2, 11, `x ${t}`]]), (p) => (p[6][2] = ['b', `B ${t}`, 10000])];
    for (const edit of put) {
      const p = payload(EXAMPLE) as SharePayloadV1 & unknown[];
      edit(p);
      expect((await decodeShare(await link(p))).ok).toBe(!invisible);
    }
  });

  // N1: our encoder used to pack such text as it was, so the link it made came back corrupt.
  it.each(RULE)('encoder, %s: a record holding it in a label, a thought and a chat line makes a link that decodes', async (_, t) => {
    const r = structuredClone(EXAMPLE);
    const label = `B ${t}`;
    r.seats[2] = { ...r.seats[2]!, name: label, bot: { ...r.seats[2]!.bot!, label } };
    r.botReveals[0] = { ...r.botReveals[0]!, name: label, decisions: [{ ...r.botReveals[0]!.decisions[0]!, thought: `x ${t}` }], chat: [{ actionIndex: 11, text: `y ${t}` }] };
    r.botChat = [{ seat: 2, actionIndex: 11, text: `y ${t}` }];
    const got = await decoded(await fragmentOf(r));
    expect(got.seats[2]!.name).toBe(stripInvisibleText(label));
    expect(got.botReveals[0]!.decisions[0]!.thought).toBe(stripInvisibleText(`x ${t}`));
    expect(got.botChat[0]!.text).toBe(stripInvisibleText(`y ${t}`));
  });

  it('Thomas N1 labels round-trip (IVS kanji, VS16 after a letter, Hangul filler, emoji ZWJ) and a clean label is packed as is', async () => {
    const labels: [string, string][] = [
      ['\u845B\u{E0100}\u98FE\u30E2\u30C7\u30EB', '\u845B\u98FE\u30E2\u30C7\u30EB'],
      ['Model\uFE0F', 'Model'],
      ['Mo\u3164del', 'Model'],
      ['Bot \u{1F468}\u200D\u{1F469}', 'Bot \u{1F468}\u{1F469}'],
      ['Bot \u2764\uFE0F', 'Bot \u2764\uFE0F'],
      ['\u30AF\u30ED\u30FC\u30C9', '\u30AF\u30ED\u30FC\u30C9'],
    ];
    for (const [label, shown] of labels) {
      const r = structuredClone(EXAMPLE);
      r.seats[2] = { ...r.seats[2]!, name: label, bot: { ...r.seats[2]!.bot!, label } };
      expect(payload(r)[6][2]![1], label).toBe(shown);
      expect((await decoded(await fragmentOf(r))).seats[2]!.name, label).toBe(shown);
    }
  });

  it('a label is cut to RECORD_LIMITS.name after the clean-up, so invisible characters do not eat visible ones', () => {
    const r = structuredClone(EXAMPLE);
    const label = `${'\u200B'.repeat(10)}${'L'.repeat(RECORD_LIMITS.name)}`;
    r.seats[2] = { ...r.seats[2]!, name: label, bot: { ...r.seats[2]!.bot!, label } };
    expect(payload(r)[6][2]![1]).toBe('L'.repeat(RECORD_LIMITS.name));
  });
});
