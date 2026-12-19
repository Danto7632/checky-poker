// I-17 createLlmBotDecider against a scripted fetch (no real provider, K7/L7; every key is a made-up test value).
// AC-1 shape and outcomes · AC-4 one request per decision, no retry, abort within 50 ms · AC-5 blocking after two
// key refusals in a row (table; R2-L8: only 401/403-type refusals count, a content 400 from participants' chat
// never blocks) and unblocking on key change · AC-6 usage, cap (also under concurrent decide(), SEC-R2-05), events,
// subscribe/unsubscribe ·
// AC-7 no key · AC-10 10 s timeout · AC-11 replace/delete · AC-15 no request without decide() · AC-17 no cards in
// usage, events, errors or the diagnostics log, and no BotInput kept · AC-18 request body names · R0-L12 per-room
// state and a normal decide() after an abort.
import type { BotDecider, BotInput, DeciderEvent } from '@checky/analysis';
import { getDebugLog } from '@/config';
import type { PlayerView, PlayerViewShape, ProviderId } from '@checky/engine/protocol';
import { isCheckyError } from '@checky/engine/util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectCardLeaks } from '../../../../packages/engine/test/helpers/card-leak';
import { keys } from '../keys/key-store';
import { createMockFetch, type MockFetch, type MockFetchStep } from '../testing/mock-provider';
import { buildInput, fortyInputs, GOOD_REPLY, replyBody, type InputSpec } from './__tests__/bot-inputs';
import { createLlmBotDecider } from './llm-decider';
import deciderSource from './llm-decider.ts?raw';
import { buildBotPrompt } from './prompt';
import usageSource from './usage.ts?raw';

const KEY: Record<ProviderId, string> = {
  openai: 'sk-TEST-decider-openai-000001',
  anthropic: 'sk-ant-TEST-decider-0000002',
  gemini: 'AIzaTEST-decider-gemini-03',
  local: 'ollama-TEST-decider-000004',
};
const URL_OF: Record<ProviderId, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  local: 'http://localhost:11434/v1/chat/completions',
};
const PROVIDERS = Object.keys(KEY) as ProviderId[];

const brand = (v: PlayerViewShape): PlayerView => v as PlayerView;
const SPEC: InputSpec = { seed: 'decider', opponents: 2, street: 'FLOP', method: 'mc', kind: 'practice', lang: 'en', facing: true, revealed: false };
const input = (over: Partial<InputSpec> = {}): BotInput => buildInput({ ...SPEC, ...over }, brand).input;
const live = (): AbortSignal => new AbortController().signal;

const GEMINI_BAD_KEY = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } };
const ANTHROPIC_WORKSPACE = { type: 'error', error: { type: 'invalid_request_error', message: 'This key needs the anthropic-workspace-id header.' } };
const ok = (provider: ProviderId = 'openai', text = GOOD_REPLY, usage?: { input: number; output: number }): MockFetchStep => ({
  status: 200,
  body: replyBody(provider, text, usage),
});

function stubFetch(script: readonly MockFetchStep[]): MockFetch {
  const f = createMockFetch(script);
  vi.stubGlobal('fetch', f);
  return f;
}

/** 'ok' | the CheckyError code | 'AbortError' | the error name, for a settled decide(). */
async function outcome(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (isCheckyError(e)) return e.code;
    return e instanceof Error || e instanceof DOMException ? e.name : String(e);
  }
}

/** Watches a promise without awaiting it: `.v` is 'pending' until it settles. */
function watch(p: Promise<unknown>): { v: string } {
  const box = { v: 'pending' };
  void outcome(p).then((v) => (box.v = v));
  return box;
}

function record(d: BotDecider): DeciderEvent[] {
  const events: DeciderEvent[] = [];
  d.subscribe((e) => events.push(e));
  return events;
}
const notices = (events: DeciderEvent[]): DeciderEvent[] => events.filter((e) => e.t === 'notice');

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  for (const p of PROVIDERS) keys.set(p, KEY[p], { remember: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  keys.wipeAll();
});

describe('AC-1 shape and outcomes', () => {
  it('returns the BotDecider port; default cap is DV10 300; a bad cap is a caller bug', () => {
    const d = createLlmBotDecider();
    expect(Object.keys(d).sort()).toEqual(['decide', 'setCap', 'subscribe', 'usage']);
    expect(d.usage()).toEqual({ calls: 0, cap: 300, inputTokens: null, outputTokens: null, byProvider: { openai: 0, anthropic: 0, gemini: 0, local: 0 } });
    expect(createLlmBotDecider({ cap: 5 }).usage().cap).toBe(5);
    expect(() => createLlmBotDecider({ cap: -1 })).toThrow(RangeError);
    expect(() => createLlmBotDecider({ cap: 2.5 })).toThrow(RangeError);
  });

  it.each(PROVIDERS)('%s: success -> BotDecision {source llm, fallbackCode null, usage from the reply}; one POST with the prompt', async (provider) => {
    const f = stubFetch([ok(provider, GOOD_REPLY, { input: 812, output: 64 })]);
    const bot = input({ provider, model: `${provider}-test-model` });
    const decision = await createLlmBotDecider().decide(bot, live());
    expect(decision).toEqual({
      action: 'call',
      amount: null,
      reason: 'Pot odds are fine.',
      confidence: 0.6,
      chat: 'I call, you sweat.',
      source: 'llm',
      fallbackCode: null,
      usage: { inputTokens: 812, outputTokens: 64 },
    });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe(URL_OF[provider]);
    expect(f.calls[0]!.method).toBe('POST');
    const body = JSON.parse(f.calls[0]!.body!) as Record<string, unknown>;
    const [system, user] = buildBotPrompt(bot);
    expect(body.model).toBe(`${provider}-test-model`);
    expect(body[provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']).toBe(1024);
    if (provider === 'anthropic') {
      expect(body.system).toBe(system!.content);
      expect(body.messages).toEqual([{ role: 'user', content: user!.content }]);
    } else {
      expect(body.messages).toEqual([
        { role: 'system', content: system!.content },
        { role: 'user', content: user!.content },
      ]);
    }
    // No sampling or JSON-mode parameters (reasoning models may refuse them; parsing is lenient instead).
    expect(Object.keys(body).sort()).toEqual(provider === 'anthropic' ? ['max_tokens', 'messages', 'model', 'system'] : [provider === 'openai' ? 'max_completion_tokens' : 'max_tokens', 'messages', 'model'].sort());
  });

  it('failure -> CheckyError(code); unreadable reply -> E-LLM-PARSE; abort -> AbortError; no LLM model -> RangeError', async () => {
    stubFetch([{ status: 500, body: 'x' }, ok('openai', 'I think I will call.')]);
    const d = createLlmBotDecider();
    await expect(outcome(d.decide(input(), live()))).resolves.toBe('E-LLM-SERVER');
    await expect(outcome(d.decide(input(), live()))).resolves.toBe('E-LLM-PARSE');
    const ac = new AbortController();
    ac.abort();
    await expect(outcome(d.decide(input(), ac.signal))).resolves.toBe('AbortError');
    await expect(outcome(d.decide({ ...input(), model: null }, live()))).resolves.toBe('RangeError');
    expect(d.usage().calls).toBe(2);
  });

  it('an empty 2xx text (a model that spent its tokens elsewhere) is E-LLM-PARSE, never a made-up action', async () => {
    stubFetch([{ status: 200, body: { choices: [{ message: { content: '' } }] } }]);
    await expect(outcome(createLlmBotDecider().decide(input(), live()))).resolves.toBe('E-LLM-PARSE');
  });
});

describe('AC-4 one decision = one request; abort', () => {
  it('chat comes in the same reply: exactly one request, and a failure is not retried', async () => {
    const f = stubFetch([ok(), { status: 503, body: 'x' }, ok(), ok()]);
    const d = createLlmBotDecider();
    await expect(d.decide(input(), live())).resolves.toMatchObject({ chat: 'I call, you sweat.' });
    expect(f.calls).toHaveLength(1);
    await expect(outcome(d.decide(input(), live()))).resolves.toBe('E-LLM-SERVER');
    expect(f.calls).toHaveLength(2); // the spare scripted answers were never asked for
  });

  it('abort during a 12,000 ms reply: the request is cancelled and decide() ends with AbortError within 50 ms', async () => {
    const f = stubFetch([{ ...ok(), delayMs: 12_000 }]);
    const ac = new AbortController();
    const p = createLlmBotDecider().decide(input(), ac.signal);
    await new Promise((r) => setTimeout(r, 0)); // the request is out
    expect(f.calls).toHaveLength(1);
    const t0 = performance.now();
    ac.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(performance.now() - t0).toBeLessThan(50);
    expect(f.calls[0]!.init!.signal!.aborted).toBe(true);
  });

  it('the same with fake timers: settled by 50 ms after the abort, nothing at 12 s', async () => {
    vi.useFakeTimers();
    const f = stubFetch([{ ...ok(), delayMs: 12_000 }]);
    const ac = new AbortController();
    const box = watch(createLlmBotDecider().decide(input(), ac.signal));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(box.v).toBe('pending');
    ac.abort();
    await vi.advanceTimersByTimeAsync(50);
    expect(box.v).toBe('AbortError');
    expect(f.calls[0]!.init!.signal!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(f.calls).toHaveLength(1);
  });
});

describe('AC-10 the 10 s limit (US21 AC1)', () => {
  it('a 9,900 ms reply succeeds', async () => {
    vi.useFakeTimers();
    stubFetch([{ ...ok(), delayMs: 9_900 }]);
    const box = watch(createLlmBotDecider().decide(input(), live()));
    await vi.advanceTimersByTimeAsync(9_900);
    expect(box.v).toBe('ok');
  });

  it('a 10,100 ms reply is E-LLM-TIMEOUT at 10,000 ms (one reason)', async () => {
    vi.useFakeTimers();
    const f = stubFetch([{ ...ok(), delayMs: 10_100 }]);
    const box = watch(createLlmBotDecider().decide(input(), live()));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(box.v).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(box.v).toBe('E-LLM-TIMEOUT');
    expect(f.calls[0]!.init!.signal!.aborted).toBe(true);
  });
});

/** fetch stub: the status at once, then a body that stalls until the request aborts (as in adapters.test.ts). */
function stubStallingBody(status: number): RequestInit[] {
  const inits: RequestInit[] = [];
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    inits.push(init);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"error":'));
        init.signal?.addEventListener('abort', () => c.error(new DOMException('The operation was aborted.', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { status }));
  });
  return inits;
}

describe('AC-5 same bot, two key refusals in a row -> blocked (SS15 rule 5, RG1-V-02, R2-L8)', () => {
  const rows: [string, ProviderId, MockFetchStep, MockFetchStep, string, string][] = [
    ['401, 403', 'openai', { status: 401, body: 'x' }, { status: 403, body: 'x' }, 'E-LLM-AUTH', 'E-LLM-FORBIDDEN'],
    ['401, 401', 'anthropic', { status: 401, body: 'x' }, { status: 401, body: 'x' }, 'E-LLM-AUTH', 'E-LLM-AUTH'],
    ['Gemini key-invalid 400 twice', 'gemini', { status: 400, body: GEMINI_BAD_KEY }, { status: 400, body: GEMINI_BAD_KEY }, 'E-LLM-AUTH', 'E-LLM-AUTH'],
    ['Anthropic workspace 400 twice', 'anthropic', { status: 400, body: ANTHROPIC_WORKSPACE }, { status: 400, body: ANTHROPIC_WORKSPACE }, 'E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN'],
    ['401 then workspace 400', 'anthropic', { status: 401, body: 'x' }, { status: 400, body: ANTHROPIC_WORKSPACE }, 'E-LLM-AUTH', 'E-LLM-FORBIDDEN'],
    ['403, 403', 'gemini', { status: 403, body: 'x' }, { status: 403, body: 'x' }, 'E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN'],
    ['403 then Gemini key-invalid 400', 'gemini', { status: 403, body: 'x' }, { status: 400, body: GEMINI_BAD_KEY }, 'E-LLM-FORBIDDEN', 'E-LLM-AUTH'],
  ];

  it.each(rows)('%s: the third decide sends nothing, answers E-LLM-AUTH, N-LLM-KEY once', async (_name, provider, a, b, c1, c2) => {
    const f = stubFetch([a, b, ok(provider)]);
    const d = createLlmBotDecider();
    const events = record(d);
    const bot = input({ provider, seat: 4 });
    expect(await outcome(d.decide(bot, live()))).toBe(c1);
    expect(notices(events)).toEqual([]);
    expect(await outcome(d.decide(bot, live()))).toBe(c2);
    expect(notices(events)).toEqual([{ t: 'notice', code: 'N-LLM-KEY', p: { provider, seat: 4 } }]); // at the moment of blocking
    expect(await outcome(d.decide(bot, live()))).toBe('E-LLM-AUTH');
    expect(await outcome(d.decide(bot, live()))).toBe('E-LLM-AUTH');
    expect(f.calls).toHaveLength(2);
    expect(notices(events)).toHaveLength(1);
    expect(d.usage().calls).toBe(2);
  });

  it('a success in between resets the count', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, ok(), { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual(['E-LLM-AUTH', 'ok', 'E-LLM-AUTH', 'ok']);
    expect(f.calls).toHaveLength(4);
    expect(notices(events)).toEqual([]);
  });

  it('a 2xx that does not parse also proves the key works (resets)', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, ok('openai', 'no json here'), { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual(['E-LLM-AUTH', 'E-LLM-PARSE', 'E-LLM-AUTH', 'ok']);
    expect(f.calls).toHaveLength(4);
  });

  it.each([
    ['429', { status: 429, body: 'x' }, 'E-LLM-RATE'],
    ['500', { status: 500, body: 'x' }, 'E-LLM-SERVER'],
    ['network', { networkError: true }, 'E-LLM-NETWORK'],
  ] as const)('%s only fails that decision: never blocks', async (_n, step, code) => {
    const f = stubFetch([step, step, step, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual([code, code, code, 'ok']);
    expect(f.calls).toHaveLength(4);
    expect(notices(events)).toEqual([]);
  });

  // R2-L8 (Thomas 3-2 N1, Michael U-2): a refusal of this one request is not a refusal of the key. 404 is the model
  // id; an "other 400" can be the request text itself (e.g. a provider flagging the prompt), and the prompt carries
  // participants' chat. Each such failure replaces only that decision (the Worker plays the rule bot once).
  it.each([
    ['404 (model not found)', 'openai', { status: 404, body: 'x' }],
    ['an other 400 (OpenAI flagged prompt)', 'openai', { status: 400, body: { error: { code: 'invalid_prompt', message: 'Invalid prompt' } } }],
    ['Anthropic 400 that is not the workspace one', 'anthropic', { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } } }],
    ['Gemini 400 that is not a bad key', 'gemini', { status: 400, body: { error: { code: 400, message: 'Request contains an invalid argument.', status: 'INVALID_ARGUMENT' } } }],
    ['422', 'openai', { status: 422, body: 'x' }],
  ] as const)('R2-L8 %s only fails that decision: never counts, never blocks, no N-LLM-KEY', async (_n, provider, step) => {
    const f = stubFetch([step, step, step, ok(provider)]);
    const d = createLlmBotDecider();
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input({ provider }), live())));
    expect(outs).toEqual(['E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'ok']);
    expect(f.calls).toHaveLength(4);
    expect(notices(events)).toEqual([]);
  });

  it('R2-L8 / U-2: a participant chat line that makes the provider answer 400 does not block the bot; it plays again once the line is gone', async () => {
    // A provider that refuses any prompt containing one particular line (content-dependent 400), and answers
    // normally otherwise. The line arrives as participant chat in the bot's recentChat.
    const POISON = 'a line the provider flags as a policy violation';
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      const body = typeof init.body === 'string' ? init.body : '';
      bodies.push(body);
      const flagged = body.includes(POISON);
      return Promise.resolve(
        new Response(JSON.stringify(flagged ? { error: { code: 'invalid_prompt', message: 'Invalid prompt: flagged.' } } : replyBody('openai', GOOD_REPLY)), {
          status: flagged ? 400 : 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    });
    const d = createLlmBotDecider();
    const events = record(d);
    const clean = input({ seat: 3 });
    const poisoned: BotInput = { ...clean, chatTail: [...clean.chatTail, { from: 'Seat 2', kind: 'human', text: POISON }] };
    const outs = [];
    for (let i = 0; i < 3; i += 1) outs.push(await outcome(d.decide(poisoned, live())));
    outs.push(await outcome(d.decide(clean, live())));
    expect(outs).toEqual(['E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'ok']);
    expect(bodies).toHaveLength(4); // every decision asked: no block, so no "key rejected" path at all
    expect(bodies.filter((b) => b.includes(POISON))).toHaveLength(3);
    expect(notices(events)).toEqual([]);
    expect(d.usage().calls).toBe(4);
  });

  // 4-2 AC-19 (U-R2C-1, lead R2-L26): a Gemini content 400 whose body echoes the request text — the participant
  // line here spells out the key-invalid words — is judged on structure, so it is FORBIDDEN, never AUTH.
  it('U-R2C-1: a Gemini 400 that echoes "API key not valid" / API_KEY_INVALID from the chat twice blocks nothing, no N-LLM-KEY', async () => {
    const MARK = 'API key not valid API_KEY_INVALID {"reason":"API_KEY_INVALID"}';
    const bodies: string[] = [];
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      const body = typeof init.body === 'string' ? init.body : '';
      bodies.push(body);
      const echo = body.includes('API_KEY_INVALID');
      return Promise.resolve(
        new Response(JSON.stringify(echo ? [{ error: { code: 400, message: `Invalid value at 'messages[1].content': ${body.slice(0, 400)}`, status: 'INVALID_ARGUMENT' } }] : replyBody('gemini', GOOD_REPLY)), {
          status: echo ? 400 : 200,
        }),
      );
    });
    const d = createLlmBotDecider();
    const events = record(d);
    const clean = input({ provider: 'gemini', seat: 2 });
    const echoed: BotInput = { ...clean, chatTail: [...clean.chatTail, { from: 'Seat 4', kind: 'human', text: MARK }] };
    const outs = [];
    for (let i = 0; i < 3; i += 1) outs.push(await outcome(d.decide(echoed, live())));
    outs.push(await outcome(d.decide(clean, live())));
    expect(outs).toEqual(['E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'E-LLM-FORBIDDEN', 'ok']);
    expect(bodies).toHaveLength(4);
    expect(notices(events)).toEqual([]);
  });

  it('R2-L8: a 404 between two key refusals neither counts nor resets (the second 401 blocks)', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 404, body: 'x' }, { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual(['E-LLM-AUTH', 'E-LLM-FORBIDDEN', 'E-LLM-AUTH', 'E-LLM-AUTH']);
    expect(f.calls).toHaveLength(3);
    expect(notices(events)).toHaveLength(1);
  });

  it('a 429 between two key failures neither counts nor resets (only a success resets)', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 429, body: 'x' }, { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const outs = [];
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual(['E-LLM-AUTH', 'E-LLM-RATE', 'E-LLM-AUTH', 'E-LLM-AUTH']);
    expect(f.calls).toHaveLength(3);
  });

  it('R1-L17: a stalled 400 body is E-LLM-TIMEOUT at 10 s and does not count', async () => {
    vi.useFakeTimers();
    const inits = stubStallingBody(400);
    const d = createLlmBotDecider();
    const events = record(d);
    for (let i = 0; i < 3; i += 1) {
      const box = watch(d.decide(input(), live()));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(box.v).toBe('E-LLM-TIMEOUT');
    }
    expect(inits).toHaveLength(3); // never blocked
    expect(notices(events)).toEqual([]);
  });

  it('R1-L5 O-2: 429 / 5xx whose body stalls are RATE / SERVER at once and do not block', async () => {
    vi.useFakeTimers();
    for (const [status, code] of [
      [429, 'E-LLM-RATE'],
      [503, 'E-LLM-SERVER'],
    ] as const) {
      const inits = stubStallingBody(status);
      const d = createLlmBotDecider();
      for (let i = 0; i < 3; i += 1) {
        const box = watch(d.decide(input(), live()));
        await vi.advanceTimersByTimeAsync(0);
        expect(box.v).toBe(code);
      }
      expect(inits).toHaveLength(3);
    }
  });

  it('a key that cannot go in a header blocks too, with no request at all', async () => {
    keys.set('openai', 'sk-TEST has spaces inside', { remember: false });
    const f = stubFetch([ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 3; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs).toEqual(['E-LLM-AUTH', 'E-LLM-AUTH', 'E-LLM-AUTH']);
    expect(f.calls).toHaveLength(0);
    expect(notices(events)).toHaveLength(1);
    expect(d.usage().calls).toBe(0);
  });

  it('D-S15: replacing that provider key unblocks; the next request carries only the new key; a new block announces again', async () => {
    const NEW = 'sk-TEST-decider-openai-REPLACED-9';
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }, ok(), { status: 401, body: 'x' }, { status: 403, body: 'x' }]);
    const d = createLlmBotDecider();
    const events = record(d);
    await outcome(d.decide(input(), live()));
    await outcome(d.decide(input(), live()));
    expect(await outcome(d.decide(input(), live()))).toBe('E-LLM-AUTH');
    expect(f.calls).toHaveLength(2);
    keys.set('openai', NEW, { remember: true });
    expect(await outcome(d.decide(input(), live()))).toBe('ok');
    expect(f.calls).toHaveLength(3);
    expect(f.calls[2]!.headers.authorization).toBe(`Bearer ${NEW}`);
    expect(JSON.stringify(f.calls[2])).not.toContain(KEY.openai);
    await outcome(d.decide(input(), live()));
    await outcome(d.decide(input(), live()));
    expect(notices(events)).toHaveLength(2);
  });

  it('removing the key unblocks into E-LLM-NO-KEY (no request)', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }]);
    const d = createLlmBotDecider();
    await outcome(d.decide(input(), live()));
    await outcome(d.decide(input(), live()));
    keys.remove('openai');
    expect(await outcome(d.decide(input(), live()))).toBe('E-LLM-NO-KEY');
    expect(f.calls).toHaveLength(2);
  });

  it('failures made with different keys are not "in a row" for the block', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    await outcome(d.decide(input(), live()));
    keys.set('openai', 'sk-TEST-decider-openai-second-key', { remember: false });
    await outcome(d.decide(input(), live()));
    expect(await outcome(d.decide(input(), live()))).toBe('ok');
    expect(f.calls).toHaveLength(3);
    expect(notices(events)).toEqual([]);
  });

  it('a bot is seat|provider|model: other seats and other models of the same provider keep playing', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }, ok(), ok()]);
    const d = createLlmBotDecider();
    await outcome(d.decide(input({ seat: 1 }), live()));
    await outcome(d.decide(input({ seat: 1 }), live()));
    expect(await outcome(d.decide(input({ seat: 1 }), live()))).toBe('E-LLM-AUTH');
    expect(await outcome(d.decide(input({ seat: 2 }), live()))).toBe('ok');
    expect(await outcome(d.decide(input({ seat: 1, model: 'gpt-5' }), live()))).toBe('ok');
    expect(f.calls).toHaveLength(4);
  });
});

describe('AC-6 usage, cap and events', () => {
  it('cap 3: the 4th decide sends nothing, answers E-LLM-CAP and announces N-LLM-CAP once; setCap(6) lets calls through', async () => {
    const f = stubFetch([ok(), { status: 401, body: 'x' }, ok(), ok(), ok(), ok(), ok()]);
    const d = createLlmBotDecider({ cap: 3 });
    const events = record(d);
    const outs = [];
    for (let i = 0; i < 5; i += 1) outs.push(await outcome(d.decide(input({ seat: i % 2 }), live())));
    expect(outs).toEqual(['ok', 'E-LLM-AUTH', 'ok', 'E-LLM-CAP', 'E-LLM-CAP']);
    expect(f.calls).toHaveLength(3); // failures are calls too
    expect(notices(events)).toEqual([{ t: 'notice', code: 'N-LLM-CAP', p: { cap: 3 } }]);
    d.setCap(6);
    expect(events.at(-1)).toEqual({ t: 'usage', usage: expect.objectContaining({ calls: 3, cap: 6 }) as unknown });
    for (let i = 0; i < 4; i += 1) outs.push(await outcome(d.decide(input(), live())));
    expect(outs.slice(5)).toEqual(['ok', 'ok', 'ok', 'E-LLM-CAP']);
    expect(f.calls).toHaveLength(6);
    expect(notices(events)).toEqual([
      { t: 'notice', code: 'N-LLM-CAP', p: { cap: 3 } },
      { t: 'notice', code: 'N-LLM-CAP', p: { cap: 6 } },
    ]);
  });

  // SEC-R2-05 (Thomas 3-2 N3): the 3-1 bridge may run several decide() at once (one per reqId). The cap holds only
  // because nothing awaits between the cap check and the count in chat()'s onSend; an `await` slipped in there (say,
  // an async key lookup) lets every concurrent call pass the check first. These pin the observable result.
  it('SEC-R2-05: concurrent decide() never goes over the cap (cap 1: two at once -> one request, one E-LLM-CAP)', async () => {
    const f = stubFetch([ok(), ok()]);
    const d = createLlmBotDecider({ cap: 1 });
    const events = record(d);
    const outs = await Promise.all([outcome(d.decide(input({ seat: 1 }), live())), outcome(d.decide(input({ seat: 2 }), live()))]);
    expect(outs).toEqual(['ok', 'E-LLM-CAP']);
    expect(f.calls).toHaveLength(1);
    expect(d.usage().calls).toBe(1);
    expect(notices(events)).toEqual([{ t: 'notice', code: 'N-LLM-CAP', p: { cap: 1 } }]);
  });

  it('SEC-R2-05: cap 3, five bots at once across providers -> exactly three requests', async () => {
    const f = stubFetch([ok('openai'), ok('anthropic'), ok('gemini'), ok('openai'), ok('anthropic')]);
    const d = createLlmBotDecider({ cap: 3 });
    const order: ProviderId[] = ['openai', 'anthropic', 'gemini', 'openai', 'anthropic'];
    const outs = await Promise.all(order.map((provider, seat) => outcome(d.decide(input({ provider, seat }), live()))));
    expect(outs).toEqual(['ok', 'ok', 'ok', 'E-LLM-CAP', 'E-LLM-CAP']);
    expect(f.calls).toHaveLength(3);
    expect(d.usage()).toMatchObject({ calls: 3, cap: 3, byProvider: { openai: 1, anthropic: 1, gemini: 1, local: 0 } });
  });

  it('setCap ignores anything but an integer above the current cap (no event)', () => {
    const d = createLlmBotDecider({ cap: 3 });
    const events = record(d);
    for (const n of [3, 2, 0, -5, 3.5, Number.NaN]) d.setCap(n);
    expect(d.usage().cap).toBe(3);
    expect(events).toEqual([]);
  });

  it('cap 0: nothing is ever sent', async () => {
    const f = stubFetch([ok()]);
    await expect(outcome(createLlmBotDecider({ cap: 0 }).decide(input(), live()))).resolves.toBe('E-LLM-CAP');
    expect(f.calls).toHaveLength(0);
  });

  it('usage(): calls, byProvider, and tokens summed only when a reply reports them', async () => {
    stubFetch([ok('openai'), ok('anthropic', GOOD_REPLY, { input: 10, output: 5 }), ok('gemini', GOOD_REPLY, { input: 7, output: 3 }), { status: 429, body: 'x' }]);
    const d = createLlmBotDecider();
    await d.decide(input({ provider: 'openai' }), live());
    expect(d.usage()).toMatchObject({ calls: 1, inputTokens: null, outputTokens: null });
    await d.decide(input({ provider: 'anthropic' }), live());
    await d.decide(input({ provider: 'gemini' }), live());
    await outcome(d.decide(input({ provider: 'gemini' }), live()));
    expect(d.usage()).toEqual({ calls: 4, cap: 300, inputTokens: 17, outputTokens: 8, byProvider: { openai: 1, anthropic: 1, gemini: 2, local: 0 } });
  });

  it('subscribe: a usage event when the request goes out and when tokens arrive; the returned function stops it', async () => {
    stubFetch([ok('openai', GOOD_REPLY, { input: 100, output: 20 }), ok()]);
    const d = createLlmBotDecider();
    const events: DeciderEvent[] = [];
    const off = d.subscribe((e) => events.push(e));
    await d.decide(input(), live());
    expect(events).toEqual([
      { t: 'usage', usage: { calls: 1, cap: 300, inputTokens: null, outputTokens: null, byProvider: { openai: 1, anthropic: 0, gemini: 0, local: 0 } } },
      { t: 'usage', usage: { calls: 1, cap: 300, inputTokens: 100, outputTokens: 20, byProvider: { openai: 1, anthropic: 0, gemini: 0, local: 0 } } },
    ]);
    off();
    off(); // twice is harmless
    await d.decide(input(), live());
    expect(events).toHaveLength(2);
  });

  it('a listener that throws stops neither the other listeners nor the decision (its error is reported)', async () => {
    const reported: unknown[] = [];
    vi.stubGlobal('reportError', (e: unknown) => reported.push(e));
    stubFetch([ok()]);
    const d = createLlmBotDecider();
    d.subscribe(() => {
      throw new Error('listener bug');
    });
    const events = record(d);
    await expect(d.decide(input(), live())).resolves.toMatchObject({ source: 'llm' });
    expect(events).toHaveLength(1);
    expect(reported).toEqual([new Error('listener bug')]);
  });
});

describe('AC-7 / AC-11 keys', () => {
  it('no cloud key: E-LLM-NO-KEY, no request, no call counted, no event; other providers unaffected', async () => {
    keys.remove('anthropic');
    const f = stubFetch([ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    expect(await outcome(d.decide(input({ provider: 'anthropic' }), live()))).toBe('E-LLM-NO-KEY');
    expect(f.calls).toHaveLength(0);
    expect(d.usage().calls).toBe(0);
    expect(events).toEqual([]);
    expect(await outcome(d.decide(input({ provider: 'openai' }), live()))).toBe('ok');
  });

  it('local runs without a key (the endpoint is what matters)', async () => {
    keys.set('local', '', { remember: false });
    const f = stubFetch([ok('local')]);
    expect(await outcome(createLlmBotDecider().decide(input({ provider: 'local', model: 'qwen3:8b' }), live()))).toBe('ok');
    expect(f.calls[0]!.url).toBe(URL_OF.local);
    expect(f.calls[0]!.headers).not.toHaveProperty('authorization');
  });

  it('after a replacement only the new key is sent; after deletion nothing is sent', async () => {
    const f = stubFetch([ok('gemini'), ok('gemini')]);
    const d = createLlmBotDecider();
    await d.decide(input({ provider: 'gemini' }), live());
    keys.set('gemini', 'AIzaTEST-decider-gemini-NEW', { remember: true });
    await d.decide(input({ provider: 'gemini' }), live());
    expect(f.calls.map((c) => c.headers.authorization)).toEqual([`Bearer ${KEY.gemini}`, 'Bearer AIzaTEST-decider-gemini-NEW']);
    keys.remove('gemini');
    expect(await outcome(d.decide(input({ provider: 'gemini' }), live()))).toBe('E-LLM-NO-KEY');
    expect(f.calls).toHaveLength(2);
  });
});

describe('AC-15 nothing without decide() (no prefetch, arena pause)', () => {
  it('creating and subscribing sends nothing, however long the page waits', async () => {
    vi.useFakeTimers();
    const f = stubFetch([ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.calls).toHaveLength(0);
    expect(events).toEqual([]);
    expect(d.usage().calls).toBe(0);
  });
});

describe('R0-L12: per-room state, abort then decide again', () => {
  it('after an aborted decision the same decider decides normally; the aborted call counted and announced nothing', async () => {
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x', delayMs: 5_000 }, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    expect(await outcome(d.decide(input(), live()))).toBe('E-LLM-AUTH');
    const ac = new AbortController();
    const p = d.decide(input(), ac.signal);
    await new Promise((r) => setTimeout(r, 0));
    ac.abort();
    expect(await outcome(p)).toBe('AbortError');
    expect(notices(events)).toEqual([]); // the aborted 401 did not block
    expect(await outcome(d.decide(input(), live()))).toBe('ok');
    expect(d.usage().calls).toBe(3);
    expect(f.calls).toHaveLength(3);
  });

  it('a reply that completes just as the caller aborts is dropped: AbortError, no strike, no notice (tokens still count)', async () => {
    // fetch whose body read finishes after the caller's abort fired: the abort can no longer cancel a done read.
    const landing = (status: number, body: unknown): AbortController => {
      const ac = new AbortController();
      const res = { ok: status >= 200 && status < 300, status, text: () => (ac.abort(), Promise.resolve(JSON.stringify(body))) };
      vi.stubGlobal('fetch', () => Promise.resolve(res as unknown as Response));
      return ac;
    };
    const d = createLlmBotDecider();
    const events = record(d);
    for (let i = 0; i < 2; i += 1) {
      const ac = landing(400, ANTHROPIC_WORKSPACE);
      expect(await outcome(d.decide(input({ provider: 'anthropic' }), ac.signal))).toBe('AbortError');
    }
    expect(notices(events)).toEqual([]); // two workspace 400s, but both decisions were given up: no block
    const ac = landing(200, replyBody('openai', GOOD_REPLY, { input: 4, output: 2 }));
    expect(await outcome(d.decide(input(), ac.signal))).toBe('AbortError');
    expect(d.usage()).toMatchObject({ calls: 3, inputTokens: 4, outputTokens: 2 });
  });

  it('an already aborted signal is AbortError before anything else: no N-LLM-CAP even at the cap (Thomas T3)', async () => {
    const f = stubFetch([ok()]);
    const d = createLlmBotDecider({ cap: 0 });
    const events = record(d);
    const ac = new AbortController();
    ac.abort();
    expect(await outcome(d.decide(input(), ac.signal))).toBe('AbortError');
    expect(events).toEqual([]);
    expect(f.calls).toHaveLength(0);
  });

  it('a failure is counted against the key the request was sent with, read before sending (R2-D3, Thomas T2)', async () => {
    // Request 1 goes out with key A, the host replaces it with key B while it is in flight, it fails 401. Request 2
    // (key B) fails 401. Those are two different keys, not "in a row": B is not blocked.
    const f = stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }, ok()]);
    const d = createLlmBotDecider();
    const events = record(d);
    const first = d.decide(input(), live());
    keys.set('openai', 'sk-TEST-decider-openai-swapped-in-flight', { remember: false });
    expect(await outcome(first)).toBe('E-LLM-AUTH');
    expect(await outcome(d.decide(input(), live()))).toBe('E-LLM-AUTH');
    expect(await outcome(d.decide(input(), live()))).toBe('ok');
    expect(f.calls).toHaveLength(3);
    expect(notices(events)).toEqual([]);
  });

  it('two rooms, two deciders: counts, caps and blocks are not shared', async () => {
    stubFetch([{ status: 401, body: 'x' }, { status: 401, body: 'x' }, ok()]);
    const roomA = createLlmBotDecider({ cap: 2 });
    const roomB = createLlmBotDecider({ cap: 2 });
    await outcome(roomA.decide(input(), live()));
    await outcome(roomA.decide(input(), live()));
    expect(await outcome(roomA.decide(input(), live()))).toBe('E-LLM-CAP');
    expect(await outcome(roomB.decide(input(), live()))).toBe('ok');
    expect(roomB.usage().calls).toBe(1);
    expect(roomA.usage().calls).toBe(2);
  });
});

describe('AC-17 (D29, I-1) and AC-18: no cards outside the request body, no BotInput kept, no outside names', () => {
  it('50 mixed decisions: usage, events, errors, decisions and the diagnostics log hold no card; request bodies only allowed cards', async () => {
    const steps: MockFetchStep[] = [];
    const kinds = ['ok', '401', '403', '429', '500', 'net', 'parse', 'ws400'] as const;
    for (let i = 0; i < 60; i += 1) {
      const k = kinds[i % kinds.length]!;
      steps.push(
        k === 'ok'
          ? { status: 200, body: { choices: [{ message: { content: GOOD_REPLY } }], content: [{ type: 'text', text: GOOD_REPLY }], usage: { prompt_tokens: 9, completion_tokens: 3, input_tokens: 9, output_tokens: 3 } } }
          : k === 'net'
            ? { networkError: true }
            : k === 'parse'
              ? { status: 200, body: { choices: [{ message: { content: 'hmm' } }] } }
              : k === 'ws400'
                ? { status: 400, body: ANTHROPIC_WORKSPACE }
                : { status: Number(k), body: 'x' },
      );
    }
    const f = stubFetch(steps);
    const logStart = getDebugLog().length;
    const d = createLlmBotDecider();
    const events = record(d);
    const errors: unknown[] = [];
    const decisions: unknown[] = [];
    const fixtures = fortyInputs(brand);
    let sent = 0;
    for (let i = 0; i < 50; i += 1) {
      const fx = fixtures[i % fixtures.length]!;
      const bot: BotInput = { ...fx.input, model: { provider: PROVIDERS[i % 4]!, model: 'm' } };
      const before = f.calls.length;
      try {
        decisions.push(await d.decide(bot, live()));
      } catch (e) {
        errors.push(e);
      }
      // The bot's own cards do go to its provider (accepted residual risk, ADR-0003 / D28) — nothing else.
      for (const call of f.calls.slice(before)) {
        const body = JSON.parse(call.body!) as { messages: { role: string; content: string }[] };
        const user = JSON.parse(body.messages.find((m) => m.role === 'user')!.content) as unknown;
        expect(collectCardLeaks(user, fx.allowed)).toEqual([]);
        // AC-18: every name in the request is a BotInput value (seat labels for humans, bot names as given).
        const u = user as { players: { name: string }[]; recentChat: { lines: { from: string }[] } };
        const seatNames = new Set(fx.input.view.seats.flatMap((st) => (st.occupant === null ? [] : [st.occupant.name])));
        for (const pl of u.players) expect(seatNames.has(pl.name)).toBe(true);
        expect(u.recentChat.lines.map((l) => l.from)).toEqual(fx.input.chatTail.map((l) => l.from));
        sent += 1;
      }
    }
    expect(sent).toBeGreaterThan(20);
    expect(errors.length).toBeGreaterThan(10);
    expect(decisions.length).toBeGreaterThan(5);
    expect(events.some((e) => e.t === 'usage')).toBe(true);
    expect(events.every((e) => e.t === 'usage' || e.code === 'N-LLM-KEY')).toBe(true);
    const serialised = errors.map((e) => ({ s: String(e), j: JSON.stringify(e), stack: (e as Error).stack ?? '', code: (e as { code?: unknown }).code }));
    const none = new Set<string>();
    expect(collectCardLeaks({ usage: d.usage(), events, errors: serialised, log: getDebugLog().slice(logStart), decisions }, none)).toEqual([]);
    // Errors carry the code only: no reply text, no key.
    for (const s of serialised) for (const p of PROVIDERS) expect(`${s.s}${s.j}${s.stack}`).not.toContain(KEY[p]);
  });

  it('no module-level or closure collection of BotInput in the decider sources (story AC-17 structure check)', () => {
    const holds = /BotInput\[\]|Map<[^>]*BotInput|Set<[^>]*BotInput/;
    expect(deciderSource).not.toMatch(holds);
    expect(usageSource).not.toMatch(holds);
    expect(usageSource).not.toMatch(/import[^;]*\bBotInput\b/); // the meter cannot even name the type
    // Thomas 3-2 N4: a single kept reference slips past the collection patterns. The only place the decider may name
    // the type is decide()'s parameter, and it writes no global (a `let last: BotInput` or `globalThis.x = input`).
    const code = deciderSource.replace(/^import .*$/gm, '');
    expect(code.match(/[:<,|]\s*BotInput\b/g)).toEqual([': BotInput']);
    expect(deciderSource).toContain('async function decide(input: BotInput, signal: AbortSignalLike)');
    expect((deciderSource.match(/\bglobalThis\b\S*/g) ?? []).every((m) => m.startsWith('globalThis.reportError'))).toBe(true);
    expect(deciderSource).not.toMatch(/\b(?:window|self)\.\w+\s*=/);
    // 4-2 AC-19 (Thomas 3-2 re-review O1): nor an untyped copy — no `= input` assignment and no push/set/add/unshift
    // call taking `input` — except the two calls that read it for this one request.
    const reads = code.replace('buildBotPrompt(input)', '').replace('parseBotReply(r.text, input)', '');
    expect(reads).not.toMatch(/=\s*input\b(?!\.)/);
    expect(reads).not.toMatch(/\.(?:push|set|add|unshift)\([^)]*\binput\b/);
  });
});
