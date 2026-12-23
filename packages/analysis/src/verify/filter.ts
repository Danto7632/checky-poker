// filterCoaching (A-ANL-VERIFY, SS22 rules 2-4, SS22-AC1/AC2): checks an LLM coaching text sentence by sentence
// against the numbers the coach was given. A sentence is dropped (kept:false) when it
//   - talks "GTO" / solver / optimal strategy (reason 'gto'), or
//   - quotes a quantity that is not one of the allowed numbers (reason 'number'): a percentage more than 0.5 points
//     from every allowed one (SS22 rule 2), or a chip amount, big-blind count, ratio or SPR that matches no allowed
//     one (chips exactly — "1.2k" at the precision it is written —, the rest after rounding to one decimal).
// Numbers that are not quantities (cards, "3-bet", hand numbers, player counts) are never checked, so they cannot
// cause a false block (SS22-AC2). hiddenAll = more than half of the sentences were dropped (the coach then answers
// E-COACH-MOSTLY-FILTERED instead of showing the rest).
//
// Sentences: split after . ! ? followed by white space, after 。！？, and at line breaks — one splitter for both
// languages (a decimal point never has a space after it). Matching runs on NFKC text, so full-width digits, "％"
// and "ＧＴＯ" read as ASCII; the returned text is the original sentence.
import type { Lang } from '@checky/engine/protocol';
import { mentionsGto } from './gto';
import { RULES_EN, type NumberRule, type Quantity } from './numbers-en';
import { RULES_JA } from './numbers-ja';

/** The numbers a coaching text may quote: what the coach put in its prompt. */
export interface NumberSet {
  /** Percentages, 0..100 (equity, required equity, the ± of an estimate). */
  readonly percents: readonly number[];
  /** Chip amounts. */
  readonly chips: readonly number[];
  /** Amounts in big blinds. */
  readonly bbs: readonly number[];
  /** Pot odds P : C as P / C. */
  readonly ratios: readonly number[];
  readonly sprs: readonly number[];
}

export interface CoachingSentence {
  text: string;
  kept: boolean;
  /**
   * A machine value, never shown or sent (coach() keeps only the kept text and a count). 'gto' is the one exact literal
   * the source scan allows (test/fixtures/forbidden-terms-allow.json, lead R4-L10).
   */
  reason?: 'number' | 'gto';
}

export interface CoachingFilterResult {
  sentences: CoachingSentence[];
  hiddenAll: boolean;
}

/** SS22 rule 2: a quoted percentage passes within 0.5 points of an allowed one. */
const PERCENT_TOLERANCE = 0.5;

// ponytail: a rule-based splitter, so an abbreviation followed by a space ("e.g. ", "vs. ") ends a sentence early —
// that only narrows what one bad number drops; switch to Intl.Segmenter('sentence') if real coaching replies show
// half-sentences dropped this way (its output differs by engine, so the goldens would need a per-engine check).
const SPLIT = /(?<=[.!?])\s+|(?<=[。！？])|\n+/u;
const round1 = (x: number): number => Math.round(x * 10) / 10;

/** Every quantity in one NFKC sentence; each match is masked so a later rule cannot read it again. */
export function quantities(text: string, rules: readonly NumberRule[]): Quantity[] {
  let rest = text;
  const out: Quantity[] = [];
  for (const { re, read } of rules) {
    let masked = rest;
    for (const m of rest.matchAll(re)) {
      const q = read(m);
      if (q === null) continue;
      out.push(q);
      masked = masked.slice(0, m.index) + ' '.repeat(m[0].length) + masked.slice(m.index + m[0].length);
    }
    rest = masked;
  }
  return out;
}

function allowed(q: Quantity, set: NumberSet): boolean {
  switch (q.kind) {
    case 'percent':
      return set.percents.some((p) => Math.abs(p - q.value) <= PERCENT_TOLERANCE + 1e-9);
    case 'chips':
      return set.chips.includes(q.value);
    case 'chipsK':
      return set.chips.some((c) => Number((c / 1000).toFixed(q.decimals ?? 0)) === q.value);
    case 'bb':
      return set.bbs.some((b) => round1(b) === round1(q.value));
    case 'ratio':
      return set.ratios.some((r) => round1(r) === round1(q.value));
    case 'spr':
      return set.sprs.some((s) => round1(s) === round1(q.value));
  }
}

export function filterCoaching(text: string, allowedNumbers: NumberSet, lang: Lang): CoachingFilterResult {
  const rules = lang === 'ja' ? RULES_JA : RULES_EN;
  const sentences = text
    .split(SPLIT)
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map((s): CoachingSentence => {
      const norm = s.normalize('NFKC');
      if (mentionsGto(norm)) return { text: s, kept: false, reason: 'gto' };
      if (quantities(norm, rules).some((q) => !allowed(q, allowedNumbers))) return { text: s, kept: false, reason: 'number' };
      return { text: s, kept: true };
    });
  const dropped = sentences.filter((s) => !s.kept).length;
  return { sentences, hiddenAll: dropped * 2 > sentences.length };
}
