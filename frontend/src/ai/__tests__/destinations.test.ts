// Story 5-2 AC-2 (MS-R4-1, SC5, C10, ADR-0014): every request ai can make goes to an origin of PROVIDER_HOSTS, and the
// final frontend/public/_headers lets exactly the cloud ones through (origins compared, paths ignored — PH-10).
//   1. Static: every URL literal in ai product code (comments stripped; tests and test tools excluded) is a
//      PROVIDER_HOSTS origin. That covers registry.ts's fixed endpoints and the local default endpoint.
//   2. Dynamic: with a recording fetch stub, testConnection, an LLM bot decision and a coaching request for every
//      provider; the request origins are a subset of PROVIDER_HOSTS, local ones loopback only, and every request has
//      redirect 'error' and credentials 'omit' (so it cannot be bounced to, or carry cookies for, another origin).
//      A local endpoint off loopback is refused with no request at all.
//   3. _headers: the three cloud origins are in the site-wide connect-src; the loopback sources are not, while release
//      builds have the local model off (lead R2-L9 — the exact list is Andrew's csp.contract.test.ts).
// No real provider is called: fetch is a stub and every key is an assembled test value.
import { PROVIDER_HOSTS } from '@/ai';
import type { BotInput } from '@checky/analysis';
import type { PlayerView, PlayerViewShape, ProviderId } from '@checky/engine/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildInput, GOOD_REPLY, replyBody } from '../bot/__tests__/bot-inputs';
import { createLlmBotDecider } from '../bot/llm-decider';
import { REC } from '../coach/__tests__/coach-record';
import { coach } from '../coach/coach';
import { keys } from '../keys/key-store';
import { LOCAL_DEFAULT_ENDPOINT, PROVIDER_SPECS } from '../providers/registry';
import { testConnection } from '../providers/test-connection';
import { literalsOf } from './source-literals';
import HEADERS from '../../../public/_headers?raw';

const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;

type RawGlob = Record<string, string>;
const SOURCES = import.meta.glob(['../**/*.ts', '!../**/*.test.ts', '!../**/__tests__/**', '!../testing/**'], { query: '?raw', import: 'default', eager: true }) as RawGlob;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Whether a URL's origin is allowed by one PROVIDER_HOSTS entry (`http://host:*` = that host, any port). The entries
 * themselves (hosts.ts holds the wildcard forms as literals) count as allowed.
 */
function allowed(url: string): boolean {
  if ((PROVIDER_HOSTS as readonly string[]).includes(url)) return true;
  const u = new URL(url);
  return PROVIDER_HOSTS.some((h) => (h.endsWith(':*') ? `${u.protocol}//${u.hostname}` === h.slice(0, -2) : u.origin === h));
}

const URL_IN = /\bhttps?:\/\/[^\s'"`]+/g;

/** A key-shaped test value made at run time (no complete key shape is a literal in this file). */
const fakeKey = (p: ProviderId): string => (p === 'gemini' ? `AIzaTEST${'d3st'.repeat(9)}`.slice(0, 39) : p === 'anthropic' ? `sk-ant-TEST-${'d3st'.repeat(8)}` : `sk-TEST-${'d3st'.repeat(8)}`);

interface Seen {
  url: string;
  init: RequestInit;
}

/** fetch stub: records every request and answers with a provider-shaped 200 holding `text`. */
function record(provider: ProviderId, text: string): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(replyBody(provider, text)), { status: 200 }));
  });
  return seen;
}

afterEach(() => {
  keys.wipeAll();
  vi.unstubAllGlobals();
});

describe('provider destinations (AC-2)', () => {
  it('every URL literal in ai product code is a PROVIDER_HOSTS origin (registry endpoints and the local default)', () => {
    const files = Object.entries(SOURCES);
    expect(files.length).toBeGreaterThan(20);
    expect(files.some(([p]) => p.endsWith('/providers/registry.ts'))).toBe(true);
    const urls: string[] = [];
    for (const [path, src] of files) for (const lit of literalsOf(path, src)) urls.push(...(lit.match(URL_IN) ?? []));
    const fixed = Object.values(PROVIDER_SPECS).flatMap((s) => (s.url === null ? [] : [s.url]));
    expect(fixed).toHaveLength(3);
    expect(urls).toEqual(expect.arrayContaining([...fixed, LOCAL_DEFAULT_ENDPOINT]));
    expect(urls.filter((u) => !allowed(u))).toEqual([]);
  });

  it.each(['openai', 'anthropic', 'gemini'] as const)('%s: connection test, a bot decision and coaching go to its PROVIDER_HOSTS origin only', async (provider) => {
    keys.set(provider, fakeKey(provider), { remember: false });
    const seen = record(provider, GOOD_REPLY);
    await testConnection(provider, 'model-under-test');
    const input: BotInput = buildInput({ seed: `dest-${provider}`, opponents: 2, street: 'FLOP', method: 'mc', kind: 'practice', lang: 'en', facing: true, revealed: false, provider, model: 'model-under-test' }, brand).input;
    await createLlmBotDecider()
      .decide(input, new AbortController().signal)
      .catch(() => null);
    const coachSeen = record(provider, JSON.stringify({ items: [] }));
    await coach(REC, { provider, model: 'model-under-test', lang: 'en' });
    const all = [...seen, ...coachSeen];
    expect(all).toHaveLength(3);
    const want = new URL(PROVIDER_SPECS[provider].url!).origin;
    for (const s of all) {
      expect(new URL(s.url).origin).toBe(want);
      expect(allowed(s.url), s.url).toBe(true);
      expect(s.init.redirect).toBe('error');
      expect(s.init.credentials).toBe('omit');
    }
  });

  it('local: requests only to loopback (default and saved endpoints); any other endpoint is refused with no request', async () => {
    const seen = record('local', GOOD_REPLY);
    for (const endpoint of [undefined, 'http://127.0.0.1:8080/v1', 'http://[::1]:11434/v1', 'http://LOCALHOST:1234/v1']) {
      keys.set('local', '', { remember: false, ...(endpoint === undefined ? {} : { endpoint }) });
      await testConnection('local', 'llama3.1:8b');
    }
    const before = seen.length;
    for (const endpoint of ['http://192.168.1.10:11434/v1', 'https://example.com/v1', 'http://0.0.0.0:11434/v1', 'http://user:pw@localhost:11434/v1']) {
      keys.set('local', '', { remember: false, endpoint });
      expect(await testConnection('local', 'llama3.1:8b'), endpoint).toEqual({ ok: false, code: 'E-LLM-LOCAL-BLOCKED' });
    }
    expect(seen.length).toBe(before);
    // The flag is on in the test build (code default); a release build refuses local before any of this (local-flag).
    expect(before).toBe(4);
    for (const s of seen) {
      expect(LOOPBACK_HOSTS.has(new URL(s.url).hostname), s.url).toBe(true);
      expect(allowed(s.url), s.url).toBe(true);
      expect(s.init.redirect).toBe('error');
    }
  });

  it('_headers connect-src (site-wide) holds the three cloud origins and, with the local model off in release builds, no loopback', () => {
    const site = HEADERS.split(/\n(?=\S)/).find((block) => block.split('\n')[0]!.trim() === '/*') ?? '';
    const csp = site.split('\n').find((l) => /^\s+Content-Security-Policy:/i.test(l)) ?? '';
    const connect = csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .find((d) => d[0] === 'connect-src');
    expect(connect).toBeDefined();
    const tokens = connect!.slice(1);
    const origins = tokens.filter((t) => /^https?:\/\//.test(t) && !t.endsWith(':*')).map((t) => new URL(t).origin);
    const cloud = PROVIDER_HOSTS.filter((h) => !h.endsWith(':*'));
    expect(cloud).toEqual(['https://api.openai.com', 'https://generativelanguage.googleapis.com', 'https://api.anthropic.com']);
    expect(cloud.filter((h) => !origins.includes(h))).toEqual([]);
    expect(tokens.filter((t) => t.endsWith(':*'))).toEqual([]);
  });
});
