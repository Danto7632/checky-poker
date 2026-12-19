// 2-2 AC-10 (I-16 draft) and 4-2 AC-8 / AC-18 / AC-15 (final, SS25 rules 1-8, US38 AC1/3/4/5/6): encodeShare on the
// fixed records. The link is inflated here with a test-only inflate (independent of decode.ts) and compared field
// by field with values worked out by hand; the data-model example must match the contract string character for
// character. Trimming (trim.ts) is driven both through encodeShare and with a fake measure for exact lengths.
import { verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { base64urlDecode, CheckyError } from '@checky/engine/util';
import { describe, expect, it, vi } from 'vitest';
import { RECORDS, ARENA, EXAMPLE, LONG, SHORT, SIX, sixWith, warWith } from './__tests__/records';
import { decodeShare } from './decode';
import { encodeShare } from './encode';
import { toPayload, type SharePayloadV1 } from './payload';
import { fitToLink } from './trim';

const ORIGIN = 'https://checkypoker.pages.dev';
const PREFIX = `${ORIGIN}/replay#1.`;
const EXAMPLE_JSON =
  '[1,"f","en",[50,100],2,0,[["h","",10000],["p","",10000],["b","Claude",10000]],"AsKd","QsJsTs2h5c","0s1e.1B2s.2r8c.0c8c.1f/0k.2b5k.0c5k/0k.2k/0k.2bdg.0f",[[2,"7c2d"]],[[1100,[2],[1100]]],[[2,484]],[[2,6,"Hero always folds to river bets.",0]],[[2,11,"You sure about that?"]],[[2,"l","anthropic","b"]]]';

/** Test-only inflate of '<origin>/replay#1.<payload>' back to the JSON text. */
async function inflate(url: string): Promise<string> {
  expect(url.startsWith(PREFIX)).toBe(true);
  // Copied into a fresh ArrayBuffer: Blob takes ArrayBuffer-backed views only.
  const bytes = new Uint8Array(base64urlDecode(url.slice(PREFIX.length)));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder('utf-8', { fatal: true }).decode(await new Response(stream).arrayBuffer());
}

const clone = (r: HandRecordV1): HandRecordV1 => structuredClone(r);

describe('fixtures are real hands', () => {
  it.each(Object.entries(RECORDS))('%s replays cleanly through the engine', (_, r) => {
    expect(verifyReplay(r)).toEqual({ ok: true });
  });
});

describe('encodeShare (A-SHR-ENCODE draft)', () => {
  it('the data-model example encodes to exactly the contract example string', async () => {
    const r = await encodeShare(EXAMPLE, { origin: ORIGIN });
    expect(await inflate(r.url)).toBe(EXAMPLE_JSON);
    expect(r.url).toMatch(/^https:\/\/checkypoker\.pages\.dev\/replay#1\.[A-Za-z0-9_-]+$/); // base64url, no padding
    expect(r).toMatchObject({ length: r.url.length, trimmed: 'none', overLimit: false });
    expect(r.contents).toEqual({ heroCards: true, botCount: 1, thoughts: 1, botChat: 1, anonymizedHumans: 1 });
  });

  it('LONG (6 seats, river, 24 actions): every field as worked out by hand', async () => {
    const r = await encodeShare(LONG, { origin: ORIGIN });
    const p = JSON.parse(await inflate(r.url)) as unknown[];
    expect(p).toHaveLength(16);
    expect(p.slice(0, 9)).toEqual([
      1,
      'f',
      'en',
      [50, 100],
      5,
      0,
      [
        ['h', '', 10000],
        ['p', '', 10000],
        ['b', 'Rocky', 10000],
        ['p', '', 10000],
        ['b', 'GPT tight', 10000],
        ['p', '', 10000],
      ],
      '9d9c',
      'AhKd7s4c2h',
    ]);
    expect(p[9]).toBe('0s1e.1B2s.2r8c.3c8c.4c8c.5f.0c8c.1c8c/0k.1k.2bgo.3cgo.4f.0cgo.1f/0k.2b15o.3r334.0f.2c334/2k.3b1jk.2a3xo.3a3xo');
    expect(p[10]).toEqual([
      [2, 'AcQs'],
      [3, 'KhKs'],
      [4, '5h5d'],
    ]); // showdown, then bot reveals; the bot at showdown once
    expect(p[11]).toEqual([[21500, [3], [21500]]]);
    expect(p[12]).toEqual([]);
    expect(p[13]).toEqual([
      [2, 2, 'Top-range opener from early position — raising.', 0],
      [2, 10, 'Win chance 71.4% vs 4 random hands — betting.', 0],
      [2, 16, 'Win chance 58.2% vs 2 random hands — betting.', 0],
      [2, 19, 'Win chance 41.0% vs 1 random hand; pot odds 3.8 : 1 needs 20.8% — calling.', 0],
      [2, 20, 'Win chance 30.1% vs 1 random hand — checking.', 0],
      [2, 22, 'Win chance 30.1% vs 1 random hand — all in.', 0],
      [4, 4, 'Small pair, cheap set-mine in a multiway pot.', 0],
      [4, 12, '', 1], // a replaced (fallback) decision keeps its flag
    ]);
    expect(p[14]).toEqual([[4, 4, "Let's see a flop."]]);
    expect(p[15]).toEqual([
      [2, 'r', '', 'a'],
      [4, 'l', 'openai', 't'],
    ]);
    expect(r.contents).toEqual({ heroCards: true, botCount: 2, thoughts: 8, botChat: 1, anonymizedHumans: 3 });
    expect(r.length).toBeLessThanOrEqual(2000);
  });

  it('SHORT (practice, preflop, 7 actions, ja): uncalled raise returned, every bot revealed', async () => {
    const r = await encodeShare(SHORT, { origin: ORIGIN });
    const p = JSON.parse(await inflate(r.url)) as unknown[];
    expect(p.slice(0, 13)).toEqual([
      1,
      'p',
      'ja',
      [50, 100],
      3,
      0,
      [
        ['h', '', 10000],
        ['b', 'Bot Aki', 10000],
        ['b', 'Bot Ren', 10000],
        ['b', 'Bot Yui', 10000],
      ],
      'QhQd',
      '',
      '0s1e.1B2s.2r6y.3f.0rm8.1f.2f',
      [
        [1, '8s3d'],
        [2, 'KcJc'],
        [3, '6h4h'],
      ],
      [[600, [0], [600]]],
      [[0, 550]],
    ]);
    expect((p[13] as unknown[][]).map((t) => t[2])).toEqual(['弱いハンドなので降ります。', 'オープン範囲の上位 — レイズします。', '3ベットに対して降ります。', '範囲外なので降ります。']);
    expect(p[15]).toEqual([
      [1, 'r', '', 'b'],
      [2, 'r', '', 'a'],
      [3, 'r', '', 't'],
    ]);
    expect(r.contents).toEqual({ heroCards: true, botCount: 3, thoughts: 4, botChat: 0, anonymizedHumans: 0 });
  });

  it('ARENA (4 bots, no hero): hero -1, no hero cards, one botMeta per bot with engine, provider and style', async () => {
    const r = await encodeShare(ARENA, { origin: ORIGIN });
    const p = JSON.parse(await inflate(r.url)) as unknown[];
    expect(p.slice(0, 10)).toEqual([
      1,
      'a',
      'en',
      [50, 100],
      3,
      -1,
      [
        ['b', 'Rule B', 10000],
        ['b', 'Claude', 10000],
        ['b', 'Rule T', 10000],
        ['b', 'Gemini', 10000],
      ],
      '',
      'Td8h3c',
      '0s1e.1B2s.2f.3f.0c2s.1k/0k.1b2s.0f',
    ]);
    expect(p[15]).toEqual([
      [0, 'r', '', 'b'],
      [1, 'l', 'anthropic', 'a'],
      [2, 'r', '', 't'],
      [3, 'l', 'gemini', 'b'],
    ]);
    expect(p[14]).toEqual([
      [3, 3, 'Next one.'],
      [1, 7, 'Mine.'],
    ]);
    expect(r.contents).toEqual({ heroCards: false, botCount: 4, thoughts: 7, botChat: 2, anonymizedHumans: 0 });
  });

  it.each(Object.entries(RECORDS))('%s: the inflated payload is exactly the position array of fields 0..15; length fits', async (_, rec) => {
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(JSON.parse(await inflate(r.url))).toEqual(toPayload(rec));
    expect(toPayload(rec)).toHaveLength(16);
    expect(r).toMatchObject({ length: r.url.length, trimmed: 'none', overLimit: false });
    expect(r.length).toBeLessThanOrEqual(2000);
  });

  it.each(Object.entries(RECORDS))('%s: nothing from never_included reaches the link', async (_, rec) => {
    const withCoaching: HandRecordV1 = {
      ...clone(rec),
      coaching: { lang: 'en', provider: 'openai', model: 'coach-model-x', createdAt: '2026-11-02T12:00:00.000Z', items: [{ actionIndex: 0, text: 'COACHING-TEXT-MARK', filtered: 0 }] },
    };
    const text = await inflate((await encodeShare(withCoaching, { origin: ORIGIN })).url);
    const humans = rec.seats.filter((s) => s.kind !== 'bot').map((s) => s.name);
    const models = rec.seats.flatMap((s) => (s.bot?.model == null ? [] : [s.bot.model]));
    for (const banned of [...humans, ...models, rec.playedAt, rec.id, rec.appVersion, 'COACHING-TEXT-MARK', 'coach-model-x', 'cp.byok', 'sk-']) {
      expect(text, banned).not.toContain(banned);
    }
    // Human seats carry an empty label; the decoder names them Hero / Player A, B...
    const seats = (JSON.parse(text) as ReturnType<typeof toPayload>)[6];
    expect(seats.filter((s) => s[0] !== 'b').every((s) => s[1] === '')).toBe(true);
  });

  it('is deterministic in one environment, and only the origin of opts.origin is used', async () => {
    const a = await encodeShare(LONG, { origin: ORIGIN });
    expect((await encodeShare(LONG, { origin: ORIGIN })).url).toBe(a.url);
    expect((await encodeShare(LONG, { origin: `${ORIGIN}/` })).url).toBe(a.url);
    expect((await encodeShare(LONG, { origin: `${ORIGIN}/some/path?q=1` })).url).toBe(a.url);
  });

  it("refuses a record that was shared to us (mode 'shared') with E-SHR-UNSUPPORTED", async () => {
    const shared: HandRecordV1 = { ...clone(EXAMPLE), mode: 'shared', shared: { importedAt: '2026-11-02T12:00:00.000Z', anonymized: true } };
    const err = await encodeShare(shared, { origin: ORIGIN }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CheckyError);
    expect(err).toMatchObject({ code: 'E-SHR-UNSUPPORTED' });
  });
});

describe('action tokens and seat references', () => {
  it('timed-out or forced folds and checks are F / K; a bot label is cut to 24 code points', () => {
    const rec = clone(ARENA);
    rec.actions[2] = { ...rec.actions[2]!, auto: 'timeout' };
    rec.actions[5] = { ...rec.actions[5]!, auto: 'timeout' };
    rec.seats[1] = { ...rec.seats[1]!, name: 'A bot name that is longer than twenty-four' };
    const p = toPayload(rec);
    expect(p[9]).toBe('0s1e.1B2s.2F.3f.0c2s.1K/0k.1b2s.0f');
    expect(p[6][1]![1]).toBe('A bot name that is longe');
  });

  it('seat references are seats indexes (seat-number order), not seat numbers', () => {
    // Seats 1, 3, 4 dealt at a 6-seat table: indexes 0, 1, 2.
    const rec = clone(EXAMPLE);
    const renumber: Record<number, number> = { 0: 1, 1: 3, 2: 4 };
    rec.table = { ...rec.table, seatCount: 6, buttonSeat: 4, sbSeat: 1, bbSeat: 3 };
    rec.seats = rec.seats.map((s) => ({ ...s, seat: renumber[s.seat]! }));
    rec.me = { ...rec.me, seat: 1 };
    rec.actions = rec.actions.map((a) => ({ ...a, seat: renumber[a.seat]! }));
    rec.pots = rec.pots.map((x) => ({ ...x, eligible: x.eligible.map((s) => renumber[s]!), winners: x.winners.map((s) => renumber[s]!) }));
    rec.returned = rec.returned.map((x) => ({ ...x, seat: renumber[x.seat]! }));
    rec.endStacks = rec.endStacks.map((x) => ({ ...x, seat: renumber[x.seat]! }));
    rec.botReveals = rec.botReveals.map((b) => ({ ...b, seat: renumber[b.seat]! }));
    rec.botChat = rec.botChat.map((c) => ({ ...c, seat: renumber[c.seat]! }));
    expect(verifyReplay(rec)).toEqual({ ok: true });
    expect(JSON.stringify(toPayload(rec))).toBe(EXAMPLE_JSON);
  });

  it('a record that names a seat that was not dealt in is refused (RangeError), not encoded wrongly', () => {
    const rec = clone(EXAMPLE);
    rec.returned = [{ seat: 5, amount: 484 }];
    expect(() => toPayload(rec)).toThrow(RangeError);
    const noBot = clone(EXAMPLE);
    noBot.seats[2] = { ...noBot.seats[2]!, bot: null };
    expect(() => toPayload(noBot)).toThrow(RangeError);
  });
});

/** Seeded LCG stream (glibc constants): fixtures that are random enough not to compress away, yet reproducible. */
function lcg(seed: number): () => number {
  let x = seed;
  return () => (x = (x * 1103515245 + 12345) % 2147483648) >>> 8;
}

/** n random 5-letter words: about 4.7 bits per letter, so deflate cannot shrink a thought to almost nothing. */
function words(seed: number, n: number): string {
  const next = lcg(seed);
  return Array.from({ length: n }, () => Array.from({ length: 5 }, () => String.fromCharCode(97 + (next() % 26))).join('')).join(' ');
}

/** n random playing-card emoji (U+1F0A1..U+1F0DE): every character is a surrogate pair. */
function cards(seed: number, n: number): string {
  const next = lcg(seed);
  return Array.from({ length: n }, () => String.fromCodePoint(0x1f0a1 + (next() % 62))).join('');
}

// The minimum is the literal 40 of share.link.v1 trim_order step 1, not trim.ts's constant: a changed constant must
// fail here rather than move the expectation with it.
describe('trimming stage 1: thoughts, longest first, at least 40 characters', () => {
  it('shortens the longest thoughts until the link fits; hand data is untouched', async () => {
    const rec = clone(LONG);
    const longText = [words(1, 120), words(2, 40), words(3, 160), words(4, 12), words(5, 140), words(6, 8)];
    // The longest thought belongs to a replaced (fallback) decision, e.g. a rule-bot reason standing in for an LLM
    // answer (3-2): it is cut first and must keep flag 1 next to flag 2, or the decoder loses the fallback mark.
    rec.botReveals[0]!.decisions = rec.botReveals[0]!.decisions.map((x, i) => ({ ...x, thought: longText[i]!, fallback: i === 2 }));
    const full = toPayload(rec);
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(full[13].reduce((n, t) => n + t[2].length, 0)).toBeGreaterThan(2000); // really over before trimming
    expect(r).toMatchObject({ trimmed: 'thoughts', overLimit: false });
    expect(r.length).toBeLessThanOrEqual(2000);
    const p = JSON.parse(await inflate(r.url)) as typeof full;
    // Everything but the thoughts is as before.
    expect([...p.slice(0, 13), ...p.slice(14)]).toEqual([...full.slice(0, 13), ...full.slice(14)]);
    const cut: number[] = [];
    for (let i = 0; i < p[13].length; i += 1) {
      const [seat, at, text, flags] = p[13][i]!;
      const orig = full[13][i]!;
      expect([seat, at]).toEqual([orig[0], orig[1]]);
      if (text === orig[2]) {
        expect(flags).toBe(orig[3]);
        continue;
      }
      cut.push(i);
      expect(flags).toBe(orig[3] | 2); // flag 2 added, flag 1 kept
      expect(text.endsWith('…')).toBe(true);
      expect([...text].length).toBeGreaterThanOrEqual(40);
      expect(orig[2].startsWith(text.slice(0, -1))).toBe(true);
    }
    // One cap for all: every cut thought has the same length, and every uncut one is no longer than it.
    const cap = [...p[13][cut[0]!]![2]].length;
    for (const i of cut) expect([...p[13][i]![2]].length).toBe(cap);
    for (let i = 0; i < p[13].length; i += 1) if (!cut.includes(i)) expect([...p[13][i]![2]].length).toBeLessThanOrEqual(cap);
    // The fallback thought was cut and carries both flags; the empty fallback thought (seat 4) is never cut.
    expect(p[13][2]![2]).not.toBe(longText[2]);
    expect(p[13][2]![3]).toBe(3);
    expect(p[13][7]).toEqual([4, 12, '', 1]);
    // Longest first: the two short thoughts (12 and 8 words) were never cut.
    expect(p[13][3]![2]).toBe(longText[3]);
    expect(p[13][5]![2]).toBe(longText[5]);
    // As little as possible: one character more on the cut thoughts no longer fits.
    const longer = structuredClone(full);
    for (const i of cut) longer[13][i] = [full[13][i]![0], full[13][i]![1], `${[...full[13][i]![2]].slice(0, cap).join('')}…`, full[13][i]![3] | 2];
    const measured = await fitToLink(longer, (x) => encodeLength(x), 2000);
    expect(measured.trimmed).not.toBe('none');
  });

  it('never splits a surrogate pair when it cuts', async () => {
    const rec = clone(LONG);
    rec.botReveals[0]!.decisions = rec.botReveals[0]!.decisions.map((x, i) => ({ ...x, thought: cards(i + 1, 300 + i * 40) }));
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r.trimmed).toBe('thoughts');
    const p = JSON.parse(await inflate(r.url)) as ReturnType<typeof toPayload>;
    for (const t of p[13]) expect(t[2]).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });
});

describe('trimming stage 2: bot chat, longest lines first; then overLimit', () => {
  it('thoughts at the minimum still over: drops the fewest bot chat lines, longest first, and the link fits', async () => {
    const rec = clone(LONG);
    rec.botReveals[0]!.decisions = rec.botReveals[0]!.decisions.map((x, i) => ({ ...x, thought: words(10 + i, 60) }));
    // 40 lines of 30..120 characters (lengths all different, so "longest first" has one answer).
    rec.botChat = Array.from({ length: 40 }, (_, i) => ({ seat: 4, actionIndex: 4, text: words(100 + i, 20).slice(0, 30 + ((i * 7) % 91)) }));
    const full = toPayload(rec);
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r).toMatchObject({ trimmed: 'botChat', overLimit: false });
    expect(r.length).toBeLessThanOrEqual(2000);
    const p = JSON.parse(await inflate(r.url)) as typeof full;
    for (const t of p[13].slice(0, 6)) expect([...t[2]].length).toBe(40); // stage 1 went all the way down first
    expect(r.contents.botChat).toBe(p[14].length);
    expect(p[14].length).toBeGreaterThan(0);
    expect(p[14].length).toBeLessThan(40);
    // The kept lines are in their original order and every dropped line is at least as long as every kept one.
    const kept = new Set(p[14].map((l) => l[2]));
    const keptLen = Math.max(...p[14].map((l) => [...l[2]].length));
    expect(full[14].filter((l) => kept.has(l[2]))).toEqual(p[14]);
    for (const l of full[14]) if (!kept.has(l[2])) expect([...l[2]].length).toBeGreaterThanOrEqual(keptLen);
    // Hand data and botMeta untouched.
    expect([...p.slice(0, 13), p[15]]).toEqual([...full.slice(0, 13), full[15]]);
  });

  it('nothing left to trim: the link is still made, overLimit, trimmed = the last stage used', async () => {
    const rec = clone(LONG);
    // 90 thoughts of 60 random words: even at 40 characters each they cannot fit.
    rec.botReveals[0]!.decisions = Array.from({ length: 90 }, (_, i) => ({ ...rec.botReveals[0]!.decisions[0]!, actionIndex: i, thought: words(300 + i, 60) }));
    const noChat = { ...clone(rec), botChat: [], botReveals: rec.botReveals.map((b) => ({ ...b, chat: [] })) };
    const a = await encodeShare(noChat, { origin: ORIGIN });
    expect(a).toMatchObject({ trimmed: 'thoughts', overLimit: true });
    expect(a.length).toBe(a.url.length);
    expect(a.length).toBeGreaterThan(2000);
    const pa = JSON.parse(await inflate(a.url)) as ReturnType<typeof toPayload>;
    const fullA = toPayload(noChat);
    pa[13].forEach((t, i) => expect([...t[2]].length).toBe(Math.min(40, [...fullA[13][i]![2]].length)));
    const b = await encodeShare(rec, { origin: ORIGIN });
    expect(b).toMatchObject({ trimmed: 'botChat', overLimit: true });
    const pb = JSON.parse(await inflate(b.url)) as ReturnType<typeof toPayload>;
    expect(pb[14]).toEqual([]);
    expect(b.contents.botChat).toBe(0);
    expect(b.contents.thoughts).toBe(92); // 90 + seat 4's two: thoughts are shortened, never dropped
  });

  it('a link that fits by chat alone (thoughts already <= 40) skips stage 1: trimmed botChat', async () => {
    const rec = clone(LONG);
    rec.botReveals = rec.botReveals.map((b) => ({ ...b, decisions: b.decisions.map((x) => ({ ...x, thought: 'short' })) }));
    rec.botChat = Array.from({ length: 30 }, (_, i) => ({ seat: 2, actionIndex: null, text: words(500 + i, 20).slice(0, 119) }));
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r).toMatchObject({ trimmed: 'botChat', overLimit: false });
    const p = JSON.parse(await inflate(r.url)) as ReturnType<typeof toPayload>;
    expect(p[13].every((t) => t[3] === 0 || t[3] === 1)).toBe(true); // no thought marked as cut
  });
});

/** URL length of a payload under ORIGIN, the same way encode.ts measures it. */
async function encodeLength(p: SharePayloadV1): Promise<number> {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  const packed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  let bin = '';
  for (const b of packed) bin += String.fromCharCode(b);
  return PREFIX.length + btoa(bin).replace(/=+$/, '').length;
}

// DV15 is "<= 2,000": a link of exactly 2,000 fits. fitToLink is driven with a fake measure so lengths are exact.
describe('fitToLink with exact lengths (fake measure)', () => {
  /** The EXAMPLE payload with one fallback thought of `n` code points. */
  function payloadWith(n: number): SharePayloadV1 {
    const p = toPayload(clone(EXAMPLE));
    p[13] = [[2, 6, 'a'.repeat(n), 1]];
    return p;
  }

  it('a link measured at exactly 2,000 is left as it is: trimmed none, measured once', async () => {
    const p = payloadWith(100);
    const measure = vi.fn(() => Promise.resolve(2000));
    const r = await fitToLink(p, measure, 2000);
    expect(r).toEqual({ payload: p, length: 2000, trimmed: 'none' });
    expect(r.payload).toBe(p);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('cuts to the longest length that makes exactly 2,000, and the cut fallback thought keeps flags 1 + 2', async () => {
    // Measure = 1,950 + thought code points: 100 points start 50 over; a cap of 50 is exactly 2,000, 51 is over.
    const measure = vi.fn((x: SharePayloadV1) => Promise.resolve(1950 + [...x[13][0]![2]].length));
    const r = await fitToLink(payloadWith(100), measure, 2000);
    expect(r).toMatchObject({ length: 2000, trimmed: 'thoughts' });
    expect(r.payload[13]).toEqual([[2, 6, `${'a'.repeat(49)}…`, 3]]);
    expect(measure.mock.calls.length).toBeLessThanOrEqual(2 + Math.ceil(Math.log2(60)));
  });

  it('the fewest chat lines go, longest first; ties go by lower seat index, then list order', async () => {
    const p = toPayload(clone(EXAMPLE));
    p[13] = [];
    // Lengths 30, 50, 50 (seat 2), 50 (seat 1), 10. Measure = 1,900 + total chat code points (190): 90 over.
    p[14] = [
      [2, 1, 'x'.repeat(30)],
      [2, 2, 'y'.repeat(50)],
      [2, null, 'z'.repeat(50)],
      [1, 3, 'w'.repeat(50)],
      [2, 4, 'v'.repeat(10)],
    ];
    const measure = vi.fn((x: SharePayloadV1) => Promise.resolve(1900 + x[14].reduce((n, l) => n + [...l[2]].length, 0)));
    const r = await fitToLink(p, measure, 2000);
    // Two 50-character lines must go (100 >= 90): seat 1's first (lower seat), then the first of seat 2's in order.
    expect(r).toMatchObject({ trimmed: 'botChat', length: 1990 });
    expect(r.payload[14]).toEqual([
      [2, 1, 'x'.repeat(30)],
      [2, null, 'z'.repeat(50)],
      [2, 4, 'v'.repeat(10)],
    ]);
  });

  it('bounded work: 50 long thoughts and 50 chat lines take at most ~2 + log2(200) + log2(50) measures', async () => {
    const p = toPayload(clone(EXAMPLE));
    p[13] = Array.from({ length: 50 }, (_, i): SharePayloadV1[13][number] => [2, i, 'b'.repeat(200), 0]);
    p[14] = Array.from({ length: 50 }, (_, i): SharePayloadV1[14][number] => [2, i, 'c'.repeat(120)]);
    // 1,500 + a tenth of the text: 2,600 as it is, 2,300 with every thought at 40, so 25 chat lines must go.
    const measure = vi.fn((x: SharePayloadV1) => Promise.resolve(1500 + x[13].reduce((n, t) => n + [...t[2]].length, 0) / 10 + x[14].reduce((n, l) => n + l[2].length, 0) / 10));
    const r = await fitToLink(p, measure, 2000);
    expect(r).toMatchObject({ trimmed: 'botChat', length: 2000 });
    expect(r.payload[14]).toHaveLength(25);
    expect(measure.mock.calls.length).toBeLessThanOrEqual(2 + 8 + 1 + 6);
  });
});

/** The part of a link after '#'. */
const fragmentOf = (url: string): string => url.slice(url.indexOf('#') + 1);

describe('encodeShare final (4-2 AC-8): 6 seats, 3 bots, 3 people, 200-character thoughts', () => {
  const BIG = sixWith((k) => words(700 + k, 40).slice(0, 200));

  it('fits by trimming thoughts only; hand data and botMeta are untouched; contents counts what is in the link', async () => {
    const full = toPayload(BIG);
    expect(full[13].every((t) => [...t[2]].length === 200)).toBe(true);
    const r = await encodeShare(BIG, { origin: ORIGIN });
    expect(r).toMatchObject({ trimmed: 'thoughts', overLimit: false });
    expect(r.length).toBeLessThanOrEqual(2000);
    const p = JSON.parse(await inflate(r.url)) as typeof full;
    expect([...p.slice(0, 13), p[14], p[15]]).toEqual([...full.slice(0, 13), full[14], full[15]]);
    expect(r.contents).toEqual({ heroCards: true, botCount: 3, thoughts: 16, botChat: 0, anonymizedHumans: 2 });
  });

  it('SS25-AC1: the decoded link holds no name of a person and no card the sharer did not see', async () => {
    for (const rec of [BIG, SIX, LONG, ARENA, EXAMPLE]) {
      const r = await encodeShare(rec, { origin: ORIGIN });
      const d = await decodeShare(fragmentOf(r.url));
      expect(d.ok).toBe(true);
      if (!d.ok) continue;
      const text = JSON.stringify(d.record);
      for (const s of rec.seats.filter((x) => x.kind !== 'bot')) expect(text, s.name).not.toContain(`"${s.name}"`);
      // Every card in the shared record was in the sharer's own record (own cards, board, showdown, bot reveals).
      const seen = new Set([...(rec.me.holeCards ?? []), ...rec.board, ...rec.showdown.flatMap((x) => x.cards), ...rec.botReveals.flatMap((b) => b.holeCards)]);
      const shared = [...(d.record.me.holeCards ?? []), ...d.record.board, ...d.record.showdown.flatMap((x) => x.cards), ...d.record.botReveals.flatMap((b) => b.holeCards)];
      for (const c of shared) expect(seen.has(c), c).toBe(true);
      // People appear only as Hero / Player A..., and a person's cards only at showdown.
      for (const s of d.record.seats.filter((x) => x.kind !== 'bot')) {
        expect(s.name).toMatch(/^(Hero|Player [A-E])$/);
        if (s.kind === 'human') expect(d.record.showdown.some((x) => x.seat === s.seat) || !text.includes(`"seat":${s.seat},"cards"`)).toBe(true);
      }
    }
  });

  it('same environment, same record, twice: the same URL (and the trimmed one too)', async () => {
    for (const rec of [BIG, sixWith((k) => `ok ${k}`, (k) => words(50 + k, 30).slice(0, 120))]) {
      const a = await encodeShare(rec, { origin: ORIGIN });
      const b = await encodeShare(structuredClone(rec), { origin: ORIGIN });
      expect(b).toEqual(a);
    }
  });

  // Lead R1-L4: names are replaced at the source; the encoder never edits bot text. A bot that quotes a person's
  // chat carries that quote into the link, and SH-01 previews it (4-3, Jonnathan's wording).
  it('bot text that quotes a person goes in word for word, and contents counts exactly the lines carried', async () => {
    const rec = clone(LONG);
    rec.botChat = [
      { seat: 4, actionIndex: 4, text: 'Jun said "I never bluff" — sure, Jun.' },
      { seat: 2, actionIndex: null, text: 'Mina, you are next.' },
    ];
    rec.botReveals[1] = { ...rec.botReveals[1]!, chat: [{ actionIndex: 4, text: rec.botChat[0]!.text }] };
    rec.botReveals[0]!.decisions[0] = { ...rec.botReveals[0]!.decisions[0]!, thought: 'Sora keeps calling; Kai folded twice.' };
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r.contents).toMatchObject({ thoughts: 8, botChat: 2 });
    const d = await decodeShare(fragmentOf(r.url));
    if (!d.ok) throw new Error(d.code);
    expect(d.record.botChat.map((c) => c.text)).toEqual(['Jun said "I never bluff" — sure, Jun.', 'Mina, you are next.']);
    expect(d.record.botReveals[0]!.decisions[0]!.thought).toBe('Sora keeps calling; Kai folded twice.');
    expect(d.record.botChat).toHaveLength(r.contents.botChat);
    expect(d.record.botReveals.flatMap((b) => b.decisions)).toHaveLength(r.contents.thoughts);
  });
});

// 4-2 AC-18 (2-2 re-review O-a): the 2,000 boundary on the real encoder, without a deflate golden. The origin is not
// part of the payload, so its length moves the URL by exactly as much: measure once with a short origin, then
// build an origin (DNS labels of <= 63 characters) that makes the URL exactly 2,000 and 2,001 characters.
describe('encodeShare at exactly 2,000 and 2,001 characters (AC-18)', () => {
  const REC = sixWith((k) => words(800 + k, 12)); // thoughts of ~71 characters: room to trim, link well under 2,000

  /** https://<host> with a host of `n` characters made of labels <= 63 (so new URL() accepts it as is). */
  function originOfLength(n: number): string {
    let h = n - 'https://'.length;
    const labels: string[] = [];
    while (h > 64) {
      labels.push('a'.repeat(63));
      h -= 64;
    }
    if (h === 64) labels.push('a'.repeat(62), 'a');
    else labels.push('a'.repeat(h));
    const origin = `https://${labels.join('.')}`;
    expect(origin.length).toBe(n);
    return origin;
  }

  async function at(total: number) {
    const probe = await encodeShare(REC, { origin: 'https://a.io' });
    const payloadChars = probe.url.length - 'https://a.io/replay#1.'.length;
    const origin = originOfLength(total - payloadChars - '/replay#1.'.length);
    expect(new URL(origin).origin).toBe(origin);
    return { probe, r: await encodeShare(REC, { origin }) };
  }

  it('2,000 characters: fits as it is — overLimit false, trimmed none, the same payload', async () => {
    const { probe, r } = await at(2000);
    expect(r).toMatchObject({ length: 2000, overLimit: false, trimmed: 'none' });
    expect(fragmentOf(r.url)).toBe(fragmentOf(probe.url));
  });

  it('2,001 characters: trimmed (thoughts) back to <= 2,000', async () => {
    const { r } = await at(2001);
    expect(r).toMatchObject({ overLimit: false, trimmed: 'thoughts' });
    expect(r.length).toBeLessThanOrEqual(2000);
    expect(r.url.length).toBe(r.length);
  });
});

// 4-2 AC-15 (SC12, R3 share part): a key in the browser's storage never reaches a link. The encoder reads only the
// record; this pins that for 20 records with fake keys planted where ai/keys keeps them.
describe('no key in any link (SC12, AC-15)', () => {
  const FAKE = 'sk-TEST-share-0123456789abcdefLEAK';

  it('20 records -> url, inflated payload and contents carry no key, no key prefix and no storage key name', async () => {
    localStorage.setItem('cp.byok.v1.openai', JSON.stringify({ key: FAKE }));
    sessionStorage.setItem('cp.byok.v1.anthropic', JSON.stringify({ key: `${FAKE}-session` }));
    try {
      const records = [
        ...Object.values(RECORDS),
        ...Array.from({ length: 7 }, (_, i) => sixWith((k) => words(40 * i + k, 6 + i * 5).slice(0, 200))),
        ...Array.from({ length: 4 }, (_, i) => sixWith((k) => `t${k}`, (k) => words(90 * i + k, 25).slice(0, 120))),
        warWith((k) => words(k, 10), 'last words'),
        warWith((k) => `w${k}`),
      ];
      expect(records).toHaveLength(20);
      for (const rec of records) {
        const r = await encodeShare(rec, { origin: ORIGIN });
        const all = [r.url, await inflate(r.url), JSON.stringify(r.contents), JSON.stringify(r)].join('\n');
        for (const banned of [FAKE, FAKE.slice(8, 24), 'cp.byok', 'sk-TEST']) expect(all, banned).not.toContain(banned);
      }
    } finally {
      localStorage.removeItem('cp.byok.v1.openai');
      sessionStorage.removeItem('cp.byok.v1.anthropic');
    }
  });
});
