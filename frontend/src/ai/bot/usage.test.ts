// AC-6 (A-AI-USAGE, SS15 rules 6-7, US22 AC3-AC4): calls and per-provider counts, the cap, token totals that stay
// null until a reply reports them, a cap that only goes up, and copies out.
import { describe, expect, it } from 'vitest';
import { createUsageMeter } from './usage';

describe('createUsageMeter', () => {
  it('starts empty with the given cap; token totals are null until reported', () => {
    expect(createUsageMeter(300).snapshot()).toEqual({
      calls: 0,
      cap: 300,
      inputTokens: null,
      outputTokens: null,
      byProvider: { openai: 0, anthropic: 0, gemini: 0, local: 0 },
    });
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('refuses cap %s (caller bug)', (cap) => {
    expect(() => createUsageMeter(cap)).toThrow(RangeError);
  });

  it('counts calls per provider and reaches the cap at calls >= cap (cap 0 = no call at all)', () => {
    const m = createUsageMeter(3);
    m.count('openai');
    m.count('anthropic');
    expect(m.atCap()).toBe(false);
    m.count('openai');
    expect(m.atCap()).toBe(true);
    expect(m.snapshot()).toMatchObject({ calls: 3, byProvider: { openai: 2, anthropic: 1, gemini: 0, local: 0 } });
    expect(createUsageMeter(0).atCap()).toBe(true);
  });

  it('adds only reported tokens and says whether a total changed', () => {
    const m = createUsageMeter(10);
    expect(m.addTokens({ inputTokens: null, outputTokens: null })).toBe(false);
    expect(m.snapshot()).toMatchObject({ inputTokens: null, outputTokens: null });
    expect(m.addTokens({ inputTokens: 12, outputTokens: null })).toBe(true);
    expect(m.snapshot()).toMatchObject({ inputTokens: 12, outputTokens: null });
    expect(m.addTokens({ inputTokens: 3, outputTokens: 7 })).toBe(true);
    expect(m.snapshot()).toMatchObject({ inputTokens: 15, outputTokens: 7 });
    expect(m.addTokens({ inputTokens: 0, outputTokens: 0 })).toBe(false);
  });

  it('a reported 0 still turns null into a number', () => {
    const m = createUsageMeter(10);
    expect(m.addTokens({ inputTokens: 0, outputTokens: null })).toBe(true);
    expect(m.snapshot()).toMatchObject({ inputTokens: 0, outputTokens: null });
  });

  it('the cap only goes up, by integers', () => {
    const m = createUsageMeter(3);
    for (const n of [3, 2, 0, -1, 3.5, Number.NaN, 2 ** 53]) expect(m.raiseCap(n)).toBe(false);
    expect(m.snapshot().cap).toBe(3);
    expect(m.raiseCap(6)).toBe(true);
    expect(m.snapshot().cap).toBe(6);
  });

  it('snapshots are copies', () => {
    const m = createUsageMeter(5);
    const s = m.snapshot();
    s.calls = 99;
    s.byProvider.openai = 99;
    expect(m.snapshot()).toMatchObject({ calls: 0, byProvider: { openai: 0 } });
  });
});
