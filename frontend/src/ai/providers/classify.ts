// HTTP status and response body -> E-LLM-* (byok.providers.v1 error_map), shared by testConnection, the 3-2 bot
// decider and the 4-2 coach. The body is read only to tell the two 400 cases apart and is never returned, logged
// or attached to an error (body_rule): what leaves this function is a code and, for one case, a hint enum.
import type { ErrorCode } from '@/config';
import type { ProviderId } from '@checky/engine/protocol';
import { isRec } from './read';

export type LlmErrorCode = Extract<
  ErrorCode,
  'E-LLM-AUTH' | 'E-LLM-FORBIDDEN' | 'E-LLM-RATE' | 'E-LLM-SERVER' | 'E-LLM-NETWORK' | 'E-LLM-LOCAL-BLOCKED' | 'E-LLM-TIMEOUT' | 'E-LLM-NO-KEY'
>;

/** A key without a workspace scope sent without the anthropic-workspace-id header (RG1-V-02): K-01 shows a hint. */
export type LlmHint = 'anthropic_workspace';

export type LlmFailure = { code: LlmErrorCode; hint?: LlmHint };

function parse(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/**
 * Gemini answers 400 (not 401) for a bad key (A4 measurement: "API key not valid"). Judged on structure only (lead
 * R2-L26, U-R2C-1): the error object — {error} or the OpenAI-compatible layer's [{error}] — must hold a details entry
 * whose reason is 'API_KEY_INVALID' (google.rpc.ErrorInfo). The message and the rest of the body are not searched,
 * so a content 400 that echoes the request text (a bot prompt carries participants' chat) cannot read as a key
 * refusal: echoed text is a string value, never a details entry. error.status says INVALID_ARGUMENT for every bad
 * request, so it cannot tell the two apart. The real key-invalid body is [unverified] (real-key checklist R3-1).
 */
function geminiKeyInvalid(body: string): boolean {
  const json = parse(body);
  const err = isRec(json) ? json.error : Array.isArray(json) && isRec(json[0]) ? json[0].error : undefined;
  return isRec(err) && Array.isArray(err.details) && err.details.some((d) => isRec(d) && d.reason === 'API_KEY_INVALID');
}

/** Anthropic: {type: 'error', error: {type: 'invalid_request_error', message: '... anthropic-workspace-id ...'}}. */
function anthropicWorkspace(body: string): boolean {
  const json = parse(body);
  const err = isRec(json) ? json.error : undefined;
  return isRec(err) && err.type === 'invalid_request_error' && typeof err.message === 'string' && err.message.includes('anthropic-workspace-id');
}

/**
 * For a non-2xx response. Statuses the contract does not list: any other 4xx reads as a refusal of this request
 * (E-LLM-FORBIDDEN, like "other 400"), anything else as a provider-side problem (E-LLM-SERVER). `body` is used for
 * 400 only; chat() reads no other error body and passes ''.
 */
export function classifyStatus(provider: ProviderId, status: number, body: string): LlmFailure {
  if (status === 400) {
    if (provider === 'gemini' && geminiKeyInvalid(body)) return { code: 'E-LLM-AUTH' };
    if (provider === 'anthropic' && anthropicWorkspace(body)) return { code: 'E-LLM-FORBIDDEN', hint: 'anthropic_workspace' };
    return { code: 'E-LLM-FORBIDDEN' };
  }
  if (status === 401) return { code: 'E-LLM-AUTH' };
  if (status === 429) return { code: 'E-LLM-RATE' };
  if (status >= 400 && status < 500) return { code: 'E-LLM-FORBIDDEN' };
  return { code: 'E-LLM-SERVER' };
}

/** A fetch that threw without our timer or the caller aborting it: network, CORS, DNS, or (local) a refused loopback. */
export function classifyThrown(provider: ProviderId): LlmFailure {
  return { code: provider === 'local' ? 'E-LLM-LOCAL-BLOCKED' : 'E-LLM-NETWORK' };
}
