// AC-5 (SC12 groundwork, ADR-0009): the ways a BYOK key could leave its two allowed places (its request header and
// cp.byok.v1.<provider>) are closed.
// - The @/ai export list is pinned (3-2 added createLlmBotDecider, 4-2 coach and computeMetricsAtAsync, R3-L5
//   looksLikeApiKey — a pure shape check that reads no stored key); `keys` has no `get`.
// - Source scan of product files (tests, __tests__ and testing/ excluded — they plant fake cp.byok.v1.* items on
//   purpose, T-009): the cp.byok prefix appears only under ai/keys, the internal getKey only in key-store and the
//   request path, no module outside ai reaches ai/keys, and ai/share hold no console call (lint no-console is the
//   gate for every module; this is a second look at the two that handle keys and share links).
// - Error objects and results: no key and no response body, on every failure path.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDebugLog } from '@/config';
import * as ai from '@/ai';
import { createMockFetch } from '../testing/mock-provider';
import ts from 'typescript';
import { literalText, parseSource } from './source-literals';

const FAKE = 'sk-TEST-exposure-000000000000leak';
const BODY = 'BODY-MARKER-exposure';

const sources = import.meta.glob(['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!../../**/__tests__/**', '!../../**/testing/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;
// Glob keys are relative to this file ('../keys/x.ts', '../../app/y.tsx'); resolve them to 'ai/keys/x.ts' form.
const files = Object.entries(sources).map(([p, text]) => ({ path: new URL(p, 'file:///src/ai/__tests__/').pathname.replace(/^\/src\//, ''), text }));

afterEach(() => {
  vi.unstubAllGlobals();
  ai.keys.wipeAll();
});

/** The ways a file uses the cp.byok prefix in code: 'key literal' (a literal that starts with it), 'storage call'. */
function byokUse(path: string, text: string): string[] {
  const found = new Set<string>();
  const mentions = (n: ts.Node): boolean => (literalText(n) ?? '').includes('cp.byok') || (ts.forEachChild(n, (c) => mentions(c) || undefined) ?? false);
  const visit = (n: ts.Node): void => {
    if (/^\s*cp\.byok/.test(literalText(n) ?? '')) found.add('key literal');
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ['getItem', 'setItem', 'removeItem'].includes(n.expression.name.text) && n.arguments.some(mentions)) {
      found.add('storage call');
    }
    ts.forEachChild(n, visit);
  };
  visit(parseSource(path, text));
  return [...found];
}

describe('@/ai surface', () => {
  it('exports exactly these values; keys is list/set/remove/wipeAll (no get)', () => {
    expect(Object.keys(ai).sort()).toEqual([
      'PROVIDER_HOSTS',
      'coach',
      'computeMetricsAsync',
      'computeMetricsAtAsync',
      'createLlmBotDecider',
      'createMockDecider',
      'keys',
      'looksLikeApiKey',
      'models',
      'prewarmMetrics',
      'testConnection',
    ]);
    expect(Object.keys(ai.keys).sort()).toEqual(['list', 'remove', 'set', 'wipeAll']);
    expect('get' in ai.keys).toBe(false);
    expect('getKey' in ai).toBe(false);
  });
});

describe('source scan (product files)', () => {
  it('found the product sources (the glob is not empty)', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.path === 'ai/keys/key-store.ts')).toBe(true);
    expect(files.some((f) => f.path.endsWith('.test.ts'))).toBe(false);
  });

  // Code only, read through the TypeScript parser (a regex comment-stripper took "ai/keys/**" in a line comment for
  // a block comment and skipped the code after it). A comment that names the storage key (app/settings/
  // DeleteAllDialog.tsx explains the wipe order) reads nothing. Since R4 the privacy notice names the entry for people
  // to read (design-pre R4 §1.2 device table, e.g. 'sessionStorage / localStorage · cp.byok.v1.*' in
  // app/landing/pages.ts), so a mention inside display text is no key access either. What stays forbidden outside
  // ai/keys: a literal that IS the storage key (starts with the prefix — lint byokLiteral's shape, a second look here)
  // and a Web Storage call (getItem / setItem / removeItem) with the prefix in its arguments.
  it('outside ai/keys no literal is a cp.byok storage key and no Web Storage call names one (outside comments)', () => {
    const outside = files.filter((f) => !f.path.startsWith('ai/keys/'));
    expect(outside.filter((f) => byokUse(f.path, f.text).length > 0).map((f) => `${f.path}: ${byokUse(f.path, f.text).join(', ')}`)).toEqual([]);
    // Not vacuous: the key store's own literal is seen.
    const store = files.find((f) => f.path === 'ai/keys/key-store.ts')!;
    expect(byokUse(store.path, store.text)).toContain('key literal');
    // Display text that names the entry passes; a literal that is the key, or a storage call naming it, does not.
    expect(byokUse('x.ts', "const row = ['sessionStorage / localStorage · cp.byok.v1.*', 'k']; // cp.byok.v1.openai")).toEqual([]);
    expect(byokUse('x.ts', "const k = 'cp.byok.v1.openai';")).toEqual(['key literal']);
    expect(byokUse('x.ts', 'const k = `cp.byok.v1.${p}`;')).toEqual(['key literal']);
    expect(byokUse('x.ts', "sessionStorage.removeItem('x.cp.byok.v1.gemini'.slice(2));")).toEqual(['storage call']);
    expect(byokUse('x.tsx', "/* ai/keys/** */ const r = /['\"]/; const k = 'cp.byok.v1.local';")).toEqual(['key literal']);
  });

  // Inside ai only: outside it, no file can reach ai/keys at all (next test + lint boundaries), and an unrelated
  // local name elsewhere (app's "get a key" link variable) is not a key read.
  const inAi = (re: RegExp): string[] => files.filter((f) => f.path.startsWith('ai/') && re.test(f.text)).map((f) => f.path).sort();

  it('getKey (the internal key read) is used only by the key store and the request path', () => {
    expect(inAi(/\bgetKey\b/)).toEqual(['ai/keys/key-store.ts', 'ai/providers/chat.ts']);
  });

  it('keyFingerprint (3-2, D-S15) is read only by the bot decider, which never sees the key itself', () => {
    expect(inAi(/\bkeyFingerprint\b/)).toEqual(['ai/bot/llm-decider.ts', 'ai/keys/key-store.ts']);
  });

  it('nothing outside ai imports ai/keys', () => {
    // A module specifier such as '@/ai/keys/key-store' or '../ai/keys/key-store' (comments may name the folder).
    expect(files.filter((f) => !f.path.startsWith('ai/') && /['"](@\/ai|(\.\.?\/)+ai)\/keys[/'"]/.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it('ai and share product files have no console call', () => {
    expect(files.filter((f) => /^(ai|share)\//.test(f.path) && /\bconsole\s*\./.test(f.text)).map((f) => f.path)).toEqual([]);
  });
});

describe('errors and results carry no key and no body', () => {
  it('every testConnection failure path, and the diagnostics log', async () => {
    sessionStorage.clear();
    ai.keys.set('openai', FAKE, { remember: false });
    const before = getDebugLog().length;
    const steps = [400, 401, 403, 404, 429, 500].map((status) => ({ status, body: { error: { message: `${BODY} ${FAKE}` } } }));
    vi.stubGlobal('fetch', createMockFetch([...steps, { networkError: true }]));
    const results: unknown[] = [];
    for (let i = 0; i < steps.length + 1; i += 1) results.push(await ai.testConnection('openai', 'm'));
    const out = JSON.stringify([results, getDebugLog().slice(before)]);
    expect(out).not.toContain(FAKE);
    expect(out).not.toContain(BODY);
    expect(results.every((r) => typeof r === 'object' && r !== null && Object.keys(r).every((k) => ['ok', 'code', 'hint'].includes(k)))).toBe(true);
  });

  it('thrown errors (bad arguments) do not echo the value', () => {
    let msg = '';
    try {
      ai.keys.set('nope' as never, FAKE, { remember: false });
    } catch (e) {
      msg = `${String(e)} ${JSON.stringify(e)}`;
    }
    expect(msg).toContain('RangeError');
    expect(msg).not.toContain(FAKE);
  });
});
