// Story 4-2 AC-13 (US45 AC3, SS22 rule 4): what this story makes say no "GTO" and no EV number.
// 1. Rule-bot sentences (the reason text every rule bot shows): 3,000 random inputs in en, ja and ko.
// 2. Product source of analysis and ai (string, template and regex literals; comments stripped): the forbidden words
//    of fixtures/forbidden-terms-allow.json appear only inside the constants listed there (the detection list and the coaching prompt's negative
//    instruction), so no other string can carry them to a person or a model (Q-011).
// The coaching path itself is covered by filter.golden.test.ts (GTO sentences dropped) and ai/coach/coach.test.ts.
import { createSeededRng } from '@checky/engine/util';
import { describe, expect, it } from 'vitest';
import { decideRuleBot } from '../../src/bot/rule-bot';
import { mentionsGto } from '../../src/verify/gto';
import { randomInput } from '../helpers/random-input';

type RawGlob = (pattern: string[], opts: { eager: true; query: '?raw'; import: 'default' }) => Record<string, string>;
const SOURCES = (import.meta as unknown as { glob: RawGlob }).glob(['../../src/**/*.ts', '../../../../frontend/src/ai/**/*.ts', '!../../../../frontend/src/ai/**/*.test.ts', '!../../../../frontend/src/ai/**/__tests__/**', '!../../../../frontend/src/ai/testing/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
});
type JsonGlob = (pattern: string, opts: { eager: true; import: 'default' }) => Record<string, unknown>;
const allow = (import.meta as unknown as { glob: JsonGlob }).glob('../fixtures/forbidden-terms-allow.json', { eager: true, import: 'default' })['../fixtures/forbidden-terms-allow.json'] as {
  terms: string[];
  allow: { file: string; const: string; reason: string }[];
};
const EV = /\bEV\b|expected value/i;

/** Source without comments (line and block). */
const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
/**
 * The string, template and regular-expression literals of comment-free code: the only text that can reach a person
 * or a model (identifiers such as mentionsGto or the reason value's type are code). A division can read as a
 * regex here; that only scans a little more text.
 */
const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|\/(?![*/])(?:[^/\\\n]|\\.)+\/[dgimsuyv]*/g;
const literals = (code: string): string => (code.match(LITERAL) ?? []).join('\n');

/** The text of `const NAME ... ;` (to the first line that ends the statement) in a source file. */
function constBody(src: string, name: string): string {
  const at = src.indexOf(`export const ${name}`);
  if (at < 0) throw new Error(`gto-free: no "export const ${name}"`);
  const end = src.indexOf('];', at) >= 0 && src.indexOf('];', at) < src.indexOf(';\n', at) + 2 ? src.indexOf('];', at) + 2 : src.indexOf(';\n', at) + 1;
  return src.slice(at, end);
}

describe('no GTO, no EV in what 4-2 makes say (AC-13)', () => {
  it('rule-bot reasons over 3,000 random inputs (en, ja, ko)', () => {
    const r = createSeededRng('gto-free');
    const langs = new Set<string>();
    for (let i = 0; i < 3000; i += 1) {
      const input = randomInput(r);
      langs.add(input.lang);
      const { reason } = decideRuleBot(input, r);
      const text = reason.normalize('NFKC');
      expect(mentionsGto(text), reason).toBe(false);
      expect(EV.test(text), reason).toBe(false);
    }
    expect(langs).toEqual(new Set(['en', 'ja', 'ko']));
  });

  it('forbidden words appear in product source only inside the allow-listed constants', () => {
    const files = Object.entries(SOURCES).map(([p, src]) => ({ path: p.replace(/^(\.\.\/)+/, '').replace(/^src\//, 'packages/analysis/src/'), src }));
    expect(files.length).toBeGreaterThan(30);
    expect(files.some((f) => f.path.startsWith('frontend/src/ai/coach/'))).toBe(true);
    // A term written with capitals ("GTO") matches as written, so code names like mentionsGto or the reason value
    // 'gto' are not words shown to anyone; a lower-case term ("solver") matches in any case.
    const terms = allow.terms.map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), /[A-Z]/.test(t) ? '' : 'i'));
    const hits: string[] = [];
    for (const { path, src } of files) {
      let code = stripComments(src);
      for (const a of allow.allow.filter((x) => x.file === path)) code = code.replace(constBody(code, a.const), '');
      const text = literals(code);
      for (const t of terms) if (t.test(text)) hits.push(`${path}: ${t.source}`);
    }
    expect(hits).toEqual([]);
    // Every allow entry names a real file and constant that really holds a term (no stale exemption).
    for (const a of allow.allow) {
      const file = files.find((f) => f.path === a.file);
      expect(file, a.file).toBeDefined();
      expect(terms.some((t) => t.test(literals(constBody(stripComments(file!.src), a.const)))), a.const).toBe(true);
    }
  });
});
