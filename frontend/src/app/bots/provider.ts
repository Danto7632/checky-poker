// Provider names and avatar initials for bots (components.md section 6, ui-spec T-04). GPT, Claude and Gemini are brand
// names shown as they are in every UI language; "Local" is a word, so it comes from the dictionary. A bot without a
// provider (an llm spec decoded from a share link — M17S-08) shows plain "AI". Also the one "which saved keys count"
// rule (keyedProviders) that every AI entry point reads.
import type { BotEngine, BotSpec, ProviderId } from '@checky/engine/protocol';
import { flags } from '@/config';
import type { AiApi } from '../game-services';
import type { TFunction } from '../i18n/useT';

/** Provider order of every AI entry point: the practice AI bot takes the first with a key (D-33-4, PR-01). */
export const PROVIDER_ORDER: readonly ProviderId[] = ['openai', 'anthropic', 'gemini', 'local'];

/**
 * Providers with a usable saved key, in PROVIDER_ORDER — the single "has a key" rule of the "+" AI item
 * (bots/useBotTable), AddBotSheet, PR-01 and A-01 (the last two then leave Local out in any build: no model list).
 * A saved Local entry counts only while VITE_FEATURE_LOCAL_LLM is on. A flag-off build cannot call it
 * (E-LLM-LOCAL-BLOCKED) and K-01 shows no Local card, so an entry a flag-on build stored earlier is no key here
 * (MS-R2 run 2 D-5: the "+" item claimed a key and opened AddBotSheet with no provider).
 * Expected: flag off + only {local} saved -> []; flag on -> ['local']; {openai, local} with the flag off -> ['openai'].
 */
export function keyedProviders(ai: AiApi): ProviderId[] {
  const saved = new Set(ai.keys.list().map((k) => k.provider));
  return PROVIDER_ORDER.filter((p) => saved.has(p) && (p !== 'local' || flags.FEATURE_LOCAL_LLM));
}

/** The AI an entry point that picks for the user would use: a provider and its default model (D-33-4, D-43-9). */
export interface AiChoice {
  provider: ProviderId;
  model: string;
  label: string;
}

/**
 * The first keyed provider (keyedProviders order, so the D-5 rule) WITHOUT Local, with its models.list default; null
 * when there is none. Local is left out in every build: it has no model list, so there is no model to pick (design-pre
 * §11.3 for PR-01 and A-01, w5-r3-design-pre §4 for coaching). Practice AI bots (PR-01) and the review's coaching
 * (V-02 CoachPanel, SH-02 "Get an AI verdict") read this one function.
 * Expected: {local, gemini} -> Gemini · its default model; only {local} -> null (shown as "no key").
 */
export function firstAiChoice(ai: AiApi | null): AiChoice | null {
  if (ai === null) return null;
  for (const provider of keyedProviders(ai)) {
    if (provider === 'local') continue;
    const def = ai.models.list(provider).find((m) => m.default);
    if (def !== undefined) return { provider, model: def.id, label: def.label };
  }
  return null;
}

const BRAND: Partial<Record<ProviderId, string>> = { openai: 'GPT', anthropic: 'Claude', gemini: 'Gemini' };

/** Short display name for badges and the practice "Uses {provider} · {model}" line. */
export function providerName(provider: ProviderId, t: TFunction): string {
  return BRAND[provider] ?? t('bot.provider.local');
}

const INITIAL: Record<ProviderId, string> = { openai: 'G', anthropic: 'C', gemini: 'Ge', local: 'L' };

/** BotAvatar letters: rule "H", llm by provider, llm without one "AI". */
export function botInitial(engine: BotEngine, provider: ProviderId | null): string {
  if (engine === 'rule') return 'H';
  return provider === null ? 'AI' : INITIAL[provider];
}

const LABEL_MAX = 24;

/** A model label as a bot name: <= 24 code points (BotSpec.label). */
export function botLabel(label: string): string {
  return [...label].slice(0, LABEL_MAX).join('');
}

/** Names stay told apart on one table: a second "GPT-5 mini" becomes "GPT-5 mini 2" (still <= 24 code points). */
export function distinctLabels(bots: readonly BotSpec[]): BotSpec[] {
  const used = new Set<string>();
  return bots.map((b) => {
    let label = b.label;
    for (let n = 2; used.has(label); n += 1) {
      const tail = ` ${n}`;
      label = [...b.label].slice(0, LABEL_MAX - tail.length).join('') + tail;
    }
    used.add(label);
    return { ...b, label };
  });
}
