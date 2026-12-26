// Bot input assembly and bot decisions inside the Worker (bot.io.v1, SS14-SS15, story 1-1 AC-14 + 3-1).
//
// A BotInput is built ONLY from projectView(table, {kind: 'bot', seat}) — the bot's own seat view, human seats named
// 'Seat N' (bot_names) — and passes verifyView like every other exit, so no other seat's private card can reach a bot
// (D7, SC9). Rule bots are decided right here, in the Worker. LLM bots go to the main thread as W.BOT_REQ (the shell);
// their answer comes back as W.BOT_RESULT, which is untrusted input from the Worker's point of view and is checked here
// before the table sees it. Whatever decides, the table gets a TableBotDecision: action and amount (nearestLegal
// corrects them in the reducer), the thought, the chat line, the metrics the bot was given (as MetricsLite) and, for a
// rule move made in the LLM's place, the fallback code.
import { computeMetrics, decideRuleBot, type BotDecision, type BotInput, type DecisionMetrics } from '@checky/analysis';
import { verifyView } from '@checky/engine/projection';
import { ENGINE_ACTION_TYPES, ERROR_CODES, type EngineActionType, type ErrorCode, type MetricsLite, type PlayerView } from '@checky/engine/protocol';
import type { TableBotDecision, TableState, Viewer } from '@checky/engine/table';
import type { Rng } from '@checky/engine/util';

/** The projection function. Injectable only so the T-003 mutation test can prove verifyView guards every exit. */
export type Project = (table: TableState, viewer: Viewer) => PlayerView;

export interface BotBrain {
  decideRuleBot: (input: BotInput, rng: Rng) => BotDecision;
  computeMetrics: typeof computeMetrics;
}

export const defaultBrain: BotBrain = { decideRuleBot, computeMetrics };

/** bot.io.v1 chatTail text limit. Human lines are already <= chatMaxLen (200) and bot lines <= 120; this is a ceiling. */
const CHAT_TAIL_TEXT_MAX = 200;

const isEngineAction = (a: string): a is EngineActionType => (ENGINE_ACTION_TYPES as readonly string[]).includes(a);
const isErrorCode = (v: unknown): v is ErrorCode => typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);

/** DecisionMetrics -> MetricsLite, field by field as bot.io.v1 worker_rules says (Q-001, PH-13, F-JN-01). */
export function toMetricsLite(m: DecisionMetrics): MetricsLite {
  return {
    equity: m.equity.value,
    opponents: m.equity.opponents,
    method: m.equity.method,
    samples: m.equity.samples,
    halfWidth95: m.equity.halfWidth95,
    exact: m.equity.method === 'exact',
    potOdds: m.potOdds === null ? null : [m.potOdds.pot, m.potOdds.call],
    required: m.requiredEquity,
    spr: m.spr,
    position: m.position.label,
    inPosition: m.position.inPosition,
  };
}

/**
 * The chat tail a bot reads (bot.io.v1 chatTail, R1-L4): the last botChatTail human and bot lines, never system lines.
 * Speakers are labels, never nicknames — a bot line keeps the bot's name, a seated human is 'Seat N' (the screen's
 * seat.sr number), a guest who only watches is 'Guest'. Text is passed as it was said.
 */
export function chatTailOf(table: TableState): BotInput['chatTail'] {
  return table.chatTail
    .filter((l) => l.kind === 'human' || l.kind === 'bot')
    .slice(-table.config.botChatTail)
    .map((l) => ({
      from: l.kind === 'bot' ? l.name : l.seat === null ? 'Guest' : `Seat ${l.seat + 1}`,
      kind: l.kind === 'bot' ? ('bot' as const) : ('human' as const),
      text: [...l.text].slice(0, CHAT_TAIL_TEXT_MAX).join(''),
    }));
}

export function buildBotInput(table: TableState, seat: number, project: Project, brain: BotBrain, rng: Rng): BotInput {
  const viewer: Viewer = { kind: 'bot', seat };
  const view = project(table, viewer);
  verifyView(view, table, viewer);
  const legal = view.me.legal;
  const spec = table.seats[seat]?.bot;
  if (legal === null || spec === null || spec === undefined) throw new RangeError('buildBotInput: not a bot on turn');
  return {
    v: 1,
    seat,
    view,
    legal,
    metrics: brain.computeMetrics(view, { precision: 'bot', rng }),
    style: spec.style,
    lang: table.config.lang,
    name: spec.label,
    model: spec.engine === 'llm' && spec.provider !== null && spec.model !== null ? { provider: spec.provider, model: spec.model } : null,
    chatTail: chatTailOf(table),
    // This hand's own decisions only (sealed memory); blinds are not decisions (R0-L5).
    myPriorThoughts: (table.bots.seats[seat]?.decisions ?? []).flatMap((d) =>
      isEngineAction(d.action) ? [{ street: d.street, action: d.action, amount: d.amount, thought: d.thought }] : [],
    ),
  };
}

/**
 * The rule bot's decision as the table takes it. `fallbackCode` non-null = it plays in an LLM's place (US28). A rule-
 * bot failure answers null: the reducer then plays nearestLegal's safe row, the shell reports E-ACT-ILLEGAL.
 */
export function decideInWorker(input: BotInput, brain: BotBrain, rng: Rng, fallbackCode: ErrorCode | null = null): TableBotDecision | null {
  let d: BotDecision;
  try {
    d = brain.decideRuleBot(input, rng);
  } catch {
    return null;
  }
  return { action: d.action, amount: d.amount, thought: d.reason, chat: d.chat, metrics: toMetricsLite(input.metrics), fallbackCode };
}

/** A W.BOT_RESULT `decision` that passed the Worker's check: what the table needs from an LLM BotDecision. */
export interface LlmAnswer {
  action: EngineActionType;
  amount: number | null;
  reason: string;
  chat: string | null;
}

/**
 * Trust boundary for an LLM answer (it crossed the main thread): the fields the table uses must have their contract
 * types — an engine action, a finite amount or null, a string reason, a string or null chat. Lengths are cut later by
 * the reducer (thoughtMaxLen, botChatMaxLen) and the amount is corrected by nearestLegal, so they are not refused
 * here. Anything else -> null (the caller plays the rule bot with E-LLM-PARSE).
 * Example: {action: 'raise', amount: 1, reason: 'x', chat: null, ...} -> accepted; {action: 'jump'} -> null.
 */
export function parseLlmAnswer(raw: unknown): LlmAnswer | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const { action, amount, reason, chat } = r;
  if (typeof action !== 'string' || !isEngineAction(action)) return null;
  if (!(amount === null || amount === undefined || (typeof amount === 'number' && Number.isFinite(amount)))) return null;
  if (typeof reason !== 'string') return null;
  if (!(chat === null || chat === undefined || typeof chat === 'string')) return null;
  return { action, amount: amount ?? null, reason, chat: chat ?? null };
}

/** What W.BOT_RESULT.code may be: a contract ErrorCode, or null. */
export const resultCode = (v: unknown): ErrorCode | null | undefined => (v === null ? null : isErrorCode(v) ? v : undefined);
