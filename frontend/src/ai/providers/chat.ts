// The one request path every LLM call takes (testConnection now; the 3-2 bot decider and 4-2 coach next):
// key lookup, URL, headers, fetch options, deadline, and error classification (byok.providers.v1).
//
// - Runs on the main thread only; keys never go to a Worker (ADR-0009).
// - One request, never retried (SS19). Our timer aborts it at `timeoutMs` -> E-LLM-TIMEOUT. The caller's signal
//   (the Worker-enforced bot deadline) aborts it too, and then the AbortError propagates with no code: the caller
//   decides what replaces the decision (worker_rules).
// - fetch: POST, cors, credentials omit, no-store, no-referrer, redirect error (provider APIs do not redirect; a
//   redirect must not carry the key elsewhere), and targetAddressSpace 'loopback' for local (Chrome Local Network
//   Access). Key only in its header, never in the URL (B-A3).
// - Results carry a code (and for one 400 a hint), plus the HTTP status when a response arrived (the bot decider
//   counts only 401/403-type refusals toward a block, R2-L8); never a response body, key or URL.
import { flags } from '@/config';
import type { AbortSignalLike } from '@checky/analysis';
import type { ProviderId } from '@checky/engine/protocol';
import { getKey } from '../keys/key-store';
import { anthropicBody, anthropicHeaders, readAnthropic } from './anthropic';
import { classifyStatus, classifyThrown, type LlmErrorCode, type LlmFailure } from './classify';
import { openAiBody, openAiHeaders, readOpenAi } from './openai-compatible';
import type { Rec } from './read';
import { localChatUrl, PROVIDER_SPECS, type AdapterId } from './registry';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
}

/** The answer text ('' when the response had none in the expected place) and token usage. */
export interface ChatReply {
  text: string;
  usage: TokenUsage;
}

export interface ChatRequest {
  provider: ProviderId;
  model: string;
  messages: readonly ChatMessage[];
  maxTokens: number;
  timeoutMs: number;
  signal?: AbortSignalLike;
  /**
   * Called once, synchronously, right before fetch: after every pre-check passed, so a request refused locally
   * (no key, unsafe key, local switched off) is never reported. The bot decider counts usage calls here.
   */
  onSend?: () => void;
}

/** `status` is the HTTP status of a non-2xx answer; absent when no response came (refused locally, timeout, network). */
export type ChatResult = ({ ok: true; latencyMs: number } & ChatReply) | ({ ok: false; status?: number } & LlmFailure);

interface Adapter {
  headers(key: string): Record<string, string>;
  body(model: string, messages: readonly ChatMessage[], maxTokens: number, tokenParam: string): Rec;
  read(json: unknown): ChatReply;
}

const ADAPTERS: Readonly<Record<AdapterId, Adapter>> = {
  openaiCompatible: { headers: openAiHeaders, body: openAiBody, read: readOpenAi },
  anthropic: { headers: anthropicHeaders, body: anthropicBody, read: readAnthropic },
};

/**
 * Header values must be visible ASCII: a pasted key with a stray space, zero-width or non-Latin character would
 * make fetch throw, which reads as a network failure. Such a key is wrong, so it is E-LLM-AUTH with no request.
 */
const HEADER_SAFE = /^[\x21-\x7e]+$/;

/** RequestInit plus Chrome's Local Network Access field, which the DOM typings may not have yet. */
type InitWithAddressSpace = RequestInit & { targetAddressSpace?: 'loopback' };

const fail = (code: LlmErrorCode): ChatResult => ({ ok: false, code });
const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function chat(req: ChatRequest): Promise<ChatResult> {
  const { provider } = req;
  if (req.signal?.aborted === true) throw abortError();
  const local = provider === 'local';
  // A build with the local provider switched off never talks to loopback (ADR-0012), whatever was stored.
  if (local && !flags.FEATURE_LOCAL_LLM) return fail('E-LLM-LOCAL-BLOCKED');
  const stored = getKey(provider);
  const key = stored?.key ?? '';
  if (!local && key === '') return fail('E-LLM-NO-KEY');
  if (key !== '' && !HEADER_SAFE.test(key)) return fail('E-LLM-AUTH');
  const spec = PROVIDER_SPECS[provider];
  const url = local ? localChatUrl(stored?.endpoint ?? null) : spec.url;
  if (url === null) return fail('E-LLM-LOCAL-BLOCKED');
  const adapter = ADAPTERS[spec.adapter];

  const controller = new AbortController();
  let timedOut = false;
  let callerAborted = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, req.timeoutMs);
  // ponytail: the listener stays on the caller's signal (AbortSignalLike has no removeEventListener); harmless with
  // one signal per decision, add removal to the port type if a long-lived signal is ever shared across requests.
  req.signal?.addEventListener('abort', () => {
    callerAborted = true;
    controller.abort();
  });

  const init: InitWithAddressSpace = {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    headers: adapter.headers(key),
    body: JSON.stringify(adapter.body(req.model, req.messages, req.maxTokens, spec.tokenParam)),
    signal: controller.signal,
    ...(local ? { targetAddressSpace: 'loopback' as const } : {}),
  };
  req.onSend?.();
  const started = performance.now();
  try {
    const res = await fetch(url, init);
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok && res.status !== 400) {
      // error_map needs the body for 400 only. Any other failure is its status at once, so a 429 or 5xx whose body
      // stalls stays E-LLM-RATE / E-LLM-SERVER instead of becoming a timeout. Aborting releases the unread body.
      controller.abort();
      return { ok: false, status: res.status, ...classifyStatus(provider, res.status, '') };
    }
    // Read inside the deadline: a 2xx or 400 body that stalls is E-LLM-TIMEOUT.
    const text = await res.text();
    if (!res.ok) return { ok: false, status: res.status, ...classifyStatus(provider, res.status, text) };
    return { ok: true, latencyMs, ...adapter.read(parseJson(text)) };
  } catch {
    if (callerAborted) throw abortError();
    if (timedOut) return fail('E-LLM-TIMEOUT');
    return { ok: false, ...classifyThrown(provider) };
  } finally {
    clearTimeout(timer);
  }
}
