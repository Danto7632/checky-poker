// SC12 fake-key harness, ai module level (story 3-2 AC-8, SS18-AC1, ADR-0009 verification; MS-R2-2 R2 share; story
// 4-2 AC-15 adds 10 coaching requests — the share links' part is share/encode.test.ts, as share cannot import ai —
// W6 the E2E network/file/URL/storage/console sweep).
//
// The story's fake key sk-TEST-0123456789abcdef is registered for all four providers, once with "remember" off and
// once on. Then: a connection test per provider, 50 bot decisions mixing success, 401, 403, 429, 5xx, network and
// unparsable replies (bots get blocked on the way, as in a real room), a key replacement, a deletion, 10 coaching
// requests over every provider (success, 401, 5xx, unreadable, and one with the deleted key), and wipeAll.
// The key may exist in exactly two places: the designated header of a request to that provider's own host, and
// cp.byok.v1.<provider> in the chosen storage area. Everything else is searched for it (and for its distinctive
// middle, to catch a cut copy): request URLs, bodies and other headers, results, decisions, usage, events, error
// objects (string, JSON, stack), the diagnostics ring buffer, every console method, Web Storage and cookies after
// deletion. A second pass gives each provider its own key to prove no key reaches another provider's host.
import type { BotInput, DeciderEvent } from '@checky/analysis';
import { getDebugLog } from '@/config';
import type { PlayerView, PlayerViewShape, ProviderId } from '@checky/engine/protocol';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { literalsOf } from './source-literals';
import { coach, createLlmBotDecider, keys, testConnection } from '@/ai';
import { buildInput, GOOD_REPLY } from '../bot/__tests__/bot-inputs';
import { REC } from '../coach/__tests__/coach-record';
import { createMockFetch, type MockFetch, type MockFetchStep } from '../testing/mock-provider';

const FAKE = 'sk-TEST-0123456789abcdef';
const MIDDLE = '0123456789abcdef';
const REPLACED = 'sk-TEST-replaced-key-fedcba98';
const PROVIDERS: readonly ProviderId[] = ['openai', 'anthropic', 'gemini', 'local'];
const ORIGIN: Record<ProviderId, string> = {
  openai: 'https://api.openai.com/',
  anthropic: 'https://api.anthropic.com/',
  gemini: 'https://generativelanguage.googleapis.com/',
  local: 'http://localhost:11434/',
};
/** The one header that may carry the key, and its exact value. */
const keyHeader = (p: ProviderId, key: string): [string, string] => (p === 'anthropic' ? ['x-api-key', key] : ['authorization', `Bearer ${key}`]);
const providerOf = (url: string): ProviderId | undefined => PROVIDERS.find((p) => url.startsWith(ORIGIN[p]));

const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;
const ANTHROPIC_WORKSPACE = { type: 'error', error: { type: 'invalid_request_error', message: 'needs anthropic-workspace-id' } };
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table', 'group', 'groupCollapsed', 'assert', 'count', 'time', 'timeLog'] as const;

let consoleSpies: MockInstance[] = [];
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  consoleSpies = CONSOLE_METHODS.filter((m) => typeof console[m] === 'function').map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  for (const s of consoleSpies) s.mockRestore();
  vi.unstubAllGlobals();
  keys.wipeAll();
});

/** Response mix for the 50 decisions (both reply shapes in one body so any provider can read it). */
function decisionSteps(n: number): MockFetchStep[] {
  const kinds = ['ok', '401', '403', '429', '503', 'net', 'parse', 'ok', 'ws400', '500'] as const;
  return Array.from({ length: n }, (_, i): MockFetchStep => {
    const k = kinds[i % kinds.length]!;
    if (k === 'ok') {
      return { body: { choices: [{ message: { content: GOOD_REPLY } }], content: [{ type: 'text', text: GOOD_REPLY }], usage: { prompt_tokens: 5, completion_tokens: 2 } } };
    }
    if (k === 'net') return { networkError: true };
    if (k === 'parse') return { body: { choices: [{ message: { content: 'no decision here' } }] } };
    if (k === 'ws400') return { status: 400, body: ANTHROPIC_WORKSPACE };
    return { status: Number(k), body: { error: { message: 'error body text' } } };
  });
}

/** Coaching replies (both reply shapes in one body), each answering with one item for the river fold. */
function coachSteps(): MockFetchStep[] {
  const items = JSON.stringify({ items: [{ actionIndex: 12, text: 'Folding there was fine.' }] });
  const ok: MockFetchStep = { body: { choices: [{ message: { content: items } }], content: [{ type: 'text', text: items }] } };
  return [ok, { status: 401, body: { error: { message: 'error body text' } } }, ok, { status: 503, body: { error: { message: 'error body text' } } }, { body: { choices: [{ message: { content: 'not json' } }] } }, ok, ok, ok, ok, ok];
}

interface Run {
  f: MockFetch;
  /** Every request of the run: the table phase (f) and the coaching phase. */
  calls: MockFetch['calls'];
  outputs: unknown[];
  storageDuring: [string, string][];
  storageAfter: [string, string][];
  cookieAfter: string;
}

async function scenario(remember: boolean, keyOf: (p: ProviderId) => string): Promise<Run> {
  const logStart = getDebugLog().length;
  const f = createMockFetch([
    { body: {} },
    { status: 401, body: {} },
    { status: 400, body: ANTHROPIC_WORKSPACE },
    { status: 500, body: {} },
    ...decisionSteps(60),
  ]);
  vi.stubGlobal('fetch', f);
  for (const p of PROVIDERS) keys.set(p, keyOf(p), { remember });
  const dump = (s: Storage, area: string): [string, string][] => Array.from({ length: s.length }, (_, i) => s.key(i)!).map((k) => [`${area}:${k}`, s.getItem(k) ?? '']);
  const storageDuring = [...dump(sessionStorage, 'session'), ...dump(localStorage, 'local')];

  const outputs: unknown[] = [keys.list()];
  for (const p of PROVIDERS) outputs.push(await testConnection(p, 'test-model'));

  const d = createLlmBotDecider();
  const events: DeciderEvent[] = [];
  d.subscribe((e) => events.push(e));
  const errorText = (e: unknown): string => `${String(e)} ${JSON.stringify(e)} ${(e as Error).stack ?? ''} ${(e as Error).message ?? ''}`;
  const decide = async (bot: BotInput): Promise<void> => {
    try {
      outputs.push(await d.decide(bot, new AbortController().signal));
    } catch (e) {
      outputs.push(errorText(e));
    }
  };
  for (let i = 0; i < 50; i += 1) {
    const provider = PROVIDERS[i % 4]!;
    const { input } = buildInput(
      { seed: `sc12-${i}`, opponents: 1 + (i % 5), street: 'TURN', method: i % 2 ? 'mc' : 'exact', kind: 'friend', lang: 'en', facing: i % 3 === 0, revealed: false, provider, seat: i % 6 },
      brand,
    );
    await decide(input);
  }
  // Replace, delete, wipe (US22 AC1-AC2, I-22).
  keys.set('openai', REPLACED, { remember });
  const before = f.calls.length;
  await decide(buildInput({ seed: 'sc12-replaced', opponents: 2, street: 'FLOP', method: 'mc', kind: 'friend', lang: 'en', facing: false, revealed: false, provider: 'openai', seat: 5, model: 'after-replace' }, brand).input);
  expect(f.calls.slice(before).map((c) => c.headers.authorization)).toEqual([`Bearer ${REPLACED}`]);
  keys.remove('gemini');
  const beforeRemove = f.calls.length;
  await decide(buildInput({ seed: 'sc12-removed', opponents: 2, street: 'FLOP', method: 'mc', kind: 'friend', lang: 'en', facing: false, revealed: false, provider: 'gemini', seat: 5, model: 'after-remove' }, brand).input);
  expect(f.calls.length).toBe(beforeRemove); // E-LLM-NO-KEY with no request
  // Coaching (A-AI-COACH): 10 requests over the providers; gemini's key is gone, so that one makes none.
  const g = createMockFetch(coachSteps());
  vi.stubGlobal('fetch', g);
  const coachProviders: ProviderId[] = ['openai', 'anthropic', 'local', 'gemini', 'openai', 'anthropic', 'local', 'openai', 'anthropic', 'local', 'openai'];
  for (const provider of coachProviders) outputs.push(await coach(REC, { provider, model: 'coach-model', lang: 'en', focus: [12] }).catch(errorText));
  expect(g.calls).toHaveLength(10);
  keys.wipeAll();
  outputs.push(await testConnection('anthropic', 'm'), keys.list(), d.usage(), events, getDebugLog().slice(logStart));
  return {
    f,
    calls: [...f.calls, ...g.calls],
    outputs,
    storageDuring,
    storageAfter: [...dump(sessionStorage, 'session'), ...dump(localStorage, 'local')],
    cookieAfter: document.cookie,
  };
}

describe.each([false, true])('SC12 with the story key, remember = %s', (remember) => {
  it('the key is only in its provider`s designated header and in cp.byok.v1.<provider>; nowhere else, and gone after deletion', async () => {
    const run = await scenario(remember, () => FAKE);

    // Requests: the key in the designated header of a request to that provider's host; never in URL, body or another header.
    expect(run.f.calls.length).toBeGreaterThan(30);
    expect(run.calls.length).toBe(run.f.calls.length + 10);
    for (const call of run.calls) {
      const p = providerOf(call.url);
      expect(p, call.url).toBeDefined();
      expect(call.url).not.toContain(MIDDLE);
      expect(call.body ?? '').not.toContain(MIDDLE);
      expect(call.body ?? '').not.toContain(REPLACED);
      const [name] = keyHeader(p!, '');
      expect([keyHeader(p!, FAKE)[1], keyHeader(p!, REPLACED)[1]]).toContain(call.headers[name]);
      for (const [h, v] of Object.entries(call.headers)) if (h !== name) expect(v, `header ${h}`).not.toMatch(/0123456789abcdef|fedcba98/);
    }

    // Storage while keys exist: only cp.byok.v1.<provider>, only in the chosen area.
    const area = remember ? 'local' : 'session';
    const holders = run.storageDuring.filter(([, v]) => v.includes(MIDDLE)).map(([k]) => k);
    expect(holders.sort()).toEqual(PROVIDERS.map((p) => `${area}:cp.byok.v1.${p}`).sort());
    // After remove + wipeAll: nothing in any storage this module can reach.
    expect(run.storageAfter.filter(([k, v]) => k.includes('cp.byok') || v.includes(MIDDLE) || v.includes(REPLACED))).toEqual([]);
    expect(run.cookieAfter).not.toContain(MIDDLE);

    // Results, decisions, usage, events, error objects and the diagnostics log.
    const out = JSON.stringify(run.outputs);
    expect(out).not.toContain(MIDDLE);
    expect(out).not.toContain(REPLACED);
    expect(out).not.toContain('error body text'); // provider error bodies are never attached
    expect(out).toContain('E-LLM-AUTH'); // the mix really produced failures
    expect(out).toContain('"source":"llm"'); // and successes
    expect(out).toContain('Folding there was fine.'); // coaching answered too
    expect(out).toContain('E-LLM-NO-KEY'); // and refused without a key

    // console: not one call of any method, on any path.
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled();
  });
});

describe('SC12 with one key per provider', () => {
  it('a request carries only the key of the host it goes to; no key ever reaches another provider`s host', async () => {
    const own: Record<ProviderId, string> = {
      openai: 'sk-TEST-own-openai-11111111',
      anthropic: 'sk-ant-TEST-own-anthropic-22',
      gemini: 'AIzaTEST-own-gemini-3333333',
      local: 'ollama-TEST-own-local-44444',
    };
    const run = await scenario(false, (p) => own[p]);
    for (const call of run.calls) {
      const p = providerOf(call.url)!;
      const text = JSON.stringify(call);
      for (const q of PROVIDERS) if (q !== p) expect(text, `${q} key at ${p}`).not.toContain(own[q]);
      const [name] = keyHeader(p, '');
      expect([keyHeader(p, own[p])[1], keyHeader(p, REPLACED)[1]]).toContain(call.headers[name]);
    }
    for (const q of PROVIDERS) expect(JSON.stringify(run.outputs)).not.toContain(own[q]);
  });
});

describe('static: where ai code may keep anything', () => {
  const sources = import.meta.glob(['../**/*.ts', '!../**/*.test.ts', '!../**/__tests__/**', '!../**/testing/**'], {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>;

  it('Web Storage only in ai/keys; no IndexedDB, cookies or Cache Storage anywhere in ai', () => {
    const files = Object.entries(sources);
    expect(files.length).toBeGreaterThan(15);
    const code = (t: string): string => t.replace(/^\s*\/\/.*$/gm, '');
    expect(files.filter(([p, t]) => /\b(localStorage|sessionStorage)\b/.test(code(t)) && !p.startsWith('../keys/')).map(([p]) => p)).toEqual([]);
    expect(files.filter(([, t]) => /\bindexedDB\b|document\.cookie|\bcaches\./.test(code(t))).map(([p]) => p)).toEqual([]);
  });

  // Story 5-2 AC-4 (T-009, B-A3, the 2-2 AC-5 scope): a key never rides in a URL. No query parameter named key in ai
  // or share code (Gemini's native API takes ?key=; this app uses its OpenAI layer with the key in a header).
  const shareSources = import.meta.glob(['../../share/**/*.ts', '!../../share/**/*.test.ts', '!../../share/**/__tests__/**'], {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>;

  it('no key= or ?key in any string or template literal of ai and share product code', () => {
    const all = [...Object.entries(sources), ...Object.entries(shareSources)];
    expect(Object.keys(shareSources).some((p) => p.endsWith('/share/encode.ts'))).toBe(true);
    const QUERY_KEY = /\bkey=|[?&]key\b/i;
    expect(all.filter(([p, t]) => literalsOf(p, t).some((l) => QUERY_KEY.test(l))).map(([p]) => p)).toEqual([]);
    expect(literalsOf('x.ts', 'const u = `${base}?key=${k}`; // ?key= in a comment is not code').some((l) => QUERY_KEY.test(l))).toBe(true);
    expect(literalsOf('x.ts', "const u = base; // ?key= in a comment is not code").some((l) => QUERY_KEY.test(l))).toBe(false);
  });
});
