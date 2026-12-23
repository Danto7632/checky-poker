// coach (A-AI-COACH, I-20, SS22, US34 AC1-AC5, US40 AC1): an LLM explanation of my decisions in one hand record.
//
//   record -> my decisions (or `focus`) -> metricsAt for each (display precision) -> one request (45 s, no retry,
//   the 2-2 chat() path and key) -> JSON items -> clean-up -> filterCoaching -> result
//
// Results (never rejects for a provider or parse failure — the review screen keeps its numbers either way, US34 AC4):
//   {items: [{actionIndex, text, filtered}], hiddenAll: false}   text = the kept sentences; filtered = how many were
//                                                                dropped from that item (E-COACH-FILTERED inline)
//     + limited: {covered, total}   only when fewer decisions went out than were asked (R3-L6): the first `covered`
//                                   in hand order of the `total` asked; the screen says so in one line
//   {code: 'E-COACH-MOSTLY-FILTERED'}   more than half of all sentences dropped: show nothing, offer "try again"
//   {code: E-LLM-*}                     no key (no request), refused, timed out, unreadable reply (E-LLM-PARSE)
// Throws RangeError (no request) for a caller bug: a record without any decision of mine (arena, spectator, or I only
// posted a blind), a `focus` index that is not one of my decisions, or a record whose first decision alone overflows
// the prompt cap even with nothing but that decision's own log entry (only a record outside the record limits can,
// e.g. a bot name far over 24 code points).
//
// Size (R3-L6, SEC-R3-03): one request covers at most COACH_DECISIONS_MAX decisions, the first ones in hand order, and
// its user message (the hand data) at most COACH_PROMPT_MAX UTF-16 code units. Over the cap, the action log is cut
// after the last decision kept (later actions cannot change an earlier decision; pots, showdown and end stacks stay),
// then decisions are dropped from the end. If not even the first decision fits so (one late decision of a long hand —
// lead R4 N3), the log is cut before it too: the longest run of entries ending at that decision that fits, marked
// earlierActionsOmitted; its numbers (pot odds, SPR, effective stack) are in its own entry, so the log is context.
// Measured (ml.md RC3.3, R4): a normal hand is about 2.8k; a 500-action hand's log alone is 37k, all its 249 decisions
// 103k, and their metrics 4.8 s of main thread (40: 0.8 s).
//
// - Input = my own record + computed numbers only (B-S4): no other person's name, no card the record does not hold,
//   no bot thought or chat, no key. A shared record works the same way: its Hero decisions are mine (US40).
// - Separate from the room's bot decider: no usage count, no cap (D-S22). Nothing is stored here: saving the
//   coaching (hands.attachCoaching) and "do not ask twice" (US34 AC5) are the app's (4-1 / 4-3).
// - The reply text is cleaned like bot text (sanitizeBotText: control and invisible characters, links — kickoff L6)
//   before the number check, so the filter judges exactly what the screen will show.
// - Each decision is sampled with createDecisionRng(record.id, actionIndex), the Rng the metrics Worker uses for
//   CalcGrid, so a Monte Carlo win chance in the text is the one on screen (SS22 rule 2, Thomas R3 M2).
// ponytail: the metrics for the coached decisions are computed on the main thread (display precision, one metricsAt
// per decision, at most 40): 0.8 s heads-up and 1.8 s at the worst — 40 six-handed preflop Monte Carlo spots,
// coach.bench.test.ts on an M3 Pro (ml.md R4); a phone is several times slower (not measured). Move them into the
// metrics Worker if a coach click shows a long task on V-02 (W6) or the decision cap is raised.
// ponytail: the coach always uses the default exact budget, while a Worker that saw a slow exact spot (E-ANL-SLOW)
// lowers its own, so on such a device a spot can be exact here and an estimate on screen (still within its ± band);
// pass the screen's DecisionMetrics into coach (contract change, A-AI-COACH) if a field report shows that gap.
// ponytail: one output-token cap (2,048) for every provider and model, like the bot's 1,024; move it into
// PROVIDER_SPECS per provider if the real-key checklist shows a reasoning model spending it before the JSON.
import { defaults } from '@/config';
import { filterCoaching, metricsAt } from '@checky/analysis';
import type { HandRecordV1 } from '@checky/engine/record';
import type { Lang, ProviderId } from '@checky/engine/protocol';
import { RECORD_LIMITS } from '@checky/engine/util';
import { sanitizeBotText } from '../bot/sanitize';
import { createDecisionRng } from '../metrics/rng';
import { chat, type ChatMessage } from '../providers/chat';
import type { LlmErrorCode } from '../providers/classify';
import { isRec } from '../providers/read';
import { allowedNumbers, buildCoachPrompt, type CoachDecision } from './prompt';

export interface CoachOpts {
  provider: ProviderId;
  model: string;
  /** The UI language: the explanation is written in it. */
  lang: Lang;
  /** Only these of my decisions (action indexes); all of them when absent. */
  focus?: readonly number[];
}

export interface CoachItem {
  actionIndex: number;
  text: string;
  filtered: number;
}

export type CoachErrorCode = LlmErrorCode | 'E-LLM-PARSE' | 'E-COACH-MOSTLY-FILTERED';
/** R3-L6: present only when the request covered fewer decisions than were asked. */
export interface CoachLimit {
  /** How many decisions went out: the first ones in hand order. */
  covered: number;
  /** How many were asked (my decisions, or the distinct `focus` indexes). */
  total: number;
}
export type CoachResult = { items: CoachItem[]; hiddenAll: false; limited?: CoachLimit } | { code: CoachErrorCode };

const COACH_MAX_TOKENS = 2048;
/**
 * Per item, in code points: the saved coaching text limit (RECORD_LIMITS.coachingText = 1000, which storage's import
 * check holds a file to). Three short sentences fit many times over; a runaway answer is cut, before the number check
 * and again after the kept sentences are joined (joining with spaces can add one per split, e.g. at '。').
 */
const ITEM_MAX = RECORD_LIMITS.coachingText;
/** R3-L6 (lead decision): decisions one request explains, the first ones in hand order. */
export const COACH_DECISIONS_MAX = 40;
/**
 * R3-L6: the user message's size cap in UTF-16 code units (about 8-10k tokens). 12 times a normal hand; a 40-decision
 * request fits whole unless the hand's log is long (500 actions: 37k), and then the cut log does.
 */
export const COACH_PROMPT_MAX = 32_768;

/** My decisions: my actions other than blind posts, up to and including my fold (the ones metricsAt accepts). */
export function myDecisions(record: HandRecordV1): number[] {
  const me = record.me.seat;
  if (me === null || record.me.holeCards === null) return [];
  const out: number[] = [];
  for (const a of record.actions) {
    if (a.seat !== me || a.type === 'post_sb' || a.type === 'post_bb') continue;
    out.push(a.i);
    if (a.type === 'fold') break;
  }
  return out;
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** {items:[{actionIndex, text}]} from the reply, lenient about prose or a code fence around it; null if unreadable. */
function readItems(raw: string, wanted: readonly number[]): { actionIndex: number; text: string }[] | null {
  const text = raw.trim();
  let json = tryJson(text);
  if (!isRec(json)) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    json = start === -1 || end <= start ? undefined : tryJson(text.slice(start, end + 1));
  }
  if (!isRec(json) || !Array.isArray(json.items)) return null;
  const seen = new Set<number>();
  const items: { actionIndex: number; text: string }[] = [];
  for (const it of json.items as unknown[]) {
    if (!isRec(it) || typeof it.text !== 'string' || typeof it.actionIndex !== 'number') continue;
    const at = it.actionIndex;
    if (!wanted.includes(at) || seen.has(at)) continue; // an index we did not ask about, or a repeat
    seen.add(at);
    items.push({ actionIndex: at, text: it.text });
  }
  return items.length === 0 ? null : items.sort((a, b) => wanted.indexOf(a.actionIndex) - wanted.indexOf(b.actionIndex));
}

/**
 * The request for the longest hand-order prefix of `decisions` that fits COACH_PROMPT_MAX: with the whole log if
 * that fits, else with the log cut after the last decision kept. If not even the first decision fits that way, that
 * decision alone with the longest log run ending at it that fits (N3). null only if its own entry alone overflows.
 */
function fitPrompt(record: HandRecordV1, decisions: readonly CoachDecision[], lang: Lang): { kept: CoachDecision[]; messages: ChatMessage[] } | null {
  const fits = (m: ChatMessage[]): boolean => m[1]!.content.length <= COACH_PROMPT_MAX;
  const whole = buildCoachPrompt(record, decisions, lang);
  if (fits(whole)) return { kept: [...decisions], messages: whole };
  for (let n = decisions.length; n >= 1; n -= 1) {
    const kept = decisions.slice(0, n);
    const messages = buildCoachPrompt(record, kept, lang, kept[n - 1]!.actionIndex + 1);
    if (fits(messages)) return { kept, messages };
  }
  // N3: cut the front too. The message only shrinks as `from` grows, so a binary search finds the smallest `from`
  // (most context) that fits in about log2(500) = 9 builds.
  const first = decisions[0]!;
  const to = first.actionIndex + 1;
  const at = (from: number): ChatMessage[] => buildCoachPrompt(record, [first], lang, to, from);
  if (!fits(at(first.actionIndex))) return null;
  let lo = 1; // from = 0 is the whole prefix, which did not fit above
  let hi = first.actionIndex;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(at(mid))) hi = mid;
    else lo = mid + 1;
  }
  return { kept: [first], messages: at(lo) };
}

export async function coach(record: HandRecordV1, opts: CoachOpts): Promise<CoachResult> {
  const mine = myDecisions(record);
  if (mine.length === 0) throw new RangeError('coach: the record has no decision of mine');
  const asked = opts.focus === undefined ? mine : [...new Set(opts.focus)];
  if (asked.length === 0 || asked.some((i) => !mine.includes(i))) throw new RangeError('coach: focus is not a decision of mine');

  // The first COACH_DECISIONS_MAX in hand order, computed before the size fit (which keeps a prefix of them).
  const first = [...asked].sort((a, b) => a - b).slice(0, COACH_DECISIONS_MAX);
  const decisions: CoachDecision[] = first.map((actionIndex) => ({ actionIndex, metrics: metricsAt(record, actionIndex, createDecisionRng(record.id, actionIndex)) }));
  const fit = fitPrompt(record, decisions, opts.lang);
  if (fit === null) throw new RangeError('coach: the record is too large for one request');
  const covered = new Set(fit.kept.map((d) => d.actionIndex));
  const targets = asked.filter((i) => covered.has(i)); // the reply is read in the asked order
  const r = await chat({
    provider: opts.provider,
    model: opts.model,
    messages: fit.messages,
    maxTokens: COACH_MAX_TOKENS,
    timeoutMs: defaults.coachTimeoutMs,
  });
  if (!r.ok) return { code: r.code };
  const items = readItems(r.text, targets);
  if (items === null) return { code: 'E-LLM-PARSE' };

  const allowed = allowedNumbers(record, fit.kept);
  const join = opts.lang === 'ja' ? '' : ' ';
  let total = 0;
  let dropped = 0;
  const out = items.map(({ actionIndex, text }): CoachItem => {
    const { sentences } = filterCoaching(sanitizeBotText(text, ITEM_MAX), allowed, opts.lang);
    const kept = sentences.filter((s) => s.kept);
    total += sentences.length;
    dropped += sentences.length - kept.length;
    const shown = [...kept.map((s) => s.text).join(join)].slice(0, ITEM_MAX).join('');
    return { actionIndex, text: shown, filtered: sentences.length - kept.length };
  });
  if (total === 0) return { code: 'E-LLM-PARSE' }; // items with no words at all: nothing to show
  if (dropped * 2 > total) return { code: 'E-COACH-MOSTLY-FILTERED' };
  return targets.length < asked.length ? { items: out, hiddenAll: false, limited: { covered: targets.length, total: asked.length } } : { items: out, hiddenAll: false };
}
