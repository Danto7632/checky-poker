// A-AI-MODELS: the model choices offered per provider (SS19 rule 3). Any other id is accepted as free input by
// the adapters and testConnection; this list only fills the picker and supplies one default per cloud provider.
// The practice AI bot takes the default of the first provider with a key (OpenAI -> Anthropic -> Gemini -> Local,
// PR-01 — assembled by the app, not here). Local has no list: the user types the Ollama model (e.g. qwen3:8b).
//
// Sources and check dates (story 2-2 developer_context; re-check before each release, ids change):
// - anthropic: Anthropic "Models overview" page, checked 2026-11-01 by the story author. Default = the fastest
//   (Haiku), because a bot decision has a 10 s deadline.
// - gemini: Google "OpenAI compatibility" page, where gemini-3.8-flash is the example model, checked 2026-11-01
//   (seen as an example only).
// - openai: [unverified] no official model page could be read (403 on 2026-11-01, not re-checked on 2026-11-02).
//   gpt-5-mini is a small low-latency model in OpenAI's public lineup as last known; confirm on the real-key
//   checklist (ml.md R1) and replace here if it is gone.
// The legacy list (gpt-4.1-mini, claude-3-5-sonnet-latest, gemini-1.5-pro, PRO lock) is not carried over.
import type { ProviderId } from '@checky/engine/protocol';

export interface ModelOption {
  id: string;
  /** Picker label. The short BotBadge name (<= 24) is made by the key screen (3-3). */
  label: string;
  default: boolean;
}

const MODELS: Readonly<Record<ProviderId, readonly ModelOption[]>> = {
  openai: [{ id: 'gpt-5-mini', label: 'GPT-5 mini', default: true }],
  anthropic: [
    { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', default: true },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', default: false },
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', default: false },
  ],
  gemini: [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', default: true }],
  local: [],
};

/** Copies, so a caller cannot edit the shared list. */
function list(provider: ProviderId): ModelOption[] {
  return (MODELS[provider] ?? []).map((m) => ({ ...m }));
}

export const models = { list };
