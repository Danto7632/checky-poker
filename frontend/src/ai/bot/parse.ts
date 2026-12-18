// LLM reply text -> BotDecision (bot.io.v1, SS15 rule 1). Lenient about the wrapping, strict about the action:
//   - JSON: the whole text first, then the span from the first "{" to the last "}" (prose around it, a ```json
//     fence) — the legacy extractJson approach (backend ai.service.ts:21-39). The result is `unknown` until each
//     field is checked (type-aware no-unsafe-*).
//   - action: lower-cased, white space removed; all-in / all_in / shove / jam mean allin. No action we can read ->
//     E-LLM-PARSE. The legacy code played "check" here; a made-up decision is the Worker's job (rule bot fallback,
//     source 'fallback'), never the parser's.
//   - amount: a number or a numeric string (thousands commas allowed), floored; null for fold/check/call and when
//     missing. An out-of-range amount is returned as is: the Worker's nearestLegal corrects it (SS15-AC3).
//   - confidence: a number clamped to [0, 1], otherwise 0.5.
//   - chat / reason: sanitizeBotText, then <= DV11 / <= DV13 code points. Empty chat -> null; empty reason -> a fixed
//     "no reason" line in the table language, so a revealed thought is never blank.
import { defaults } from '@/config';
import type { BotDecision, BotInput } from '@checky/analysis';
import type { EngineActionType, Lang } from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import { isRec, type Rec } from '../providers/read';
import { sanitizeBotText } from './sanitize';

const ACTIONS: Readonly<Record<string, EngineActionType>> = {
  fold: 'fold',
  check: 'check',
  call: 'call',
  bet: 'bet',
  raise: 'raise',
  allin: 'allin',
  'all-in': 'allin',
  all_in: 'allin',
  shove: 'allin',
  jam: 'allin',
};

const NO_REASON: Readonly<Record<Lang, string>> = { en: 'No reason given.', ja: '理由なし', ko: 'No reason given.' };

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function tryJson(text: string): Rec | null {
  try {
    const v: unknown = JSON.parse(text);
    return isRec(v) ? v : null;
  } catch {
    return null;
  }
}

function extractJson(raw: string): Rec | null {
  const text = raw.trim();
  const whole = tryJson(text);
  if (whole !== null) return whole;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start === -1 || end <= start ? null : tryJson(text.slice(start, end + 1));
}

function readAction(v: unknown): EngineActionType | null {
  if (typeof v !== 'string') return null;
  const key = v.toLowerCase().replace(/\s+/g, '');
  return Object.hasOwn(ACTIONS, key) ? (ACTIONS[key] ?? null) : null;
}

function readAmount(v: unknown): number | null {
  let n: number | null = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    const s = v.trim().replace(/,/g, '');
    if (NUMERIC.test(s)) n = Number(s);
  }
  return n !== null && Number.isFinite(n) ? Math.floor(n) : null;
}

function readConfidence(v: unknown): number {
  return typeof v === 'number' && !Number.isNaN(v) ? Math.min(1, Math.max(0, v)) : 0.5;
}

/**
 * Throws CheckyError('E-LLM-PARSE') when no action can be read. `usage` is null here; the decider fills in what the
 * provider reported.
 */
export function parseBotReply(text: string, input: Pick<BotInput, 'lang'>): BotDecision {
  const json = extractJson(text);
  const action = json === null ? null : readAction(json.action);
  if (json === null || action === null) throw new CheckyError('E-LLM-PARSE');
  const chat = typeof json.chat === 'string' ? sanitizeBotText(json.chat, defaults.DV11.maxLen) : '';
  const reason = typeof json.reason === 'string' ? sanitizeBotText(json.reason, defaults.DV13) : '';
  return {
    action,
    amount: action === 'fold' || action === 'check' || action === 'call' ? null : readAmount(json.amount),
    reason: reason === '' ? NO_REASON[input.lang] : reason,
    confidence: readConfidence(json.confidence),
    chat: chat === '' ? null : chat,
    source: 'llm',
    fallbackCode: null,
    usage: null,
  };
}
