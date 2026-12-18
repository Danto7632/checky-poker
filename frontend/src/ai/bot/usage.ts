// A-AI-USAGE for one LLM bot decider (= one room, M17S-17): calls sent, the call cap (DV10), token totals and
// calls per provider. Numbers only: nothing here can hold a BotInput, a key or a reply (AC-17, SC12).
//
// - `calls` counts requests that went out, failures included (SS15 rule 7). The decider counts at send time, so a
//   decision refused before any request (cap, blocked bot, no key) is not a call.
// - Token totals stay null until a reply reports that number; a reply without usage adds nothing (US22 AC3).
// - The cap only goes up (story 3-2: setCap takes an integer above the current cap); lowering it mid-room would
//   turn a running table's bots into rule bots with no notice that explains why.
import type { Usage } from '@checky/analysis';
import type { ProviderId } from '@checky/engine/protocol';
import type { TokenUsage } from '../providers/chat';

export interface UsageMeter {
  /** A fresh copy each time (the caller may keep or send it). */
  snapshot(): Usage;
  atCap(): boolean;
  /** One request went out for this provider. */
  count(provider: ProviderId): void;
  /** Adds what the reply reported; true when a total changed. */
  addTokens(t: TokenUsage): boolean;
  /** Accepts an integer above the current cap; true when the cap changed. */
  raiseCap(n: number): boolean;
}

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

export function createUsageMeter(cap: number): UsageMeter {
  if (!isCount(cap)) throw new RangeError('usage: cap must be a non-negative integer');
  let limit = cap;
  let calls = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  const byProvider: Record<ProviderId, number> = { openai: 0, anthropic: 0, gemini: 0, local: 0 };

  const add = (total: number | null, n: number | null): number | null => (n === null ? total : (total ?? 0) + n);

  return {
    snapshot: () => ({ calls, cap: limit, inputTokens, outputTokens, byProvider: { ...byProvider } }),
    atCap: () => calls >= limit,
    count(provider) {
      calls += 1;
      byProvider[provider] += 1;
    },
    addTokens(t) {
      const inBefore = inputTokens;
      const outBefore = outputTokens;
      inputTokens = add(inputTokens, t.inputTokens);
      outputTokens = add(outputTokens, t.outputTokens);
      return inputTokens !== inBefore || outputTokens !== outBefore;
    },
    raiseCap(n) {
      if (!isCount(n) || n <= limit) return false;
      limit = n;
      return true;
    },
  };
}
