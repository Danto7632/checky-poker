// Story 4-2 AC-13 (US45 AC3, SS22 rule 4): what this story makes say no "GTO" and no EV number.
// 1. Rule-bot sentences (the reason text every rule bot shows): 3,000 random inputs in en, ja and ko.
// 2. Product source of analysis, ai and share (string, template and regex literals; comments stripped; NFKC, so a
//    full-width spelling counts; any case, a Latin word only at a word start — the output check's matching): the
//    forbidden words of fixtures/forbidden-terms-allow.json appear only where that list allows them (the detection
//    list, the coaching prompt's negative instruction, the exact reason value 'gto'), so no other string can carry them
//    to a person or a model (Q-011). Every allow entry must give its reason (story 5-2 AC-1, lead R4-L10).
// The coaching path itself is covered by filter.golden.test.ts (GTO sentences dropped) and ai/coach/coach.test.ts; the
// prompt and rule-bot outputs in en and ja by frontend/src/ai/__tests__/gto-free.test.ts (story 5-2 AC-1).
import { createSeededRng } from '@checky/engine/util';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { decideRuleBot } from '../../src/bot/rule-bot';
import { mentionsGto } from '../../src/verify/gto';
import { randomInput } from '../helpers/random-input';

type RawGlob = (pattern: string[], opts: { eager: true; query: '?raw'; import: 'default' }) => Record<string, string>;
const SOURCES = (import.meta as unknown as { glob: RawGlob }).glob(
  [
    '../../src/**/*.ts',
    '../../../../frontend/src/ai/**/*.ts',
    '!../../../../frontend/src/ai/**/*.test.ts',
    '!../../../../frontend/src/ai/**/__tests__/**',
    '!../../../../frontend/src/ai/testing/**',
    '../../../../frontend/src/share/**/*.ts',
    '!../../../../frontend/src/share/**/*.test.ts',
    '!../../../../frontend/src/share/**/__tests__/**',
  ],
  {
    eager: true,
    query: '?raw',
    import: 'default',
  },
);
type JsonGlob = (pattern: string, opts: { eager: true; import: 'default' }) => Record<string, unknown>;
/** An allow entry exempts either one constant's literals (`const`) or every literal of the file that is exactly `literal`. */
type AllowEntry = { file: string; reason: string } & ({ const: string } | { literal: string });
const allow = (import.meta as unknown as { glob: JsonGlob }).glob('../fixtures/forbidden-terms-allow.json', { eager: true, import: 'default' })['../fixtures/forbidden-terms-allow.json'] as {
  terms: string[];
  allow: AllowEntry[];
};
const EV = /\bEV\b|expected value/i;

const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Every forbidden term in any case; a Latin one only at a word start, so "Gto" and "gto-approved" count but the "Gto"
 * inside a word such as mentionsGto does not. The same matching as FORBIDDEN in frontend/src/ai/__tests__/gto-free.test.ts
 * (lead R4-L10; written twice because analysis tests may not import frontend files).
 */
const TERMS: readonly RegExp[] = allow.terms.map((t) => new RegExp(/^[A-Za-z]/.test(t) ? `\\b${escape(t)}` : escape(t), 'i'));

/**
 * The string, template and regular-expression literals of a file — the only text that can reach a person or a model
 * (identifiers such as mentionsGto are code) — read by the TypeScript parser, so comments are not tokens and nothing
 * after one is skipped (a regex comment-stripper took "ai/keys/**" in a line comment for a block comment and dropped
 * the code after it — story 5-2 R4). Import and export declarations are left out: their module paths ("./gto") are
 * resolved by the bundler and reach no one. `skip` = constants whose literals are left out and `exact` = literals left
 * out when they are exactly that text (the allow list); `only` = read just that constant's literals.
 */
function literals(path: string, src: string, opts: { skip?: readonly string[]; exact?: readonly string[]; only?: string } = {}): string {
  const out: string[] = [];
  const visit = (n: ts.Node, inside: boolean): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    let here = inside;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      if (opts.skip?.includes(n.name.text)) return;
      if (n.name.text === opts.only) here = true;
    }
    const take = opts.only === undefined || here;
    if (take && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))) {
      if (!opts.exact?.includes(n.text)) out.push(n.text);
    } else if (take && ts.isRegularExpressionLiteral(n)) out.push(n.text);
    ts.forEachChild(n, (c) => visit(c, here));
  };
  visit(ts.createSourceFile(path, src, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS), false);
  return out.join('\n');
}

/** `path: term` for each forbidden term in the literals of `files` outside the allow list (empty = clean). */
function scan(files: readonly { path: string; src: string }[]): string[] {
  const hits: string[] = [];
  for (const { path, src } of files) {
    const mine = allow.allow.filter((x) => x.file === path);
    const skip = mine.flatMap((x) => ('const' in x ? [x.const] : []));
    const exact = mine.flatMap((x) => ('literal' in x ? [x.literal] : []));
    const text = literals(path, src, { skip, exact }).normalize('NFKC');
    for (const t of TERMS) if (t.test(text)) hits.push(`${path}: ${t.source}`);
  }
  return hits;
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

  it('forbidden words appear in product source only where the allow list lets them (a listed constant or exact literal)', () => {
    const files = Object.entries(SOURCES).map(([p, src]) => ({ path: p.replace(/^(\.\.\/)+/, '').replace(/^src\//, 'packages/analysis/src/'), src }));
    expect(files.length).toBeGreaterThan(30);
    expect(files.some((f) => f.path.startsWith('frontend/src/ai/coach/'))).toBe(true);
    expect(files.some((f) => f.path === 'frontend/src/share/payload.ts')).toBe(true);
    expect(scan(files)).toEqual([]);
    // Every allow entry names a real file and a constant, or an exact literal, that is really there and really holds
    // a term (no stale exemption), and says why.
    for (const a of allow.allow) {
      const what = 'const' in a ? a.const : `'${a.literal}'`;
      expect(a.reason.trim().length, `${a.file} ${what}: reason`).toBeGreaterThan(20);
      const file = files.find((f) => f.path === a.file);
      expect(file, a.file).toBeDefined();
      const held = 'const' in a ? literals(a.file, file!.src, { only: a.const }) : a.literal;
      if (!('const' in a)) expect(literals(a.file, file!.src).split('\n'), `${a.file} ${what}: present`).toContain(a.literal);
      expect(TERMS.some((t) => t.test(held.normalize('NFKC'))), `${a.file} ${what}: holds a term`).toBe(true);
    }
  });

  // Lead R4-L10 (Thomas 5-2 m-1): before R4 close a term with capitals matched only as written, so a product literal
  // "Gto" or "gto-approved" passed. Each probe is one file the scan reads; the paths are real product files.
  it('the source scan ignores case, matches Latin words at a word start, and allows only the exact listed literal', () => {
    const demo = 'frontend/src/share/demo.ts';
    const filter = 'packages/analysis/src/verify/filter.ts';
    const probe = (path: string, src: string): string[] => scan([{ path, src }]);
    expect(probe(demo, "throw new Error('loadDemo: GTO language');")).toEqual([`${demo}: \\bGTO`]); // control
    expect(probe(demo, "throw new Error('loadDemo: Gto language');")).toEqual([`${demo}: \\bGTO`]);
    expect(probe(demo, "throw new Error('loadDemo: gto-approved language');")).toEqual([`${demo}: \\bGTO`]);
    expect(probe(demo, "const s = 'Ｇｔｏ';")).toEqual([`${demo}: \\bGTO`]); // full width, after NFKC
    expect(probe(demo, "const s = 'Optimal play';")).toEqual([`${demo}: \\boptimal`]);
    expect(probe(demo, "const s = 'mentionsGto';")).toEqual([]); // inside a word: a code name, not a word
    // The reason value 'gto' is allowed exactly, in filter.ts only (its type and its value).
    expect(probe(filter, "type R = 'number' | 'gto'; const r: R = 'gto';")).toEqual([]);
    expect(probe(filter, "const r = 'Gto';")).toEqual([`${filter}: \\bGTO`]);
    expect(probe(filter, "const r = 'gto-approved';")).toEqual([`${filter}: \\bGTO`]);
    expect(probe(demo, "const r = 'gto';")).toEqual([`${demo}: \\bGTO`]); // not exempt in any other file
    // Module paths are not text, and leaving the import out does not hide the file's other literals.
    expect(probe(filter, "import { mentionsGto } from './gto';\nexport { mentionsGto } from './gto';")).toEqual([]);
    expect(probe(filter, "import { mentionsGto } from './gto';\nconst s = 'no GTO here';")).toEqual([`${filter}: \\bGTO`]);
  });
});
