// Narrowing helpers for provider JSON (type-aware no-unsafe-*: response bodies are `unknown` until checked).
import type { TokenUsage } from './chat';

export type Rec = Readonly<Record<string, unknown>>;

export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/** usage.<input>/<output> as non-negative integers, each null when missing or malformed. */
export function readUsage(json: unknown, input: string, output: string): TokenUsage {
  const u = isRec(json) ? json.usage : undefined;
  return isRec(u) ? { inputTokens: count(u[input]), outputTokens: count(u[output]) } : { inputTokens: null, outputTokens: null };
}
