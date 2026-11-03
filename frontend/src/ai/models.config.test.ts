// AC-8 (SS19 rule 3, FS-HOST-4, FS-ARENA-1): per provider {id, label, default}[], exactly one default for each
// cloud provider, none for local (free input), local stays empty with VITE_FEATURE_LOCAL_LLM=false.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { models } from './models.config';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('models.list (A-AI-MODELS)', () => {
  it.each(['openai', 'anthropic', 'gemini'] as const)('%s: well-formed options with exactly one default', (p) => {
    const list = models.list(p);
    expect(list.length).toBeGreaterThan(0);
    expect(list.filter((m) => m.default)).toHaveLength(1);
    for (const m of list) {
      expect(Object.keys(m).sort()).toEqual(['default', 'id', 'label']);
      expect(m.id).toMatch(/^[a-z0-9][a-z0-9.:-]*$/);
      expect(m.label.length).toBeGreaterThan(0);
    }
    expect(new Set(list.map((m) => m.id)).size).toBe(list.length);
  });

  it('local has no list (the user types the model)', () => {
    expect(models.list('local')).toEqual([]);
  });

  it('defaults: Claude Haiku 5.5 (fastest for the 10 s bot deadline), Gemini 3.8 Flash, GPT-5 mini', () => {
    const def = (p: 'openai' | 'anthropic' | 'gemini') => models.list(p).find((m) => m.default)?.id;
    expect([def('openai'), def('anthropic'), def('gemini')]).toEqual(['gpt-5-mini', 'claude-haiku-5-5', 'gemini-3.8-flash']);
  });

  it('returns copies: editing one does not change the next call', () => {
    const a = models.list('anthropic');
    a[0]!.default = false;
    a.pop();
    expect(models.list('anthropic')).toHaveLength(3);
    expect(models.list('anthropic')[0]!.default).toBe(true);
  });

  it('VITE_FEATURE_LOCAL_LLM=false: local is still empty', async () => {
    vi.stubEnv('VITE_FEATURE_LOCAL_LLM', 'false');
    vi.resetModules();
    const fresh = await import('./models.config');
    expect(fresh.models.list('local')).toEqual([]);
  });
});
