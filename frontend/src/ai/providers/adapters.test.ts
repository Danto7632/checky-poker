// AC-6 (SS18 rule 4, US21 AC5, B-A3, B-A4): destination, key header, fetch options and the local endpoint guard
// for all four providers, read from createMockFetch's request log. AC-3 (US22 AC2): after a key is replaced the
// next request carries only the new key. Plus the reply readers (text blocks, usage). Keys are made-up test values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderId } from '@checky/engine/protocol';
import { keys } from '../keys/key-store';
import { createMockFetch, type MockFetch, type MockFetchStep } from '../testing/mock-provider';
import { chat, type ChatRequest } from './chat';
import { readAnthropic } from './anthropic';
import { readOpenAi } from './openai-compatible';

const KEY: Record<ProviderId, string> = {
  openai: 'sk-TEST-openai-00000000000001',
  anthropic: 'sk-ant-TEST-000000000000002',
  gemini: 'AIzaTEST-gemini-0000000003',
  local: 'ollama-TEST-key-000000004',
};

function stubFetch(script: readonly MockFetchStep[] = [{ status: 200, body: {} }]): MockFetch {
  const f = createMockFetch(script);
  vi.stubGlobal('fetch', f);
  return f;
}

const req = (provider: ProviderId, over: Partial<ChatRequest> = {}): ChatRequest => ({
  provider,
  model: 'test-model',
  messages: [{ role: 'user', content: 'ping' }],
  maxTokens: 1,
  timeoutMs: 10_000,
  ...over,
});

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('request shape per provider (AC-6)', () => {
  const cases: [ProviderId, string, Record<string, string>][] = [
    ['openai', 'https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${KEY.openai}` }],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', { authorization: `Bearer ${KEY.gemini}` }],
    [
      'anthropic',
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': KEY.anthropic, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    ],
    ['local', 'http://localhost:11434/v1/chat/completions', { authorization: `Bearer ${KEY.local}` }],
  ];

  it.each(cases)('%s: only its own URL, the key only in its header, fetch options as the contract says', async (provider, url, keyHeaders) => {
    keys.set(provider, KEY[provider], { remember: false });
    const f = stubFetch();
    await expect(chat(req(provider))).resolves.toMatchObject({ ok: true });
    expect(f.calls).toHaveLength(1);
    const call = f.calls[0]!;
    expect(call.url).toBe(url);
    expect(call.method).toBe('POST');
    expect(call.headers).toEqual({ 'content-type': 'application/json', ...keyHeaders });
    // B-A3: never in the URL, as a query parameter or otherwise.
    expect(call.url).not.toMatch(/[?&]key=/);
    expect(call.url).not.toContain(KEY[provider]);
    expect(call.body).not.toContain(KEY[provider]);
    const init = call.init as RequestInit & { targetAddressSpace?: string };
    expect(init.signal).toBeInstanceOf(AbortSignal); // B-A4
    expect(init).toMatchObject({ mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error' });
    expect(init.targetAddressSpace).toBe(provider === 'local' ? 'loopback' : undefined);
  });

  it('bodies: model, messages and the provider token parameter from the registry; anthropic lifts system messages', async () => {
    for (const p of ['openai', 'gemini', 'anthropic', 'local'] as const) keys.set(p, KEY[p], { remember: false });
    const f = stubFetch([{ body: {} }, { body: {} }, { body: {} }, { body: {} }]);
    const messages = [
      { role: 'system' as const, content: 'You are a bot.' },
      { role: 'user' as const, content: 'ping' },
    ];
    for (const p of ['openai', 'gemini', 'anthropic', 'local'] as const) await chat(req(p, { messages, maxTokens: 7 }));
    const bodies = f.calls.map((c) => JSON.parse(c.body!) as unknown);
    expect(bodies[0]).toEqual({ model: 'test-model', messages, max_completion_tokens: 7 });
    expect(bodies[1]).toEqual({ model: 'test-model', messages, max_tokens: 7 });
    expect(bodies[2]).toEqual({ model: 'test-model', max_tokens: 7, system: 'You are a bot.', messages: [{ role: 'user', content: 'ping' }] });
    expect(bodies[3]).toEqual({ model: 'test-model', messages, max_tokens: 7 });
  });

  it('local without a key sends no Authorization header at all', async () => {
    keys.set('local', '', { remember: false });
    const f = stubFetch();
    await chat(req('local'));
    expect(f.calls[0]!.headers).toEqual({ 'content-type': 'application/json' });
  });

  it('local endpoint: read only from the key store, loopback http only; anything else is E-LLM-LOCAL-BLOCKED with no request', async () => {
    const allowed: [string, string][] = [
      ['http://127.0.0.1:8080/v1/', 'http://127.0.0.1:8080/v1/chat/completions'],
      ['http://[::1]:11434/v1', 'http://[::1]:11434/v1/chat/completions'],
      ['http://LOCALHOST:11434/v1?x=1#y', 'http://localhost:11434/v1/chat/completions'],
    ];
    for (const [endpoint, url] of allowed) {
      keys.set('local', '', { remember: false, endpoint });
      const f = stubFetch();
      await expect(chat(req('local'))).resolves.toMatchObject({ ok: true });
      expect(f.calls.map((c) => c.url)).toEqual([url]);
    }
    const refused = [
      'http://192.168.1.5:11434/v1',
      'https://localhost:11434/v1',
      'http://evil.example/v1',
      'http://localhost.evil.example/v1',
      'http://127.0.0.2:11434/v1',
      'http://user:pw@localhost:11434/v1',
      'not a url',
    ];
    for (const endpoint of refused) {
      keys.set('local', '', { remember: false, endpoint });
      const f = stubFetch();
      await expect(chat(req('local')), endpoint).resolves.toEqual({ ok: false, code: 'E-LLM-LOCAL-BLOCKED' });
      expect(f.calls, endpoint).toHaveLength(0);
    }
  });

  it('a key with a character no header can carry is E-LLM-AUTH before any request', async () => {
    for (const bad of ['sk-TEST with-space-000000', 'sk-TEST\u200B-zero-width-0000', 'sk-TEST-キー-000000000']) {
      sessionStorage.setItem('cp.byok.v1.openai', JSON.stringify({ key: bad }));
      const f = stubFetch();
      await expect(chat(req('openai'))).resolves.toEqual({ ok: false, code: 'E-LLM-AUTH' });
      expect(f.calls).toHaveLength(0);
    }
  });

  it('a build with the local provider off never calls loopback', async () => {
    vi.stubEnv('VITE_FEATURE_LOCAL_LLM', 'false');
    try {
      vi.resetModules();
      const fresh = await import('./chat');
      keys.set('local', '', { remember: false }); // storage is shared with the fresh module's key store
      const f = stubFetch();
      await expect(fresh.chat(req('local'))).resolves.toEqual({ ok: false, code: 'E-LLM-LOCAL-BLOCKED' });
      expect(f.calls).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('body_rule at the request path (3-2 and 4-2 call chat() directly)', () => {
  it('a failure result is the code (and hint) and the HTTP status only: no body, key or URL', async () => {
    const mark = 'BODY-MARKER-chat';
    keys.set('anthropic', KEY.anthropic, { remember: false });
    const ws = { type: 'error', error: { type: 'invalid_request_error', message: `anthropic-workspace-id ${mark}` } };
    stubFetch([{ status: 400, body: ws }, { status: 500, body: mark }]);
    const a = await chat(req('anthropic'));
    const b = await chat(req('anthropic'));
    expect(a).toEqual({ ok: false, status: 400, code: 'E-LLM-FORBIDDEN', hint: 'anthropic_workspace' });
    expect(b).toEqual({ ok: false, status: 500, code: 'E-LLM-SERVER' });
    for (const r of [a, b]) {
      expect(Object.keys(r).every((k) => ['ok', 'status', 'code', 'hint'].includes(k))).toBe(true);
      expect(JSON.stringify(r)).not.toMatch(new RegExp(`${mark}|${KEY.anthropic}|api\\.anthropic`));
    }
  });
});

/**
 * fetch stub: the status arrives at once, then the body sends one chunk and stalls until the request signal aborts
 * (a real fetch with a server that stops mid-body). Returns the init objects so tests can see the abort.
 */
function stubStallingBody(status: number): RequestInit[] {
  const inits: RequestInit[] = [];
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    inits.push(init);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"error":'));
        init.signal?.addEventListener('abort', () => c.error(new DOMException('The operation was aborted.', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { status }));
  });
  return inits;
}

// error_map tells cases apart by body for 400 only. Every other failure is its status, so a stalled body must not
// turn a rate limit or a provider outage into E-LLM-TIMEOUT (the user would retry a provider that is refusing).
describe('a response body that stalls', () => {
  it.each([
    [429, 'E-LLM-RATE'],
    [500, 'E-LLM-SERVER'],
    [503, 'E-LLM-SERVER'],
    [401, 'E-LLM-AUTH'],
    [404, 'E-LLM-FORBIDDEN'],
  ] as const)('%i: classified by its status at once, and the unread body is dropped', async (status, code) => {
    vi.useFakeTimers();
    keys.set('openai', KEY.openai, { remember: false });
    const inits = stubStallingBody(status);
    let out: unknown = 'pending';
    void chat(req('openai')).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(0);
    expect(out).toEqual({ ok: false, status, code });
    expect(inits[0]!.signal!.aborted).toBe(true); // the request (and its open body) is released
  });

  it.each([200, 400])('%i: the body is needed, so a stall is E-LLM-TIMEOUT at 10,000 ms', async (status) => {
    vi.useFakeTimers();
    keys.set('openai', KEY.openai, { remember: false });
    const inits = stubStallingBody(status);
    let out: unknown = 'pending';
    void chat(req('openai')).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(out).toBe('pending');
    expect(inits[0]!.signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(out).toEqual({ ok: false, code: 'E-LLM-TIMEOUT' });
    expect(inits[0]!.signal!.aborted).toBe(true);
  });
});

describe('key replaced (AC-3, US22 AC2)', () => {
  it('the next request carries only the new key', async () => {
    keys.set('anthropic', KEY.anthropic, { remember: true });
    const f = stubFetch([{ body: {} }, { body: {} }]);
    await chat(req('anthropic'));
    keys.set('anthropic', 'sk-ant-TEST-replacement-0009', { remember: false });
    await chat(req('anthropic'));
    expect(f.calls[0]!.headers['x-api-key']).toBe(KEY.anthropic);
    expect(f.calls[1]!.headers['x-api-key']).toBe('sk-ant-TEST-replacement-0009');
    expect(JSON.stringify(f.calls[1])).not.toContain(KEY.anthropic);
  });
});

describe('caller abort (the bot deadline)', () => {
  it('an already-aborted signal throws AbortError with no request', async () => {
    keys.set('openai', KEY.openai, { remember: false });
    const f = stubFetch();
    const ac = new AbortController();
    ac.abort();
    await expect(chat(req('openai', { signal: ac.signal }))).rejects.toMatchObject({ name: 'AbortError' });
    expect(f.calls).toHaveLength(0);
  });

  it('aborting mid-request rejects with AbortError and no E-LLM code (the Worker decides the substitute)', async () => {
    keys.set('openai', KEY.openai, { remember: false });
    const f = stubFetch([{ delayMs: 60_000, body: {} }]);
    const ac = new AbortController();
    const p = chat(req('openai', { signal: ac.signal }));
    await vi.waitFor(() => expect(f.calls).toHaveLength(1));
    expect((f.calls[0]!.init?.signal as AbortSignal).aborted).toBe(false);
    ac.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect((f.calls[0]!.init?.signal as AbortSignal).aborted).toBe(true); // the request itself was cancelled
  });
});

describe('reply readers', () => {
  it('openai-compatible: string content, or the text parts of a content array; usage as integers or null', () => {
    expect(readOpenAi({ choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 12, completion_tokens: 1 } })).toEqual({
      text: 'hi',
      usage: { inputTokens: 12, outputTokens: 1 },
    });
    expect(readOpenAi({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'image', url: 'x' }, { type: 'text', text: 'b' }] } }] })).toEqual({
      text: 'ab',
      usage: { inputTokens: null, outputTokens: null },
    });
    expect(readOpenAi({ choices: [] }).text).toBe('');
    expect(readOpenAi(null)).toEqual({ text: '', usage: { inputTokens: null, outputTokens: null } });
    expect(readOpenAi({ choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: -1, completion_tokens: 1.5 } }).usage).toEqual({ inputTokens: null, outputTokens: null });
  });

  it('anthropic: only text blocks, even when a thinking block comes first', () => {
    const json = {
      content: [
        { type: 'thinking', thinking: 'secret chain' },
        { type: 'text', text: '{"action":' },
        { type: 'text', text: '"fold"}' },
      ],
      usage: { input_tokens: 30, output_tokens: 9 },
    };
    expect(readAnthropic(json)).toEqual({ text: '{"action":"fold"}', usage: { inputTokens: 30, outputTokens: 9 } });
    expect(readAnthropic({ content: 'nope' }).text).toBe('');
  });

  it('a 2xx that is not JSON is still ok, with empty text (the caller decides it is unparsable)', async () => {
    keys.set('openai', KEY.openai, { remember: false });
    stubFetch([{ status: 200, body: 'not json' }]);
    await expect(chat(req('openai'))).resolves.toMatchObject({ ok: true, text: '', usage: { inputTokens: null, outputTokens: null } });
  });
});

// 3-2: the bot decider counts usage calls through onSend, so it must mean "a request really went out".
describe('onSend (3-2 usage counting)', () => {
  it('is called once, before fetch, for a request that goes out — success or failure', async () => {
    keys.set('openai', KEY.openai, { remember: false });
    const order: string[] = [];
    const f = createMockFetch([{ status: 200, body: {} }, { status: 500, body: 'x' }, { networkError: true }]);
    vi.stubGlobal('fetch', (u: string, init?: RequestInit) => {
      order.push('fetch');
      return f(u, init);
    });
    for (let i = 0; i < 3; i += 1) await chat(req('openai', { onSend: () => order.push('send') }));
    expect(order).toEqual(['send', 'fetch', 'send', 'fetch', 'send', 'fetch']);
  });

  it('is not called when a pre-check refuses the request (no key, unsafe key, local off or bad endpoint, aborted)', async () => {
    const f = stubFetch();
    let sent = 0;
    const onSend = (): void => {
      sent += 1;
    };
    expect(await chat(req('anthropic', { onSend }))).toEqual({ ok: false, code: 'E-LLM-NO-KEY' });
    keys.set('openai', 'sk-TEST with space', { remember: false });
    expect(await chat(req('openai', { onSend }))).toEqual({ ok: false, code: 'E-LLM-AUTH' });
    keys.set('local', '', { remember: false, endpoint: 'http://192.168.0.2:11434/v1' });
    expect(await chat(req('local', { onSend }))).toEqual({ ok: false, code: 'E-LLM-LOCAL-BLOCKED' });
    const ac = new AbortController();
    ac.abort();
    await expect(chat(req('openai', { onSend, signal: ac.signal }))).rejects.toMatchObject({ name: 'AbortError' });
    expect(sent).toBe(0);
    expect(f.calls).toHaveLength(0);
  });
});
