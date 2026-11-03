// trim_order step 1 (share.link.v1): while the link is too long, shorten the longest bot thought, keeping at least
// 40 characters ending in '…', and mark it (thought flag 2). Hand data is never shortened.
// ponytail: draft — thoughts only; bot chat (trim_order step 2) and the SH-01 200 ms budget are 4-2's. Until then
// a link that bot-chat trimming would have fitted comes back overLimit.
import { F, type SharePayloadV1 } from './payload';

const THOUGHT_MIN = 40;
const TRIMMED = 2;

/**
 * `measure` returns the URL length for a payload. Each step removes about a quarter of the current excess (in URL
 * characters) from the longest thought: one character can take up to ~5 URL characters (4 UTF-8 bytes, base64),
 * so a larger step could cut far more than needed from a ja thought. Counts are code points, so a surrogate
 * pair is never split.
 */
export async function trimThoughts(
  payload: SharePayloadV1,
  measure: (p: SharePayloadV1) => Promise<number>,
  max: number,
): Promise<{ payload: SharePayloadV1; length: number; trimmed: 'none' | 'thoughts' }> {
  let length = await measure(payload);
  if (length <= max) return { payload, length, trimmed: 'none' };
  const original = payload[F.thoughts].map((t) => [...t[2]]);
  const kept = original.map((cp) => cp.length);
  const thoughts = payload[F.thoughts].map((t): SharePayloadV1[13][number] => [...t]);
  let p: SharePayloadV1 = payload;
  let trimmed = false;
  while (length > max) {
    let at = -1;
    for (let i = 0; i < kept.length; i += 1) if (kept[i]! > THOUGHT_MIN && (at < 0 || kept[i]! > kept[at]!)) at = i;
    if (at < 0) break; // every thought is at the minimum: the link stays over the limit
    const cut = Math.max(1, Math.ceil((length - max) / 4));
    kept[at] = Math.max(THOUGHT_MIN, kept[at]! - cut);
    const t = thoughts[at]!;
    thoughts[at] = [t[0], t[1], `${original[at]!.slice(0, kept[at]! - 1).join('')}…`, t[3] | TRIMMED];
    trimmed = true;
    p = [...payload];
    p[F.thoughts] = thoughts.map((x): SharePayloadV1[13][number] => [...x]);
    length = await measure(p);
  }
  return { payload: p, length, trimmed: trimmed ? 'thoughts' : 'none' };
}
