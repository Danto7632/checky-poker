// AC-3 (SS15 output rules 1-2, SS15-AC3 decider share, US26 AC2, SS3 G-7): reply text -> BotDecision over the
// golden replies in __golden__/replies.json (40: plain JSON, prose around it, code fences, all-in aliases, string
// amounts, no or unknown action, URLs in chat, over-long thought and chat, illegal "raise to 1", confidence out of
// range, empty texts, control and invisible characters, Japanese). Illegal amounts come back unchanged (the
// Worker's nearestLegal corrects them); no action -> E-LLM-PARSE, never a made-up decision.
import type { BotDecision } from '@checky/analysis';
import type { Lang } from '@checky/engine/protocol';
import { isCheckyError } from '@checky/engine/util';
import { describe, expect, it } from 'vitest';
import goldens from './__golden__/replies.json';
import { parseBotReply } from './parse';

interface Golden {
  id: string;
  lang: Lang;
  text: string;
  expect: { code: 'E-LLM-PARSE' } | Pick<BotDecision, 'action' | 'amount' | 'reason' | 'confidence' | 'chat'>;
}

const cases = goldens as Golden[];

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return isCheckyError(e) ? e.code : `not a CheckyError: ${String(e)}`;
  }
}

describe('parseBotReply goldens', () => {
  it('has at least 30 distinct cases covering both outcomes', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(cases.filter((c) => 'code' in c.expect).length).toBeGreaterThanOrEqual(5);
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    if ('code' in c.expect) {
      expect(codeOf(() => parseBotReply(c.text, { lang: c.lang }))).toBe('E-LLM-PARSE');
      return;
    }
    const d = parseBotReply(c.text, { lang: c.lang });
    expect(d).toEqual({ ...c.expect, source: 'llm', fallbackCode: null, usage: null });
  });
});

describe('output limits hold for every golden that parses', () => {
  it('chat <= 120 code points or null, reason 1..200 code points, confidence in [0, 1], integer or null amount', () => {
    for (const c of cases) {
      if ('code' in c.expect) continue;
      const d = parseBotReply(c.text, { lang: c.lang });
      if (d.chat !== null) {
        expect(Array.from(d.chat).length).toBeLessThanOrEqual(120);
        expect(d.chat).not.toBe('');
      }
      expect(Array.from(d.reason).length).toBeGreaterThan(0);
      expect(Array.from(d.reason).length).toBeLessThanOrEqual(200);
      expect(d.confidence).toBeGreaterThanOrEqual(0);
      expect(d.confidence).toBeLessThanOrEqual(1);
      expect(d.amount === null || Number.isInteger(d.amount)).toBe(true);
      expect(d.chat ?? '').not.toMatch(/https?:|www\.|\.com\b|\.io\b/);
    }
  });

  it('the parse error carries only its code (no reply text in the message)', () => {
    let err: unknown;
    try {
      parseBotReply('SECRET-REPLY-MARKER nothing to see', { lang: 'en' });
    } catch (e) {
      err = e;
    }
    expect(isCheckyError(err) && err.code).toBe('E-LLM-PARSE');
    expect(`${String(err)} ${JSON.stringify(err)} ${(err as Error).stack ?? ''}`).not.toContain('SECRET-REPLY-MARKER');
  });
});
