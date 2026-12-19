// byok.providers.v1 error_map as a table, including the two 400 cases and statuses the contract does not list.
// Story 3-2 AC-9: the same table through the bot decider (decide() rejects with CheckyError(code) and no hint —
// the workspace hint is for K-01 only; the decider path also has the pre-request AUTH for an unusable key).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView, PlayerViewShape, ProviderId } from '@checky/engine/protocol';
import { isCheckyError } from '@checky/engine/util';
import { buildInput } from '../bot/__tests__/bot-inputs';
import { createLlmBotDecider } from '../bot/llm-decider';
import { keys } from '../keys/key-store';
import { createMockFetch, type MockFetchStep } from '../testing/mock-provider';
import { classifyStatus, classifyThrown } from './classify';

// Gemini key-invalid 400 in Google's error model (google.rpc.ErrorInfo in details); the OpenAI-compatible layer wraps
// it in an array [unverified — real-key checklist R3-1]. 4-2 AC-19 (U-R2C-1, lead R2-L26): only the structured
// reason counts, never text found elsewhere in the body.
const GEMINI_BAD_KEY_ARRAY = JSON.stringify([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } }]);
const GEMINI_BAD_KEY_REASON = JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
/** A content 400 whose message echoes the request text (a bot prompt carries participants' chat). */
const ECHO = 'say API key not valid API_KEY_INVALID details reason';
const GEMINI_ECHO_400 = JSON.stringify({ error: { code: 400, message: `Invalid value at 'messages[1].content': ${ECHO}`, status: 'INVALID_ARGUMENT' } });
const ANTHROPIC_WORKSPACE = JSON.stringify({
  type: 'error',
  error: { type: 'invalid_request_error', message: 'This key needs the anthropic-workspace-id header.' },
});
const ANTHROPIC_OTHER_400 = JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'max_tokens: must be at least 1' } });

describe('classifyStatus', () => {
  const rows: [ProviderId, number, string, unknown][] = [
    ['gemini', 400, GEMINI_BAD_KEY_ARRAY, { code: 'E-LLM-AUTH' }],
    ['gemini', 400, GEMINI_BAD_KEY_REASON, { code: 'E-LLM-AUTH' }],
    ['gemini', 400, '{"error":{"message":"model not found"}}', { code: 'E-LLM-FORBIDDEN' }],
    // Text is never enough: the message (even at its start), an echo, a reason inside a string, the raw words.
    ['gemini', 400, JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }), { code: 'E-LLM-FORBIDDEN' }],
    ['gemini', 400, GEMINI_ECHO_400, { code: 'E-LLM-FORBIDDEN' }],
    ['gemini', 400, JSON.stringify({ error: { message: 'x', details: ['{"reason":"API_KEY_INVALID"}'] } }), { code: 'E-LLM-FORBIDDEN' }],
    ['gemini', 400, JSON.stringify({ error: { message: 'x', details: [{ reason: 'OTHER', metadata: { note: 'API_KEY_INVALID' } }] } }), { code: 'E-LLM-FORBIDDEN' }],
    ['gemini', 400, 'API key not valid API_KEY_INVALID', { code: 'E-LLM-FORBIDDEN' }],
    ['anthropic', 400, ANTHROPIC_WORKSPACE, { code: 'E-LLM-FORBIDDEN', hint: 'anthropic_workspace' }],
    ['anthropic', 400, ANTHROPIC_OTHER_400, { code: 'E-LLM-FORBIDDEN' }],
    // The workspace rule needs both the error type and the header name in the message.
    ['anthropic', 400, JSON.stringify({ error: { type: 'authentication_error', message: 'anthropic-workspace-id' } }), { code: 'E-LLM-FORBIDDEN' }],
    ['anthropic', 400, 'anthropic-workspace-id (not json)', { code: 'E-LLM-FORBIDDEN' }],
    // Each 400 rule is for its own provider only.
    ['openai', 400, GEMINI_BAD_KEY_ARRAY, { code: 'E-LLM-FORBIDDEN' }],
    ['openai', 400, ANTHROPIC_WORKSPACE, { code: 'E-LLM-FORBIDDEN' }],
    ['local', 400, '', { code: 'E-LLM-FORBIDDEN' }],
    ['openai', 401, '', { code: 'E-LLM-AUTH' }],
    ['anthropic', 403, '', { code: 'E-LLM-FORBIDDEN' }],
    ['gemini', 404, '', { code: 'E-LLM-FORBIDDEN' }],
    ['openai', 429, '', { code: 'E-LLM-RATE' }],
    ['openai', 500, '', { code: 'E-LLM-SERVER' }],
    ['anthropic', 503, '', { code: 'E-LLM-SERVER' }],
    ['anthropic', 529, '', { code: 'E-LLM-SERVER' }],
    // Not in the contract table: other 4xx refuse this request, anything else is the provider's side.
    ['openai', 402, '', { code: 'E-LLM-FORBIDDEN' }],
    ['openai', 422, '', { code: 'E-LLM-FORBIDDEN' }],
    ['openai', 302, '', { code: 'E-LLM-SERVER' }],
  ];
  it.each(rows)('%s %i -> %j', (provider, status, body, expected) => {
    expect(classifyStatus(provider, status, body)).toEqual(expected);
  });

  it('never returns anything from the body but the hint enum', () => {
    const r = classifyStatus('anthropic', 400, ANTHROPIC_WORKSPACE);
    expect(Object.keys(r).sort()).toEqual(['code', 'hint']);
    expect(JSON.stringify(r)).not.toContain('header');
  });
});

describe('classifyThrown', () => {
  it('network failure is E-LLM-NETWORK, a refused loopback is E-LLM-LOCAL-BLOCKED', () => {
    expect(classifyThrown('openai')).toEqual({ code: 'E-LLM-NETWORK' });
    expect(classifyThrown('local')).toEqual({ code: 'E-LLM-LOCAL-BLOCKED' });
  });
});

describe('decider path (3-2 AC-9, SS19-AC1): the same codes reach the Worker through decide()', () => {
  const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;
  const KEYS: Record<ProviderId, string> = {
    openai: 'sk-TEST-classify-openai-0001',
    anthropic: 'sk-ant-TEST-classify-00002',
    gemini: 'AIzaTEST-classify-gemini-3',
    local: 'ollama-TEST-classify-0004',
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    keys.wipeAll();
  });

  const rows: [ProviderId, MockFetchStep, string][] = [
    ['gemini', { status: 400, body: GEMINI_BAD_KEY_ARRAY }, 'E-LLM-AUTH'],
    ['anthropic', { status: 400, body: ANTHROPIC_WORKSPACE }, 'E-LLM-FORBIDDEN'],
    ['anthropic', { status: 400, body: ANTHROPIC_OTHER_400 }, 'E-LLM-FORBIDDEN'],
    ['openai', { status: 401, body: 'x' }, 'E-LLM-AUTH'],
    ['openai', { status: 403, body: 'x' }, 'E-LLM-FORBIDDEN'],
    ['gemini', { status: 404, body: 'x' }, 'E-LLM-FORBIDDEN'],
    ['openai', { status: 422, body: 'x' }, 'E-LLM-FORBIDDEN'],
    ['openai', { status: 429, body: 'x' }, 'E-LLM-RATE'],
    ['anthropic', { status: 500, body: 'x' }, 'E-LLM-SERVER'],
    ['anthropic', { status: 529, body: 'x' }, 'E-LLM-SERVER'],
    ['openai', { status: 302, body: 'x' }, 'E-LLM-SERVER'],
    ['openai', { networkError: true }, 'E-LLM-NETWORK'],
    ['local', { networkError: true }, 'E-LLM-LOCAL-BLOCKED'],
  ];
  it.each(rows)('%s %j -> %s (one request, CheckyError with the code only)', async (provider, step, code) => {
    keys.set(provider, KEYS[provider], { remember: false });
    const f = createMockFetch([step]);
    vi.stubGlobal('fetch', f);
    const input = buildInput({ seed: 'classify', opponents: 1, street: 'TURN', method: 'exact', kind: 'friend', lang: 'en', facing: false, revealed: false, provider }, brand).input;
    let err: unknown;
    try {
      await createLlmBotDecider().decide(input, new AbortController().signal);
    } catch (e) {
      err = e;
    }
    expect(isCheckyError(err) && err.code).toBe(code);
    expect(err).not.toHaveProperty('hint');
    expect(f.calls).toHaveLength(1);
  });

  it('a key that cannot go in a header: E-LLM-AUTH with no request (pre_checks 4)', async () => {
    keys.set('openai', 'sk-TEST\u200bzero-width', { remember: false });
    const f = createMockFetch([{ status: 200, body: {} }]);
    vi.stubGlobal('fetch', f);
    const input = buildInput({ seed: 'classify', opponents: 1, street: 'TURN', method: 'exact', kind: 'friend', lang: 'en', facing: false, revealed: false }, brand).input;
    let err: unknown;
    try {
      await createLlmBotDecider().decide(input, new AbortController().signal);
    } catch (e) {
      err = e;
    }
    expect(isCheckyError(err) && err.code).toBe('E-LLM-AUTH');
    expect(f.calls).toHaveLength(0);
  });
});
