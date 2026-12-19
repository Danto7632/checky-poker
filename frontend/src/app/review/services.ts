// What the review screens (V-02 DecisionPanel / CoachPanel, SH-02 Hero verdict) need from @/ai, as one object handed
// down by props. Loaded lazily (review/load.ts -> review-services.ts) so that neither the history list nor the shared
// replay evaluates the ai module before it is used: SH-02 loads it only when "Get an AI verdict" is pressed (story
// AC-8, SS26 — the replay path loads no session, net or ai code until then), V-02 when a hand is opened.
// The coach result is typed here from the contract (api.ai.v1 A-AI-COACH) so screens and their test doubles agree
// with it whether or not the ai index already exports its own type; the real `coach` is assigned to it structurally.
import type { DecisionMetrics } from '@checky/analysis';
import type { Lang, ProviderId } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import type { CoachLimit } from '@/ai';
import type { AiApi } from '../game-services';

export interface CoachItem {
  actionIndex: number;
  text: string;
  /** Sentences removed because their numbers did not match the calculation. */
  filtered: number;
}

/**
 * A-AI-COACH result: never a rejection for provider failures (`code`), RangeError only for a caller bug. `limited`
 * (R3-L6, only when present): the request covered the first `covered` of the `total` decisions asked, in hand order.
 */
export type CoachResult = { items: CoachItem[]; hiddenAll: boolean; limited?: CoachLimit } | { code: string };

export type CoachFn = (record: HandRecordV1, opts: { provider: ProviderId; model: string; lang: Lang; focus?: number[] }) => Promise<CoachResult>;

export interface ReviewServices {
  /** A-AI-METRICS-AT-ASYNC: latest request wins, a superseded one rejects with AbortError (not an error to show). */
  computeMetricsAt(record: HandRecordV1, actionIndex: number): Promise<DecisionMetrics>;
  coach: CoachFn;
  /** keys / testConnection / models — the coach provider choice (firstAiChoice) and the K-01 sheet. */
  ai: AiApi;
}
