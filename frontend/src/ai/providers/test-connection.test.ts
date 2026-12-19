// AC-7 (US21 AC1, SS19-AC1 code mapping, FS-KEY-2/4): one request, no retry, minimum output tokens, success = 2xx,
// the error table (both 400 cases, 404), network, 10 s timeout on fake timers, local TypeError, no key. Results
// carry codes only — no response body, no key. Keys and bodies are made-up test values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderId } from '@checky/engine/protocol';
import { getDebugLog } from '@/config';
import { keys } from '../keys/key-store';
import { createMockFetch, type MockFetch, type MockFetchStep } from '../testing/mock-provider';
import { testConnection } from './test-connection';

const KEYS: Record<ProviderId, string> = {
  openai: 'sk-TEST-openai-00000000000001',
  anthropic: 'sk-ant-TEST-000000000000002',
  gemini: 'AIzaTEST-gemini-0000000003',
  local: '',
};
const MARK = 'BODY-MARKER-7f3a';

function stubFetch(script: readonly MockFetchStep[]): MockFetch {
  const f = createMockFetch(script);
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  for (const p of ['openai', 'anthropic', 'gemini', 'local'] as const) keys.set(p, KEYS[p], { remember: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('testConnection: success', () => {
  it.each([
    ['openai', { max_completion_tokens: 1 }],
    ['gemini', { max_tokens: 1 }],
    ['anthropic', { max_tokens: 1 }],
    ['local', { max_tokens: 1 }],
  ] as const)('%s: one request with the minimum output-token parameter; any 2xx is ok', async (provider, tokens) => {
    const f = stubFetch([{ status: 200, body: { choices: [] } }, { status: 200 }]);
    const r = await testConnection(provider, 'm-1');
    expect(r).toEqual({ ok: true, latencyMs: expect.any(Number) as number });
    expect(f.calls).toHaveLength(1);
    expect(JSON.parse(f.calls[0]!.body!)).toMatchObject({ model: 'm-1', ...tokens });
  });

  it('a 204 with no body and a 200 with an empty body are both success', async () => {
    stubFetch([{ status: 204 }, { status: 200, body: '' }]);
    await expect(testConnection('openai', 'm')).resolves.toMatchObject({ ok: true });
    await expect(testConnection('openai', 'm')).resolves.toMatchObject({ ok: true });
  });

  it('a model id outside models.list is sent as given (free input)', async () => {
    const f = stubFetch([{ status: 200, body: {} }]);
    await testConnection('anthropic', 'claude-someday-9-9');
    expect(JSON.parse(f.calls[0]!.body!)).toMatchObject({ model: 'claude-someday-9-9' });
  });
});

describe('testConnection: error table (one request each, never retried)', () => {
  const gem400 = JSON.stringify([{ error: { code: 400, message: `API key not valid. ${MARK}`, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }]);
  const ws400 = JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `anthropic-workspace-id is required ${MARK}` } });
  const rows: [string, ProviderId, MockFetchStep, unknown][] = [
    ['gemini 400 bad key', 'gemini', { status: 400, body: gem400 }, { ok: false, code: 'E-LLM-AUTH' }],
    ['anthropic 400 workspace', 'anthropic', { status: 400, body: ws400 }, { ok: false, code: 'E-LLM-FORBIDDEN', hint: 'anthropic_workspace' }],
    ['other 400', 'openai', { status: 400, body: { error: { message: `bad param ${MARK}` } } }, { ok: false, code: 'E-LLM-FORBIDDEN' }],
    ['401', 'anthropic', { status: 401, body: { error: { message: MARK } } }, { ok: false, code: 'E-LLM-AUTH' }],
    ['403', 'gemini', { status: 403, body: MARK }, { ok: false, code: 'E-LLM-FORBIDDEN' }],
    ['404', 'openai', { status: 404, body: MARK }, { ok: false, code: 'E-LLM-FORBIDDEN' }],
    ['429', 'openai', { status: 429, body: MARK }, { ok: false, code: 'E-LLM-RATE' }],
    ['500', 'anthropic', { status: 500, body: MARK }, { ok: false, code: 'E-LLM-SERVER' }],
    ['503', 'gemini', { status: 503, body: MARK }, { ok: false, code: 'E-LLM-SERVER' }],
    ['network TypeError', 'openai', { networkError: true }, { ok: false, code: 'E-LLM-NETWORK' }],
    ['local TypeError', 'local', { networkError: true }, { ok: false, code: 'E-LLM-LOCAL-BLOCKED' }],
  ];
  it.each(rows)('%s', async (_, provider, step, expected) => {
    const before = getDebugLog().length;
    // A second scripted answer exists so a retry would succeed; there must not be one.
    const f = stubFetch([step, { status: 200, body: {} }]);
    const r = await testConnection(provider, 'm');
    expect(r).toEqual(expected);
    expect(f.calls).toHaveLength(1);
    // body_rule: nothing from the body, and no key, in the result or the diagnostics log.
    const out = JSON.stringify([r, getDebugLog().slice(before)]);
    expect(out).not.toContain(MARK);
    for (const k of Object.values(KEYS)) if (k !== '') expect(out).not.toContain(k);
  });

  it('no response within 10,000 ms is E-LLM-TIMEOUT, and the request is aborted', async () => {
    vi.useFakeTimers();
    const f = stubFetch([{ delayMs: 60_000, status: 200 }]);
    let result: unknown = 'pending';
    void testConnection('openai', 'm').then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(result).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ ok: false, code: 'E-LLM-TIMEOUT' });
    expect((f.calls[0]!.init?.signal as AbortSignal).aborted).toBe(true);
  });

  it('a cloud provider without a key is E-LLM-NO-KEY with no request; local needs no key', async () => {
    keys.remove('openai');
    const f = stubFetch([{ status: 200, body: {} }]);
    await expect(testConnection('openai', 'm')).resolves.toEqual({ ok: false, code: 'E-LLM-NO-KEY' });
    expect(f.calls).toHaveLength(0);
    await expect(testConnection('local', 'qwen3:8b')).resolves.toMatchObject({ ok: true });
    expect(f.calls).toHaveLength(1);
  });

  it('never answers E-KEY-STORAGE: a key kept in memory only (storage refused) is used normally', async () => {
    keys.remove('gemini');
    const real = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    try {
      expect(keys.set('gemini', 'AIzaTEST-memory-only-00005', { remember: false })).toMatchObject({ ok: false, code: 'E-KEY-STORAGE' });
      const f = stubFetch([{ status: 200, body: {} }]);
      await expect(testConnection('gemini', 'm')).resolves.toMatchObject({ ok: true });
      expect(f.calls[0]!.headers.authorization).toBe('Bearer AIzaTEST-memory-only-00005');
    } finally {
      if (real !== undefined) Object.defineProperty(globalThis, 'sessionStorage', real);
      keys.wipeAll();
    }
  });
});
