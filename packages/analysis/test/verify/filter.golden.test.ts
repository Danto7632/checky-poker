// Story 4-2 AC-5 (SS22 rules 2-4, SS22-AC1, SS22-AC2): filterCoaching against hand-written en and ja goldens
// (fixtures/coaching-golden.{en,ja}.json, >= 30 sentences each). Every sentence must come out as written: wrong
// quantities and GTO talk dropped with their reason (nothing of them reaches the screen — AC1), right quantities and
// numbers that are not quantities kept (no false block — AC2). The "filter golden:" lines record the counts.
// The goldens are run sentence by sentence and again as one paragraph, so sentence splitting is covered too.
import { describe, expect, it } from 'vitest';
import { filterCoaching, type NumberSet } from '../../src/verify/filter';
import { log } from '../helpers/io';

interface Golden {
  lang: 'en' | 'ja';
  allowed: NumberSet;
  sentences: { group: 'A' | 'B' | 'C' | 'D'; expect: 'kept' | 'number' | 'gto'; text: string }[];
}

type Glob = (pattern: string, opts: { eager: true; import: 'default' }) => Record<string, unknown>;
// Vite's static glob reads the JSON fixtures (the analysis tsconfig has no JSON module resolution).
const FILES = (import.meta as unknown as { glob: Glob }).glob('../fixtures/coaching-golden.*.json', { eager: true, import: 'default' });
const en = FILES['../fixtures/coaching-golden.en.json'] as Golden;
const ja = FILES['../fixtures/coaching-golden.ja.json'] as Golden;
const GOLDENS = [en, ja];

describe.each(GOLDENS)('coaching filter golden ($lang)', (g) => {
  it('has >= 30 sentences in all four groups (wrong number, right number, not a quantity, GTO)', () => {
    expect(g.sentences.length).toBeGreaterThanOrEqual(30);
    for (const group of ['A', 'B', 'C', 'D']) expect(g.sentences.filter((s) => s.group === group).length, group).toBeGreaterThanOrEqual(6);
  });

  it('every sentence is kept or dropped with its reason, as written', () => {
    let truePos = 0;
    let falseNeg = 0;
    let falsePos = 0;
    let trueNeg = 0;
    const wrong: string[] = [];
    for (const s of g.sentences) {
      const r = filterCoaching(s.text, g.allowed, g.lang);
      expect(r.sentences, s.text).toHaveLength(1);
      const got = r.sentences[0]!.kept ? 'kept' : r.sentences[0]!.reason!;
      if (s.expect === 'kept') {
        if (got === 'kept') trueNeg += 1;
        else falsePos += 1;
      } else if (got === 'kept') falseNeg += 1;
      else truePos += 1;
      if (got !== s.expect) wrong.push(`${s.text} -> ${got} (want ${s.expect})`);
    }
    log(`filter golden ${g.lang}: sentences=${g.sentences.length} drop-expected=${truePos + falseNeg} caught=${truePos} missed=${falseNeg} | keep-expected=${trueNeg + falsePos} kept=${trueNeg} false-blocks=${falsePos}`);
    expect(wrong).toEqual([]);
  });

  it('the same sentences as one paragraph split back into the same verdicts', () => {
    const joined = g.sentences.map((s) => s.text).join(g.lang === 'ja' ? '' : ' ');
    const r = filterCoaching(joined, g.allowed, g.lang);
    expect(r.sentences.map((s) => s.text)).toEqual(g.sentences.map((s) => s.text));
    expect(r.sentences.map((s) => (s.kept ? 'kept' : s.reason))).toEqual(g.sentences.map((s) => s.expect));
  });
});

describe('hiddenAll and splitting', () => {
  const allowed = en.allowed;
  const good = 'Your equity was 45.3%.';
  const bad = 'Your equity was 60%.';

  it('hiddenAll only when MORE than half of the sentences are dropped', () => {
    expect(filterCoaching([good, good, bad, bad].join(' '), allowed, 'en').hiddenAll).toBe(false); // exactly half
    expect(filterCoaching([good, bad, bad].join(' '), allowed, 'en').hiddenAll).toBe(true);
    expect(filterCoaching([good, good, bad].join(' '), allowed, 'en').hiddenAll).toBe(false);
    expect(filterCoaching('', allowed, 'en')).toEqual({ sentences: [], hiddenAll: false });
  });

  it('splits on . ! ? + space, on 。！？ and on line breaks, never inside a decimal; keeps the original text', () => {
    const r = filterCoaching('Pot odds were 3.7 : 1! Was it close? Yes.\nNext line。次です！最後？', allowed, 'en');
    expect(r.sentences.map((s) => s.text)).toEqual(['Pot odds were 3.7 : 1!', 'Was it close?', 'Yes.', 'Next line。', '次です！', '最後？']);
    // NFKC is only for matching: the full-width sentence comes back unchanged.
    expect(filterCoaching('勝率は４５．３％でした。', allowed, 'ja').sentences).toEqual([{ text: '勝率は４５．３％でした。', kept: true }]);
  });

  it("lang 'ko' reads like English (Korean patterns stay out of analysis)", () => {
    expect(filterCoaching(bad, allowed, 'ko').sentences[0]).toMatchObject({ kept: false, reason: 'number' });
    expect(filterCoaching(good, allowed, 'ko').sentences[0]!.kept).toBe(true);
  });

  it('odds at a sentence end are read; ranges and spaced card ranks are not quantities (fix round M1, m3, m5)', () => {
    const set: NumberSet = { percents: [], chips: [9400], bbs: [], ratios: [3.6666666666666665], sprs: [] };
    const kept = (text: string): boolean => filterCoaching(text, set, 'en').sentences[0]!.kept;
    // Wrong odds right before the full stop or a comma still count (the hyphen form only excludes "5-1.5").
    expect([kept('You were getting 5-1.'), kept('You were getting 4 to 1.'), kept('At 5-1, call.')]).toEqual([false, false, false]);
    expect([kept('You were getting 11 to 3.'), kept('You were getting 3.7-to-1.')]).toEqual([true, true]);
    // a < b is a range, "from a to b" a change: neither is odds.
    expect([kept('Size it 0.5 to 1 pot.'), kept('It went from 9 to 3 players.')]).toEqual([true, true]);
    // k glued to the number is thousands in either case; a spaced capital K is a card.
    expect([kept('You had 9.4k behind.'), kept('You had 9.4K behind.'), kept('You had 8K behind.'), kept('Board 8 K 3.')]).toEqual([true, true, false, true]);
  });

  it('the percentage tolerance is 0.5 points either side (SS22 rule 2)', () => {
    const at = (p: string) => filterCoaching(`Equity ${p}%.`, { percents: [45.3], chips: [], bbs: [], ratios: [], sprs: [] }, 'en').sentences[0]!.kept;
    expect([at('44.8'), at('45.8'), at('44.7'), at('45.9')]).toEqual([true, true, false, false]);
  });
});
