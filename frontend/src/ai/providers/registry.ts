// byok.providers.v1 as data: which adapter, which URL and which output-token parameter each provider takes.
// Per-provider differences live in this table, not in code branches (story 2-2 developer_context). Values marked
// [unverified] are from secondary sources and are on the user's real-key checklist (ml.md R1, K7).
import type { ProviderId } from '@checky/engine/protocol';

export type AdapterId = 'openaiCompatible' | 'anthropic';

export interface ProviderSpec {
  adapter: AdapterId;
  /** Fixed endpoint; null for local, whose URL comes from the stored endpoint. */
  url: string | null;
  /**
   * Name of the output-token limit in the request body. openai: max_tokens is deprecated and reasoning models take
   * only max_completion_tokens [unverified: consistent secondary reports, official reference not read]. gemini's
   * OpenAI layer documents no name [unverified]; local (Ollama's OpenAI layer) takes max_tokens [unverified].
   */
  tokenParam: 'max_completion_tokens' | 'max_tokens';
}

export const PROVIDER_SPECS: Readonly<Record<ProviderId, ProviderSpec>> = {
  openai: { adapter: 'openaiCompatible', url: 'https://api.openai.com/v1/chat/completions', tokenParam: 'max_completion_tokens' },
  gemini: { adapter: 'openaiCompatible', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', tokenParam: 'max_tokens' },
  anthropic: { adapter: 'anthropic', url: 'https://api.anthropic.com/v1/messages', tokenParam: 'max_tokens' },
  local: { adapter: 'openaiCompatible', url: null, tokenParam: 'max_tokens' },
};

/** Ollama's OpenAI-compatible base when the user saved no endpoint. */
export const LOCAL_DEFAULT_ENDPOINT = 'http://localhost:11434/v1';

/** The loopback hosts CSP allows (PROVIDER_HOSTS); a LAN or public address is out of scope for local. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * `<endpoint>/chat/completions` for a loopback http endpoint, else null (the caller answers E-LLM-LOCAL-BLOCKED
 * without a request). URL parsing normalises the host first, so `LOCALHOST` or `0x7f.1` are judged as the
 * browser and CSP will see them. Credentials in the URL are refused (fetch would reject them anyway); query and
 * fragment are dropped.
 */
export function localChatUrl(endpoint: string | null): string | null {
  let u: URL;
  try {
    u = new URL(endpoint ?? LOCAL_DEFAULT_ENDPOINT);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname) || u.username !== '' || u.password !== '') return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}/chat/completions`;
}
