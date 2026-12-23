// Story 5-2 AC-6 (US23 AC5, D23, lead R2-L9): the local model with the build flag on and off, through the public ai
// surface. Release and preview builds set VITE_FEATURE_LOCAL_LLM=false (vite.config.ts RELEASE_DEFAULTS, Andrew); the
// code default stays on. With the flag off, every path that could reach a loopback model ends before fetch with
// E-LLM-LOCAL-BLOCKED (byok.providers.v1 pre_checks ②), even with a saved local endpoint; with it on, those same calls
// go to the loopback endpoint and nowhere else.
//
// The two builds are simulated by a getter over the real `flags` object (`@/config` mocked to forward every other
// field): chat() reads flags.FEATURE_LOCAL_LLM at call time, so one module graph can be asked both ways. The env ->
// flag mapping itself (`VITE_FEATURE_LOCAL_LLM !== 'false'`) is the lead's config/flags.ts; the env path with a fresh
// module is adapters.test.ts "a build with the local provider off never calls loopback", and the release bundle's
// folded value is measured from dist (ml.md R4 AC-6).
//
// keys.set('local', ...) is not refused by the flag (A-AI-KEYS set_rules has no flag rule — the release UI does not
// offer Local at all, Andrew): it stores locally and sends nothing, and nothing can use what it stored.
import { coach, createLlmBotDecider, keys, models, testConnection } from '@/ai';
import type { BotInput } from '@checky/analysis';
import type { PlayerView, PlayerViewShape } from '@checky/engine/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildInput, GOOD_REPLY, replyBody } from '../bot/__tests__/bot-inputs';
import { REC } from '../coach/__tests__/coach-record';

const state = vi.hoisted(() => ({ local: true }));
vi.mock('@/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/config')>();
  return { ...real, flags: new Proxy(real.flags, { get: (target, key) => (key === 'FEATURE_LOCAL_LLM' ? state.local : Reflect.get(target, key)) }) };
});

const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;
const localBot = (): BotInput =>
  buildInput({ seed: 'local-flag', opponents: 1, street: 'FLOP', method: 'exact', kind: 'practice', lang: 'en', facing: false, revealed: false, provider: 'local', model: 'llama3.1:8b' }, brand).input;

function recordFetch(): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(replyBody('local', url.includes('chat') ? GOOD_REPLY : '')), { status: 200 }));
  });
  return urls;
}

const codeOf = (e: unknown): unknown => (typeof e === 'object' && e !== null && 'code' in e ? (e as { code: unknown }).code : e);

afterEach(() => {
  keys.wipeAll();
  vi.unstubAllGlobals();
  state.local = true;
});

describe('local model flag (AC-6)', () => {
  it.each([
    ['a saved endpoint', 'http://127.0.0.1:11434/v1'],
    ['the default endpoint', undefined],
  ])('VITE_FEATURE_LOCAL_LLM=false (release): no local model listed, and nothing reaches loopback with %s', async (_, endpoint) => {
    state.local = false;
    const urls = recordFetch();
    expect(models.list('local')).toEqual([]);
    expect(keys.set('local', '', { remember: false, ...(endpoint === undefined ? {} : { endpoint }) }).ok).toBe(true);
    expect(urls).toHaveLength(0); // storing is local only
    expect(await testConnection('local', 'llama3.1:8b')).toEqual({ ok: false, code: 'E-LLM-LOCAL-BLOCKED' });
    await expect(createLlmBotDecider().decide(localBot(), new AbortController().signal).catch(codeOf)).resolves.toBe('E-LLM-LOCAL-BLOCKED');
    expect(await coach(REC, { provider: 'local', model: 'llama3.1:8b', lang: 'en' })).toEqual({ code: 'E-LLM-LOCAL-BLOCKED' });
    expect(urls).toEqual([]);
  });

  it('VITE_FEATURE_LOCAL_LLM=true (code default): the same three calls go to the loopback endpoint only', async () => {
    state.local = true;
    const urls = recordFetch();
    expect(models.list('local')).toEqual([]); // free input either way
    keys.set('local', '', { remember: false, endpoint: 'http://127.0.0.1:11434/v1' });
    expect((await testConnection('local', 'llama3.1:8b')).ok).toBe(true);
    await createLlmBotDecider()
      .decide(localBot(), new AbortController().signal)
      .catch(() => null);
    await coach(REC, { provider: 'local', model: 'llama3.1:8b', lang: 'en' });
    expect(urls).toEqual(Array.from({ length: 3 }, () => 'http://127.0.0.1:11434/v1/chat/completions'));
  });

  it('cloud providers do not depend on the local flag', async () => {
    state.local = false;
    const urls = recordFetch();
    keys.set('openai', `sk-TEST-${'0f1a'.repeat(6)}`, { remember: false });
    await testConnection('openai', 'gpt-5-mini');
    expect(urls).toEqual(['https://api.openai.com/v1/chat/completions']);
  });
});
