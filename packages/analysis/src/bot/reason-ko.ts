// The house bots' reason sentence in Korean, for the operator's local testing only (D31: Korean is never shipped).
// frontend/vite.config.ts replaces this module with `reasonKo = null` unless VITE_FEATURE_KO=true, so a release has no
// Hangul in the app or in the Workers (scan-dist S4); decideRuleBot then writes English for 'ko', as it always did.
import type { EngineActionType } from '@checky/engine/protocol';

const VERB: Record<EngineActionType, string> = { fold: '폴드', check: '체크', call: '콜', bet: '벳', raise: '레이즈', allin: '올인' };

export interface ReasonParts {
  opponents: number;
  /** Percentages with one decimal, already rounded like the UI. */
  win: string;
  estimate: boolean;
  /** Pot odds ("3.0") and the win chance they need, or null when there is nothing to call. */
  odds: { ratio: string; needed: string } | null;
  action: EngineActionType;
}

export const reasonKo: ((parts: ReasonParts) => string) | null = ({ opponents, win, estimate, odds, action }) =>
  `무작위 핸드 ${opponents}개 상대 승률 ${estimate ? '약 ' : ''}${win}%${odds === null ? '' : `, 팟 오즈 ${odds.ratio}\u00a0:\u00a01이라 필요한 승률은 ${odds.needed}%`} — ${VERB[action]}.`;
