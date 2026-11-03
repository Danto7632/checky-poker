// AC-10 (I-16 draft, SS25 rules 1-7, US38 AC1/3/4/5/6): encodeShare on the four fixed records. The link is
// inflated here with a test-only decoder (the real decoder is 4-2) and compared field by field with values worked
// out by hand; the data-model example must match the contract string character for character.
import { verifyReplay, type HandRecordV1 } from '@checky/engine/record';
import { base64urlDecode, CheckyError } from '@checky/engine/util';
import { describe, expect, it, vi } from 'vitest';
import { RECORDS, ARENA, EXAMPLE, LONG, SHORT } from './__tests__/records';
import { encodeShare } from './encode';
import { toPayload, type SharePayloadV1 } from './payload';
import { trimThoughts } from './trim';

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
describe('trimming (draft: thoughts only, longest first, at least 40 characters)', () => {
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
    for (let i = 0; i < p[13].length; i += 1) {
      const [seat, at, text, flags] = p[13][i]!;
      const orig = full[13][i]!;
      expect([seat, at]).toEqual([orig[0], orig[1]]);
      if (text === orig[2]) {
        expect(flags).toBe(orig[3]);
        continue;
      }
      expect(flags).toBe(orig[3] | 2); // flag 2 added, flag 1 kept
      expect(text.endsWith('…')).toBe(true);
      expect([...text].length).toBeGreaterThanOrEqual(40);
      expect(orig[2].startsWith(text.slice(0, -1))).toBe(true);
    }
    // The fallback thought was cut and carries both flags; the empty fallback thought (seat 4) is never cut.
    expect(p[13][2]![2]).not.toBe(longText[2]);
    expect(p[13][2]![3]).toBe(3);
    expect(p[13][7]).toEqual([4, 12, '', 1]);
    // Longest first: the two short thoughts (12 and 8 words) were never cut.
    expect(p[13][3]![2]).toBe(longText[3]);
    expect(p[13][5]![2]).toBe(longText[5]);
  });

  it('never splits a surrogate pair when it cuts', async () => {
    const rec = clone(LONG);
    rec.botReveals[0]!.decisions = rec.botReveals[0]!.decisions.map((x, i) => ({ ...x, thought: cards(i + 1, 300 + i * 40) }));
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r.trimmed).toBe('thoughts');
    const p = JSON.parse(await inflate(r.url)) as ReturnType<typeof toPayload>;
    for (const t of p[13]) expect(t[2]).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it('when thoughts at the minimum still do not fit, the link is made and marked overLimit (bot chat trimming is 4-2)', async () => {
    const rec = clone(LONG);
    rec.botReveals[0]!.decisions = rec.botReveals[0]!.decisions.map((x, i) => ({ ...x, thought: words(10 + i, 60) }));
    rec.botChat = Array.from({ length: 40 }, (_, i) => ({ seat: 4, actionIndex: 4, text: words(100 + i, 18).slice(0, 120) }));
    const r = await encodeShare(rec, { origin: ORIGIN });
    expect(r).toMatchObject({ trimmed: 'thoughts', overLimit: true });
    expect(r.length).toBeGreaterThan(2000);
    const p = JSON.parse(await inflate(r.url)) as ReturnType<typeof toPayload>;
    expect(p[14]).toHaveLength(40); // bot chat is not shortened by the draft
    for (const t of p[13].slice(0, 6)) expect([...t[2]].length).toBe(40);
  });
});

// DV15 is "<= 2,000": a link of exactly 2,000 fits. trimThoughts is driven with a fake measure so the length is
// exact; encodeShare's own overLimit boundary needs a deflated fixture of exactly 2,000 and is 4-2's golden.
describe('trimThoughts at the 2,000 limit', () => {
  /** The EXAMPLE payload with one fallback thought of `n` code points. */
  function payloadWith(n: number): SharePayloadV1 {
    const p = toPayload(clone(EXAMPLE));
    p[13] = [[2, 6, 'a'.repeat(n), 1]];
    return p;
  }

  it('a link measured at exactly 2,000 is left as it is: trimmed none, measured once', async () => {
    const p = payloadWith(100);
    const measure = vi.fn(() => Promise.resolve(2000));
    const r = await trimThoughts(p, measure, 2000);
    expect(r).toEqual({ payload: p, length: 2000, trimmed: 'none' });
    expect(r.payload).toBe(p);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it('stops cutting as soon as the link is exactly 2,000, and the cut fallback thought keeps flags 1 + 2', async () => {
    // Measure = 1,950 + thought code points, so 100 points start 50 over. Steps of ceil(excess / 4) points go
    // 100 -> 87 -> 77 -> 70 -> 65 -> 61 -> 58 -> 56 -> 54 -> 53 -> 52 -> 51 -> 50, where the length is 2,000.
    const measure = vi.fn((x: SharePayloadV1) => Promise.resolve(1950 + [...x[13][0]![2]].length));
    const r = await trimThoughts(payloadWith(100), measure, 2000);
    expect(r).toMatchObject({ length: 2000, trimmed: 'thoughts' });
    expect(r.payload[13]).toEqual([[2, 6, `${'a'.repeat(49)}…`, 3]]);
    expect(measure).toHaveBeenCalledTimes(13);
  });
});
