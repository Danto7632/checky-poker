// I-17 createLlmBotDecider (A-AI-BOT, SS15): one LLM bot decision = one request with the host's key, on the host's
// main thread. The session bridge (3-1) calls decide() for each W.BOT_REQ and owns everything around it: the 10 s
// deadline (DV9, it aborts our signal), the rule-bot fallback, nearestLegal, dropping chat when bot chatter is off,
// sealing the thought. This file only asks, answers, or fails with a code:
//   resolve  -> BotDecision {source 'llm', fallbackCode null, usage from the reply}
//   reject   -> CheckyError(E-LLM-*)       (the Worker plays the rule bot with that fallbackCode)
//   reject   -> AbortError (DOMException)  (the caller aborted; it has already moved on)
//   reject   -> RangeError                 (caller bug: decide() for a bot without an LLM model)
//
// Order of checks, all before any request: aborted -> cap (E-LLM-CAP + N-LLM-CAP once per cap) -> bot blocked
// (E-LLM-AUTH) -> chat() pre-checks (no key E-LLM-NO-KEY, unsafe key, local off) -> one POST -> parse.
// No retry and no second request for chat; nothing is called unless decide() is (no prefetch, AC-15).
//
// Blocking (SS15 rule 5, A-AI-BOT rules "401/403 or the workspace 400", lead R2-L8): a bot is `seat|provider|model`.
// Two refusals of the key in a row block it: E-LLM-AUTH (401, Gemini key-invalid 400, a key that cannot go in a
// header), a 403, or the Anthropic workspace 400. Later decisions answer E-LLM-AUTH with no request, and N-LLM-KEY
// {provider, seat} is announced once. Any 2xx resets the count. Every other failure only replaces that one decision
// and neither counts nor resets: 404, any other 400 or 4xx, 429, 5xx, network, timeout, a stalled 400 body. An
// "other 400" can depend on the request text, and the prompt carries participants' chat, so counting it would let
// one chat line turn the host's LLM bot into a rule bot for the rest of the room under a "key rejected" notice.
// Replacing (or removing) that provider's key unblocks (D-S15): the decider remembers a fingerprint of the key,
// never the key.
//
// State is per instance = per room (M17S-17): counts, cap and blocks never cross rooms. Only numbers and strings
// are kept: a BotInput (it holds the bot's hole cards) lives for one decide() call and is never stored (AC-17, D29).
// An aborted call announces nothing; the request it already sent still counts as a call (R0-L12 row).
import { defaults } from '@/config';
import type { AbortSignalLike, BotDecider, BotDecision, BotInput, DeciderEvent } from '@checky/analysis';
import type { ProviderId, SeatIndex } from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import { keyFingerprint } from '../keys/key-store';
import { chat, type ChatResult } from '../providers/chat';
import { PROVIDER_SPECS } from '../providers/registry';
import { parseBotReply } from './parse';
import { buildBotPrompt } from './prompt';
import { createUsageMeter } from './usage';

export interface LlmDeciderOpts {
  /** Calls per room before every LLM bot plays by rules (DV10 = 300). */
  cap?: number;
}

/** Consecutive key failures that block a bot (SS15 rule 5). */
const KEY_STRIKES = 2;

// ponytail: one output-token cap for every provider and model, sized for the reply JSON (reason <= 200 + chat <=
// 120 characters, about 400 tokens in Japanese) with room for a little reasoning; move it into PROVIDER_SPECS per
// provider if the real-key checklist shows a reasoning model spending it all before the JSON (empty text ->
// E-LLM-PARSE) or timing out at 10 s.
const BOT_MAX_TOKENS = 1024;

/** The provider refused the key itself (counts toward a block), as opposed to refusing this one request. */
const keyRefused = (r: Extract<ChatResult, { ok: false }>): boolean => r.code === 'E-LLM-AUTH' || r.status === 403 || r.hint === 'anthropic_workspace';

const abortError = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');
const isProvider = (p: unknown): p is ProviderId => typeof p === 'string' && Object.hasOwn(PROVIDER_SPECS, p);

/** Reports a listener's own failure without letting it stop the other listeners or the decision. */
function report(err: unknown): void {
  if (typeof globalThis.reportError === 'function') globalThis.reportError(err);
}

export function createLlmBotDecider(opts: LlmDeciderOpts = {}): BotDecider {
  const meter = createUsageMeter(opts.cap ?? defaults.DV10);
  const listeners = new Set<(e: DeciderEvent) => void>();
  /** bot -> consecutive key failures, with the key fingerprint they were made with. */
  const strikes = new Map<string, { n: number; fp: number | null }>();
  /** bot -> fingerprint of the key in use when it was blocked. */
  const blocked = new Map<string, number | null>();
  let capAnnounced = false;

  const emit = (e: DeciderEvent): void => {
    for (const cb of [...listeners]) {
      try {
        cb(e);
      } catch (err) {
        report(err);
      }
    }
  };
  const emitUsage = (): void => emit({ t: 'usage', usage: meter.snapshot() });

  /** A key failure with fingerprint `fp`. A failure with a different key starts the count again. */
  const strike = (bot: string, fp: number | null, provider: ProviderId, seat: SeatIndex): void => {
    const prev = strikes.get(bot);
    const n = prev !== undefined && prev.fp === fp ? prev.n + 1 : 1;
    if (n < KEY_STRIKES) {
      strikes.set(bot, { n, fp });
      return;
    }
    strikes.delete(bot);
    blocked.set(bot, fp);
    emit({ t: 'notice', code: 'N-LLM-KEY', p: { provider, seat } });
  };

  async function decide(input: BotInput, signal: AbortSignalLike): Promise<BotDecision> {
    if (signal.aborted) throw abortError();
    const llm = input.model;
    if (llm === null || !isProvider(llm.provider)) throw new RangeError('decide: the bot has no LLM model');
    const { provider, model } = llm;
    const seat = input.seat;

    if (meter.atCap()) {
      if (!capAnnounced) {
        capAnnounced = true;
        emit({ t: 'notice', code: 'N-LLM-CAP', p: { cap: meter.snapshot().cap } });
      }
      throw new CheckyError('E-LLM-CAP');
    }

    const bot = `${seat}|${provider}|${model}`;
    // The key this request will use (fingerprint only). A block made with another key is lifted (D-S15).
    const fp = keyFingerprint(provider);
    if (blocked.has(bot)) {
      if (blocked.get(bot) === fp) throw new CheckyError('E-LLM-AUTH');
      blocked.delete(bot);
    }

    // From here to fetch everything runs synchronously, so the cap check above and the count in onSend cannot be
    // split by another decide() (no request over the cap even with two bots asking at once).
    const r = await chat({
      provider,
      model,
      messages: buildBotPrompt(input),
      maxTokens: BOT_MAX_TOKENS,
      timeoutMs: defaults.DV9,
      signal,
      onSend: () => {
        meter.count(provider);
        emitUsage();
      },
    });
    // Tokens were spent even if the caller has given up on this decision.
    if (r.ok && meter.addTokens(r.usage)) emitUsage();
    if (signal.aborted) throw abortError();

    if (!r.ok) {
      if (keyRefused(r)) strike(bot, fp, provider, seat);
      throw new CheckyError(r.code);
    }
    // A 2xx means the key works, whether or not the text parses.
    strikes.delete(bot);
    return { ...parseBotReply(r.text, input), usage: r.usage };
  }

  return {
    decide,
    usage: () => meter.snapshot(),
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    setCap(n) {
      if (!meter.raiseCap(n)) return;
      capAnnounced = false;
      emitUsage();
    },
  };
}
