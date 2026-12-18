// testConnection / keys.set results -> the one K-01 result line (ui-spec-settings-landing K-01, SS19 table 1:1).
// Pure, so the 9-case table is tested once (ProviderKeyCard.test.tsx). The keys.err.* lines are aliases of
// err.E-LLM-* (i18n-codes test): the screen keys are used because they are the ones ui-spec names for K-01.
import type { LlmErrorCode, LlmHint, TestConnectionResult } from '@/ai';
import type { MessageKey } from '../i18n/useT';

const ERR_KEY: Record<LlmErrorCode, MessageKey> = {
  'E-LLM-AUTH': 'keys.err.auth',
  'E-LLM-FORBIDDEN': 'keys.err.forbidden',
  'E-LLM-RATE': 'keys.err.rate',
  'E-LLM-SERVER': 'keys.err.server',
  'E-LLM-NETWORK': 'keys.err.network',
  'E-LLM-TIMEOUT': 'keys.err.timeout',
  'E-LLM-LOCAL-BLOCKED': 'local.err',
  'E-LLM-NO-KEY': 'addSeat.ai.noKey',
};

/** The failure line: one sentence, never two (the Anthropic workspace hint replaces "forbidden", RG1-V-02). */
export function failureKey(code: LlmErrorCode, hint?: LlmHint): MessageKey {
  if (code === 'E-LLM-FORBIDDEN' && hint === 'anthropic_workspace') return 'keys.err.anthropicWorkspace';
  return ERR_KEY[code];
}

export type KeyStatus = 'none' | 'saved' | 'ok' | 'error';

/** Card state after a test: Connected only after a success on this page (nothing is stored, D-33-6). */
export function statusAfter(result: TestConnectionResult): KeyStatus {
  return result.ok ? 'ok' : 'error';
}
