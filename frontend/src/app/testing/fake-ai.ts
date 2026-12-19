// Test doubles for the BYOK surface (api.ai.v1 A-AI-KEYS / TEST / MODELS) and a room decider with a scriptable usage
// and event stream. Shaped like the real `@/ai` exports so screen tests can hand them to components (GameServices.ai)
// or return them from a vi.mock('@/ai') factory. No network, no Web Storage: keys live in this object only, and tests
// use obviously fake keys (sk-TEST-…). Tests only — app code never imports this file.
import { vi } from 'vitest';
import type { DeciderEvent, Usage } from '@checky/analysis';
import type { ProviderId } from '@checky/engine/protocol';
import type { KeyListItem, KeySetResult, ModelOption, TestConnectionResult } from '@/ai';
import type { BotDecider } from '@/session';
import type { AiApi } from '../game-services';

export interface FakeAi extends AiApi {
  /** Saved keys by provider (the test can read what was saved; the screen never can). */
  readonly saved: Map<ProviderId, { key: string; remember: boolean; endpoint: string | null }>;
  /** What the next testConnection() resolves to (default: ok in 120 ms). */
  nextTest: TestConnectionResult;
  /** What the next keys.set() returns instead of ok (E-KEY-STORAGE). */
  storageFails: boolean;
}

const MODELS: Record<ProviderId, ModelOption[]> = {
  openai: [{ id: 'gpt-5-mini', label: 'GPT-5 mini', default: true }],
  anthropic: [
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', default: true },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', default: false },
  ],
  gemini: [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', default: true }],
  local: [],
};

const last4 = (k: string) => (k.length >= 8 ? k.slice(-4) : '');

export function fakeAi(initial: Partial<Record<ProviderId, string>> = {}): FakeAi {
  const saved = new Map<ProviderId, { key: string; remember: boolean; endpoint: string | null }>();
  for (const [p, k] of Object.entries(initial) as [ProviderId, string][]) saved.set(p, { key: k, remember: false, endpoint: null });
  const ai: FakeAi = {
    saved,
    nextTest: { ok: true, latencyMs: 120 },
    storageFails: false,
    keys: {
      list: vi.fn((): KeyListItem[] => [...saved].map(([provider, v]) => ({ provider, last4: last4(v.key), remembered: v.remember, endpoint: v.endpoint }))),
      set: vi.fn((provider: ProviderId, key: string, opts: { remember: boolean; endpoint?: string }): KeySetResult => {
        const k = key.trim();
        saved.set(provider, { key: k, remember: opts.remember && !ai.storageFails, endpoint: opts.endpoint ?? null });
        return ai.storageFails ? { ok: false, code: 'E-KEY-STORAGE', last4: last4(k) } : { ok: true, last4: last4(k) };
      }),
      remove: vi.fn((provider: ProviderId) => void saved.delete(provider)),
      wipeAll: vi.fn(() => saved.clear()),
    } as unknown as AiApi['keys'],
    testConnection: vi.fn(() => Promise.resolve(ai.nextTest)) as unknown as AiApi['testConnection'],
    models: { list: vi.fn((p: ProviderId) => MODELS[p].map((m) => ({ ...m }))) } as AiApi['models'],
    // Nothing looks like a key here: this file may not import @/ai values (it builds vi.mock('@/ai') factories). A test
    // of the key check hands the real looksLikeApiKey in (bots/AddBotSheet.test.tsx).
    looksLikeApiKey: vi.fn(() => false),
  };
  return ai;
}

export interface FakeDecider extends BotDecider {
  emit(e: DeciderEvent): void;
  setUsage(u: Partial<Usage>): void;
}

export function fakeDecider(start: Partial<Usage> = {}): FakeDecider {
  let usage: Usage = { calls: 0, cap: 300, inputTokens: null, outputTokens: null, byProvider: { openai: 0, anthropic: 0, gemini: 0, local: 0 }, ...start };
  const listeners = new Set<(e: DeciderEvent) => void>();
  const emit = (e: DeciderEvent) => {
    for (const l of [...listeners]) l(e);
  };
  return {
    decide: vi.fn(() => Promise.reject(new Error('fake decider: not used by screens'))),
    usage: vi.fn(() => ({ ...usage })),
    subscribe: vi.fn((cb: (e: DeciderEvent) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    }),
    setCap: vi.fn((n: number) => {
      if (n > usage.cap) usage = { ...usage, cap: n };
    }),
    emit,
    setUsage(u) {
      usage = { ...usage, ...u };
      emit({ t: 'usage', usage: { ...usage } });
    },
  };
}

/** A vi.mock('@/ai') factory body: everything game-services imports, with the BYOK parts faked. */
export function aiModuleMock(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const ai = fakeAi();
  return {
    computeMetricsAsync: vi.fn(() => new Promise(() => undefined)),
    prewarmMetrics: vi.fn(() => Promise.resolve(true)),
    createMockDecider: vi.fn(() => fakeDecider()),
    createLlmBotDecider: vi.fn(() => fakeDecider()),
    keys: ai.keys,
    models: ai.models,
    testConnection: ai.testConnection,
    looksLikeApiKey: ai.looksLikeApiKey,
    ...extra,
  };
}
