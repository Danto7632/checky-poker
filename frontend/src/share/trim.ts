// trim_order (share.link.v1, SS25 rule 7): while the link is over DV15,
//   1. thoughts: cap every thought at one length C (>= 40 code points, the last one '…', thought flag 2), choosing
//      the largest C that fits — so the longest thoughts are shortened first and the rest stay whole;
//   2. bot chat: drop whole lines, longest first (ties: lower seat index, then earlier in the list), as few as fit;
//   3. still over: the link is made anyway and the caller reports overLimit (E-SHR-TOO-LONG).
// Hand data (seats, actions, board, pots, botMeta) is never shortened. `trimmed` names the last stage used.
//
// Each step is a binary search over a monotone knob (the cap, the number of dropped lines), so one link costs at
// most ~2 + log2(200) + log2(lines) compressions whatever the hand: the SH-01 budget is p95 <= 200 ms
// (encode.bench.test.ts). Equal-length thoughts share one cap and are cut together, so no tie order is needed for
// them; deflate makes "fits" only roughly monotone, so a search only ever keeps a value it measured as fitting.
import { F, type SharePayloadV1 } from './payload';

const THOUGHT_MIN = 40;
const TRIMMED = 2;

type Thought = SharePayloadV1[13][number];
type ChatLine = SharePayloadV1[14][number];

export interface Fitted {
  payload: SharePayloadV1;
  length: number;
  trimmed: 'none' | 'thoughts' | 'botChat';
}

/** Largest x in [lo, hi] with ok(x), given ok(lo) holds; ok(x) for x > hi is not asked. */
async function largest(lo: number, hi: number, ok: (x: number) => Promise<boolean>): Promise<number> {
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (await ok(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** `measure` returns the URL length for a payload. Code points throughout, so a surrogate pair is never split. */
export async function fitToLink(payload: SharePayloadV1, measure: (p: SharePayloadV1) => Promise<number>, max: number): Promise<Fitted> {
  const length = await measure(payload);
  if (length <= max) return { payload, length, trimmed: 'none' };

  const original = payload[F.thoughts].map((t) => [...t[2]]);
  const longest = Math.max(THOUGHT_MIN, ...original.map((cp) => cp.length));
  const capped = (cap: number): Thought[] =>
    payload[F.thoughts].map((t, i): Thought => {
      const cp = original[i]!;
      return cp.length <= cap ? [...t] : [t[0], t[1], `${cp.slice(0, cap - 1).join('')}…`, t[3] | TRIMMED];
    });
  const withThoughts = (cap: number): SharePayloadV1 => {
    const p: SharePayloadV1 = [...payload];
    p[F.thoughts] = capped(cap);
    return p;
  };

  const sizes = new Map<number, number>();
  const fitsAt = async (cap: number): Promise<boolean> => {
    const n = await measure(withThoughts(cap));
    sizes.set(cap, n);
    return n <= max;
  };
  if (longest > THOUGHT_MIN && (await fitsAt(THOUGHT_MIN))) {
    const cap = await largest(THOUGHT_MIN, longest - 1, fitsAt);
    return { payload: withThoughts(cap), length: sizes.get(cap)!, trimmed: 'thoughts' };
  }

  // Thoughts at the minimum (or none to shorten) still do not fit: drop bot chat lines, longest first.
  const base = longest > THOUGHT_MIN ? withThoughts(THOUGHT_MIN) : payload;
  const stage: Fitted['trimmed'] = longest > THOUGHT_MIN ? 'thoughts' : 'none';
  const lines = payload[F.botChat];
  if (lines.length === 0) return { payload: base, length: sizes.get(THOUGHT_MIN) ?? length, trimmed: stage };
  const order = lines
    .map((line, i) => ({ i, n: [...line[2]].length, seat: line[0] }))
    .sort((a, b) => b.n - a.n || a.seat - b.seat || a.i - b.i)
    .map((x) => x.i);
  const withoutLines = (k: number): SharePayloadV1 => {
    const gone = new Set(order.slice(0, k));
    const p: SharePayloadV1 = [...base];
    p[F.botChat] = lines.filter((_, i) => !gone.has(i)).map((l): ChatLine => [...l]);
    return p;
  };
  const dropped = new Map<number, number>();
  const fitsWithout = async (k: number): Promise<boolean> => {
    const n = await measure(withoutLines(k));
    dropped.set(k, n);
    return n <= max;
  };
  if (!(await fitsWithout(lines.length))) return { payload: withoutLines(lines.length), length: dropped.get(lines.length)!, trimmed: 'botChat' };
  // Fewest lines that fit: the largest number kept (m - k) that fits, searched the same way as the cap.
  const keep = await largest(0, lines.length - 1, (kept) => fitsWithout(lines.length - kept));
  const k = lines.length - keep;
  return { payload: withoutLines(k), length: dropped.get(k)!, trimmed: 'botChat' };
}
