// Story 5-2 AC-1 (US45 AC3, SS22 rule 5, MS-R4-3, Q-011, T-018): what ai builds and says carries no "GTO" talk and
// no unfounded EV or "mix" frequency. Checked on OUTPUTS, after the builders ran, so a word split or encoded in the
// source to dodge a source scan still shows up here:
//   1. LLM bot prompts: the 40 fixed BotInputs of story 3-2 AC-2, each in en and ja (system + user message).
//   2. Coaching prompts: 10 fixed records, each in en and ja. The one negative instruction to the coach
//      (COACH_FORBIDDEN_TERMS_NOTE, registered with its reason in forbidden-terms-allow.json) must be there exactly
//      once and is taken out before the scan; nothing else may name the words.
//   3. Rule-bot reasons: 200 decisions in each of en and ja, exact and Monte Carlo spots mixed (Monte Carlo ones say
//      "about" / 「約」, exact ones do not — SC4, story 1-2 AC-7).
// Matching is on NFKC text in any case, so full-width "ＧＴＯ" counts. The term list is the shared one
// (packages/analysis/test/fixtures/forbidden-terms-allow.json, the list the analysis source scan uses), plus the G-T-O
// spelling with spaces, dots or hyphens between the letters that the coaching filter also catches. The source-literal
// side of AC-1 (analysis, ai and share product code, the same matching) is packages/analysis/test/verify/gto-free.test.ts.
import { decideRuleBot, metricsAt, type BotInput } from '@checky/analysis';
import type { HandRecordV1 } from '@checky/engine/record';
import type { PlayerView, PlayerViewShape } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { describe, expect, it } from 'vitest';
import { buildInput, fortyInputs, type InputSpec } from '../bot/__tests__/bot-inputs';
import { buildBotPrompt } from '../bot/prompt';
import { REC, war } from '../coach/__tests__/coach-record';
import { myDecisions } from '../coach/coach';
import { buildCoachPrompt, COACH_FORBIDDEN_TERMS_NOTE } from '../coach/prompt';

const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;

const allowFile = import.meta.glob('../../../../packages/analysis/test/fixtures/forbidden-terms-allow.json', { eager: true, import: 'default' });
// An entry exempts one constant (`const`) or one exact literal (`literal`, lead R4-L10); this file reads only `terms` and
// the coaching note's entry.
const ALLOW = Object.values(allowFile)[0] as { terms: string[]; allow: { file: string; reason: string; const?: string; literal?: string }[] };

const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every forbidden term, matched in any case on NFKC text; Latin terms at word starts so "gto" inside a word is not one. */
const FORBIDDEN: readonly RegExp[] = [
  ...ALLOW.terms.map((t) => new RegExp(/^[A-Za-z]/.test(t) ? `\\b${escape(t)}` : escape(t), 'i')),
  /\bg[\s.-]*t[\s.-]*o\b/i,
];
/** An EV figure or the word itself (rule-bot reasons may hold neither), and a "mix" frequency. */
const EV_WORD = /\bEV\b|expected value/i;
const EV_FIGURE = /\bEV\b[^.\n]{0,12}?[+-]?\d|expected value[^.\n]{0,12}?[+-]?\d/i;
const MIX = /\bmix(?:ed|ing|es)?\b|ミックス|混合戦略/i;

/** The forbidden terms found in `text` (empty = clean). */
function hits(text: string): string[] {
  const t = text.normalize('NFKC');
  return FORBIDDEN.filter((re) => re.test(t)).map((re) => re.source);
}

/** Ten fixed coaching records with decisions of mine: the data-model hand, its ja / shared variants, raise wars. */
function tenRecords(): HandRecordV1[] {
  const shared: HandRecordV1 = {
    ...REC,
    id: 'shared:AAAAAAAAAAAAAAAAAAAAAA',
    handId: 'shared:AAAAAAAAAAAAAAAAAAAAAA',
    no: null,
    mode: 'shared',
    seats: REC.seats.map((s) => ({ ...s, name: s.kind === 'me' ? 'Hero' : s.kind === 'human' ? 'Player A' : s.name })),
    shared: { importedAt: '2026-12-22T00:00:00.000Z', anonymized: true },
  };
  return [
    REC,
    { ...REC, id: 'gto-free-ja', lang: 'ja', mode: 'practice' },
    shared,
    { ...REC, id: 'gto-free-sevens', me: { seat: 0, holeCards: ['7c', '7d'] } },
    war(1_000),
    war(2_000, 'House 1'),
    war(5_000),
    war(20_000),
    { ...war(20_000, 'ハウス2'), id: 'coach-war-20000-house' },
    war(49_800),
  ];
}

describe('no GTO, EV or mix talk in what ai builds and says (AC-1)', () => {
  it('LLM bot prompts: 40 fixed BotInputs x en, ja', () => {
    const inputs = fortyInputs(brand).map((b) => b.input);
    expect(inputs).toHaveLength(40);
    const found: string[] = [];
    for (const input of inputs) {
      for (const lang of ['en', 'ja'] as const) {
        for (const m of buildBotPrompt({ ...input, lang })) {
          for (const h of hits(m.content)) found.push(`${input.seat}/${lang}/${m.role}: ${h}`);
          expect(EV_WORD.test(m.content), m.content).toBe(false);
          expect(MIX.test(m.content), m.content).toBe(false);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('coaching prompts: 10 fixed records x en, ja; the registered note is there once and is the only mention', () => {
    expect(ALLOW.allow.find((a) => a.const === 'COACH_FORBIDDEN_TERMS_NOTE')?.file).toBe('frontend/src/ai/coach/prompt.ts');
    expect(hits(COACH_FORBIDDEN_TERMS_NOTE).length).toBeGreaterThan(0); // the note really holds the words it excuses
    const records = tenRecords();
    expect(new Set(records.map((r) => r.id)).size).toBe(10);
    const found: string[] = [];
    for (const rec of records) {
      // Up to 8 decisions each: the template is the same for every count, and the long wars stay fast.
      const decisions = myDecisions(rec)
        .slice(0, 8)
        .map((actionIndex) => ({ actionIndex, metrics: metricsAt(rec, actionIndex, createSeededRng(`gto-free:${rec.id}:${actionIndex}`)) }));
      expect(decisions.length, rec.id).toBeGreaterThan(0);
      for (const lang of ['en', 'ja'] as const) {
        const [system, user] = buildCoachPrompt(rec, decisions, lang);
        expect(system!.content.split(COACH_FORBIDDEN_TERMS_NOTE), rec.id).toHaveLength(2);
        for (const [role, text] of [
          ['system', system!.content.replace(COACH_FORBIDDEN_TERMS_NOTE, '')],
          ['user', user!.content],
        ] as const) {
          for (const h of hits(text)) found.push(`${rec.id}/${lang}/${role}: ${h}`);
          expect(EV_FIGURE.test(text), text).toBe(false);
          expect(MIX.test(text), text).toBe(false);
        }
        expect(EV_WORD.test(user!.content), rec.id).toBe(false);
      }
    }
    expect(found).toEqual([]);
  });

  it('rule-bot reasons: 200 decisions x en, ja, exact and Monte Carlo mixed; estimates say about / 約', () => {
    const streets: InputSpec['street'][] = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'];
    const rng = createSeededRng('5-2-gto-free');
    const methods = { exact: 0, mc: 0 };
    const found: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      const base: BotInput = buildInput(
        {
          seed: `5-2-gto-free-${i}`,
          opponents: 1 + (i % 5),
          street: streets[i % 4]!,
          method: i % 2 === 0 ? 'exact' : 'mc',
          kind: 'practice',
          lang: 'en',
          facing: i % 3 !== 0,
          revealed: false,
          style: (['balanced', 'aggressive', 'tight'] as const)[i % 3]!,
        },
        brand,
      ).input;
      methods[base.metrics.equity.method] += 1;
      for (const lang of ['en', 'ja'] as const) {
        const { reason } = decideRuleBot({ ...base, lang }, rng);
        for (const h of hits(reason)) found.push(`${i}/${lang}: ${h}`);
        expect(EV_WORD.test(reason), reason).toBe(false);
        expect(MIX.test(reason), reason).toBe(false);
        const estimate = base.metrics.equity.method === 'mc';
        expect(lang === 'en' ? /\babout \d/.test(reason) : reason.includes('約'), reason).toBe(estimate);
      }
    }
    expect(found).toEqual([]);
    expect(methods.exact).toBeGreaterThan(50);
    expect(methods.mc).toBeGreaterThan(50);
  });

  it('the detector itself: NFKC, any case, separators — and it passes ordinary poker words', () => {
    for (const bad of ['GTO says fold', 'ＧＴＯ', 'g.t.o. play', 'G T O', 'a solver line', 'Game Theory Optimal', 'ゲーム理論最適な', 'ソルバー', 'optimal strategy']) {
      expect(hits(bad), bad).not.toEqual([]);
    }
    for (const ok of ['Win chance about 39.6% vs 1 random hand — betting.', 'big to call', 'raising to 300', 'toCall', 'ランダムな1つの手札に対する勝率約39.6% — ベット。']) {
      expect(hits(ok), ok).toEqual([]);
    }
  });
});
