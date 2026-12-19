// The lazily loaded half of review/services.ts: the one module of the review screens that imports @/ai as values
// (story 4-2 I-20 computeMetricsAtAsync + coach, 2-2 keys / testConnection / models). review/load.ts imports it on
// demand; nothing on the history list or the shared-replay first paint does.
import { coach, computeMetricsAtAsync, keys, looksLikeApiKey, models, testConnection } from '@/ai';
import type { ReviewServices } from './services';

export const reviewServices: ReviewServices = {
  computeMetricsAt: computeMetricsAtAsync,
  coach,
  ai: { keys, testConnection, models, looksLikeApiKey },
};
