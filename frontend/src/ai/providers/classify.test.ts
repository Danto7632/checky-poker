// byok.providers.v1 error_map as a table, including the two 400 cases and statuses the contract does not list.
import { describe, expect, it } from 'vitest';
import type { ProviderId } from '@checky/engine/protocol';
import { classifyStatus, classifyThrown } from './classify';

const GEMINI_BAD_KEY_ARRAY = JSON.stringify([
  { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } },
]);
const GEMINI_BAD_KEY_REASON = JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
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
