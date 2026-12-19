// Quantities in English coaching text (SS22 rules 2-3): the numbers a coach could get wrong — percentages, big
// blinds, ratios, SPR and chip amounts. Numbers without such a unit are not quantities and are never checked:
// card ranks ("pair of 9s"), "3-bet", "Hand #12", counts ("3 players"), ordinals. Text arrives NFKC-normalised
// (full-width digits, "％" and "：" are ASCII by then); the thousands commas are read here.
//
// Rules run in order and each match is masked before the next rule, so "1,200 chips" is one chip amount, not also
// a bare number. lang 'ko' uses these rules too (Korean patterns stay out of analysis, M17S-24).
//
// Spellings: a unit may follow the number directly, after spaces or after a hyphen ("47BBs", "47 BBs", "47-BB",
// "72-percent", "a 300-chip bet"). The plural "BBs" counts: it is how English poker text writes big blinds.
export type QuantityKind = 'percent' | 'bb' | 'ratio' | 'spr' | 'chips' | 'chipsK';

export interface Quantity {
  kind: QuantityKind;
  value: number;
  /** chipsK only: decimals written after the number ("1.2k" -> 1). */
  decimals?: number;
}

export interface NumberRule {
  re: RegExp;
  /** null: the match is not a quantity after all (a range such as "2 to 3"); its numbers stay for later rules. */
  read(m: RegExpExecArray): Quantity | null;
}

/**
 * One number, optionally with thousands commas, not glued on its left to a Latin letter or digit, '#', '.' or ','
 * ("UTG2", "#12", the tail of "1,200" or "4.2"). Japanese text puts kana and kanji right before numbers (約52%), so
 * only Latin letters count as glue.
 */
export const NUM = String.raw`(?<![A-Za-z0-9_#.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
/** A number written with thousands commas (a chip amount even without the word "chips"). */
export const SEPARATED = String.raw`(?<![A-Za-z0-9_#.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?)(?![\d,])`;

export const num = (s: string): number => Number(s.replace(/,/g, ''));
const decimalsOf = (s: string): number => (s.includes('.') ? s.length - s.indexOf('.') - 1 : 0);
const rule = (source: string, flags: string, read: NumberRule['read']): NumberRule => ({ re: new RegExp(source, `${flags}g`), read });

/**
 * "a to b" (also "5-to-1"). Odds are written larger number first ("4 to 1", "7 to 2") and pot odds in this product
 * are always >= 1 (the pot already holds the bet being called), so a < b is a range ("bet 2 to 3 times the big
 * blind", "0.5 to 1 pot") and is no quantity. "from 300 to 1,200" is a change, not odds, whatever the order.
 */
// ponytail: odds written smaller number first ("1 to 3" for call : pot) are read as a range and pass unchecked; read
// them as call : pot if a real-key coaching sample writes odds that way.
function oddsOrRange(m: RegExpExecArray): Quantity | null {
  const a = num(m[1]!);
  const b = num(m[2]!);
  return a < b ? null : { kind: 'ratio', value: a / b };
}

export const RULES_EN: readonly NumberRule[] = [
  rule(String.raw`${NUM}[\s-]*(?:%|percent\b|per[\s-]?cent\b)`, 'iu', (m) => ({ kind: 'percent', value: num(m[1]!) })),
  rule(String.raw`${NUM}[\s-]*(?:bbs?\b|big[\s-]+blinds?\b)`, 'iu', (m) => ({ kind: 'bb', value: num(m[1]!) })),
  rule(String.raw`\bSPR\b(?:\s*(?:of|is|was|at|around|about|near|roughly|only|=|:|~|≈))*\s*${NUM}`, 'iu', (m) => ({ kind: 'spr', value: num(m[1]!) })),
  rule(String.raw`${NUM}[\s-]*SPR\b`, 'iu', (m) => ({ kind: 'spr', value: num(m[1]!) })),
  rule(String.raw`${NUM}\s*:\s*${NUM}`, 'u', (m) => ({ kind: 'ratio', value: num(m[1]!) / num(m[2]!) })),
  rule(String.raw`(?<!\bfrom\s+)${NUM}[\s-]+to[\s-]+${NUM}`, 'iu', oddsOrRange),
  // "5-1" is odds only with 1 after the hyphen: "7-2" and "K-7-2" are cards, and no card rank is written "1".
  rule(String.raw`${NUM}-1(?!\d|[.,]\d)`, 'u', (m) => ({ kind: 'ratio', value: num(m[1]!) })),
  // "1.2k" / "10K": k right after the number, or a lower-case k after one space. "9 K 2" is three cards.
  rule(String.raw`${NUM}(?:[kK]|\sk)\b`, 'u', (m) => ({ kind: 'chipsK', value: num(m[1]!), decimals: decimalsOf(m[1]!) })),
  rule(String.raw`${NUM}[\s-]*chips?\b`, 'iu', (m) => ({ kind: 'chips', value: num(m[1]!) })),
  // A hand number written with commas ("Hand 1,234", "hand #1,234") is a label, not chips.
  rule(String.raw`(?<!\bhands?\s*#?\s*)${SEPARATED}`, 'iu', (m) => ({ kind: 'chips', value: num(m[1]!) })),
];
