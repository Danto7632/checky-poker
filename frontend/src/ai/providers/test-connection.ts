// A-AI-TEST: one request with the provider's minimum output-token setting (1), success = any 2xx (empty text
// included), 10 s limit, no retry (US21 AC1, M17S-05). Never returns E-KEY-STORAGE (that is keys.set's result).
import { defaults } from '@/config';
import type { ProviderId } from '@checky/engine/protocol';
import { chat } from './chat';
import type { LlmErrorCode, LlmHint } from './classify';

export type TestConnectionResult = { ok: true; latencyMs: number } | { ok: false; code: LlmErrorCode; hint?: LlmHint };

export async function testConnection(provider: ProviderId, model: string): Promise<TestConnectionResult> {
  const r = await chat({ provider, model, messages: [{ role: 'user', content: 'ping' }], maxTokens: 1, timeoutMs: defaults.connTestTimeoutMs });
  if (r.ok) return { ok: true, latencyMs: r.latencyMs };
  return r.hint === undefined ? { ok: false, code: r.code } : { ok: false, code: r.code, hint: r.hint };
}
