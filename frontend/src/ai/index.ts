// frontend/src/ai public API (api.ai.v1). 1-2: the metrics Worker client and the mock decider. 2-2: the key store
// (module object `keys`; keys.get stays internal, ADR-0009), testConnection, models and PROVIDER_HOSTS. The LLM
// decider arrived in 3-2 (I-17 createLlmBotDecider; its event and usage types live in @checky/analysis, A-AI-BOT
// types_home); coaching arrives in 4-2.
export { computeMetricsAsync, prewarmMetrics } from './metrics/client';
export { PROVIDER_HOSTS } from './providers/hosts';
export { keys } from './keys/key-store';
export type { KeyListItem, KeySetResult } from './keys/key-store';
export { testConnection } from './providers/test-connection';
export type { TestConnectionResult } from './providers/test-connection';
export type { LlmErrorCode, LlmHint } from './providers/classify';
export { models } from './models.config';
export type { ModelOption } from './models.config';
export { createLlmBotDecider } from './bot/llm-decider';
export type { LlmDeciderOpts } from './bot/llm-decider';
export { createMockDecider } from './testing/mock-provider';
export type { MockDeciderOpts } from './testing/mock-provider';
