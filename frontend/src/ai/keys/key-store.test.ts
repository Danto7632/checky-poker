// AC-2 (where keys live), AC-3 (replace / remove), AC-4 (E-KEY-STORAGE memory fallback), AC-9 (I-22 wipeAll).
// Both Web Storage areas are replaced by MemStorage (a Map behind the Storage interface) so a write can be made to
// throw: happy-dom does not route calls through Storage.prototype, so a prototype spy would not reach them. A fresh
// module per case because the memory fallback is module state. Every key below is a made-up test value (K7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlmBotDecider } from '../bot/llm-decider';
import { models } from '../models.config';
import { chat } from '../providers/chat';
import { testConnection } from '../providers/test-connection';
import { createMockFetch } from '../testing/mock-provider';
import * as staticStore from './key-store';

const K = 'cp.byok.v1.';
const FAKE = 'sk-TEST-0000000000000000wxyz';

/** Web Storage over a Map. `refuse` makes setItem throw that DOMException name, as a full or blocked store does. */
class MemStorage implements Storage {
  private readonly m = new Map<string, string>();
  refuse: string | null = null;
  /** removeItem throws too (a store that is blocked altogether). */
  refuseRemove = false;
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.refuse !== null) throw new DOMException('refused', this.refuse);
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    if (this.refuseRemove) throw new DOMException('refused', 'SecurityError');
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
  keys(): string[] {
    return [...this.m.keys()];
  }
}

let sessionStorage: MemStorage;
let localStorage: MemStorage;

async function fresh() {
  vi.resetModules();
  return import('./key-store');
}

const raw = (s: Storage, p: string): unknown => {
  const v = s.getItem(`${K}${p}`);
  return v === null ? null : JSON.parse(v);
};

beforeEach(() => {
  sessionStorage = new MemStorage();
  localStorage = new MemStorage();
  vi.stubGlobal('sessionStorage', sessionStorage);
  vi.stubGlobal('localStorage', localStorage);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keys.set / list / remove (AC-2, AC-3)', () => {
  it('remember off -> sessionStorage only, remember on -> localStorage only, switching removes the other copy', async () => {
    const { keys, getKey } = await fresh();
    expect(keys.set('openai', `  ${FAKE}\n`, { remember: false })).toEqual({ ok: true, last4: 'wxyz' });
    expect(raw(sessionStorage, 'openai')).toEqual({ key: FAKE }); // trimmed before saving
    expect(raw(localStorage, 'openai')).toBeNull();
    expect(keys.list()).toEqual([{ provider: 'openai', last4: 'wxyz', remembered: false, endpoint: null }]);

    keys.set('openai', FAKE, { remember: true });
    expect(raw(localStorage, 'openai')).toEqual({ key: FAKE });
    expect(raw(sessionStorage, 'openai')).toBeNull();
    expect(keys.list()).toEqual([{ provider: 'openai', last4: 'wxyz', remembered: true, endpoint: null }]);

    keys.set('openai', FAKE, { remember: false });
    expect(raw(sessionStorage, 'openai')).toEqual({ key: FAKE });
    expect(raw(localStorage, 'openai')).toBeNull();
    expect(getKey('openai')).toEqual({ key: FAKE, endpoint: null });
  });

  it('list() never carries the key itself, only provider, last4, remembered and endpoint', async () => {
    const { keys } = await fresh();
    keys.set('anthropic', 'sk-ant-TEST-111111111111abcd', { remember: true });
    keys.set('gemini', 'AIzaTEST2222222222222efgh', { remember: false });
    const listed = keys.list();
    expect(listed).toEqual([
      { provider: 'anthropic', last4: 'abcd', remembered: true, endpoint: null },
      { provider: 'gemini', last4: 'efgh', remembered: false, endpoint: null },
    ]);
    expect(JSON.stringify(listed)).not.toMatch(/TEST/);
    for (const item of listed) expect(Object.keys(item).sort()).toEqual(['endpoint', 'last4', 'provider', 'remembered']);
  });

  it('a short value shows no last4 (it would reveal most of it)', async () => {
    const { keys } = await fresh();
    expect(keys.set('openai', 'abc1234', { remember: false })).toEqual({ ok: true, last4: '' });
    expect(keys.set('openai', 'abcd1234', { remember: false })).toEqual({ ok: true, last4: '1234' });
  });

  it("local keeps its endpoint (its only home), with or without a key; other providers never store one", async () => {
    const { keys, getKey } = await fresh();
    keys.set('local', '', { remember: true, endpoint: ' http://localhost:11434/v1 ' });
    expect(raw(localStorage, 'local')).toEqual({ key: '', endpoint: 'http://localhost:11434/v1' });
    expect(keys.list()).toEqual([{ provider: 'local', last4: '', remembered: true, endpoint: 'http://localhost:11434/v1' }]);
    expect(getKey('local')).toEqual({ key: '', endpoint: 'http://localhost:11434/v1' });
    keys.set('openai', FAKE, { remember: false, endpoint: 'https://evil.example' });
    expect(raw(sessionStorage, 'openai')).toEqual({ key: FAKE });
    expect(getKey('openai')?.endpoint).toBeNull();
  });

  it('rejects an empty cloud key and an unknown provider (caller bugs) without touching storage', async () => {
    const { keys } = await fresh();
    expect(() => keys.set('openai', '   ', { remember: false })).toThrow(RangeError);
    expect(() => keys.set('evil' as never, FAKE, { remember: false })).toThrow(RangeError);
    expect(sessionStorage.length + localStorage.length).toBe(0);
  });

  it('replacing a key keeps only the new one; remove leaves nothing in either area or memory', async () => {
    const { keys, getKey } = await fresh();
    keys.set('openai', FAKE, { remember: true });
    keys.set('openai', 'sk-TEST-new-000000000000new1', { remember: true });
    expect(getKey('openai')?.key).toBe('sk-TEST-new-000000000000new1');
    expect(JSON.stringify([...localStorage.keys(), ...sessionStorage.keys()].map((k) => localStorage.getItem(k) ?? sessionStorage.getItem(k)))).not.toContain(FAKE);
    keys.remove('openai');
    expect(getKey('openai')).toBeNull();
    expect(keys.list()).toEqual([]);
    expect(sessionStorage.length + localStorage.length).toBe(0);
  });

  it('a stored value that is not {key, endpoint?} counts as no key', async () => {
    const { keys, getKey } = await fresh();
    for (const v of ['not json', '"str"', '[1]', '{"key":5}', '{"key":"x","endpoint":7}', 'null']) {
      sessionStorage.setItem(`${K}openai`, v);
      expect(getKey('openai')).toBeNull();
      expect(keys.list()).toEqual([]);
    }
  });
});

describe('E-KEY-STORAGE (AC-4)', () => {
  it.each(['SecurityError', 'QuotaExceededError'])('a %s on write keeps the key in page memory only and reports it with last4', async (name) => {
    const { keys, getKey } = await fresh();
    localStorage.setItem(`${K}openai`, JSON.stringify({ key: 'sk-TEST-old-key-0000000old0' }));
    localStorage.refuse = name;
    sessionStorage.refuse = name;
    expect(keys.set('openai', FAKE, { remember: true })).toEqual({ ok: false, code: 'E-KEY-STORAGE', last4: 'wxyz' });
    // The request path uses the new key; the out-of-date stored copy is gone.
    expect(getKey('openai')).toEqual({ key: FAKE, endpoint: null });
    expect(localStorage.getItem(`${K}openai`)).toBeNull();
    expect(keys.list()).toEqual([{ provider: 'openai', last4: 'wxyz', remembered: false, endpoint: null }]);
    // A later successful write drops the memory copy (storage is the truth again).
    localStorage.refuse = null;
    sessionStorage.refuse = null;
    expect(keys.set('openai', 'sk-TEST-later-0000000000late', { remember: false })).toEqual({ ok: true, last4: 'late' });
    expect(getKey('openai')?.key).toBe('sk-TEST-later-0000000000late');
    keys.remove('openai');
    expect(getKey('openai')).toBeNull();
  });

  it('a browser that refuses access to the storage object itself is handled the same way', async () => {
    const { keys, getKey } = await fresh();
    // Some browsers throw from the window.sessionStorage getter itself (storage blocked for the site).
    const real = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    try {
      expect(keys.set('gemini', 'AIzaTEST2222222222222efgh', { remember: false })).toEqual({ ok: false, code: 'E-KEY-STORAGE', last4: 'efgh' });
      expect(getKey('gemini')?.key).toBe('AIzaTEST2222222222222efgh');
      expect(keys.list()).toEqual([{ provider: 'gemini', last4: 'efgh', remembered: false, endpoint: null }]);
      expect(() => keys.remove('openai')).not.toThrow();
      keys.wipeAll();
      expect(getKey('gemini')).toBeNull();
    } finally {
      if (real !== undefined) Object.defineProperty(globalThis, 'sessionStorage', real);
    }
  });
});

describe('keys.wipeAll (AC-9, I-22)', () => {
  it('removes every cp.byok.v1. entry in both areas and memory, leaves other keys, and can run twice', async () => {
    const { keys, getKey } = await fresh();
    keys.set('openai', FAKE, { remember: false });
    keys.set('anthropic', 'sk-ant-TEST-111111111111abcd', { remember: true });
    keys.set('local', '', { remember: true, endpoint: 'http://127.0.0.1:11434/v1' });
    localStorage.setItem(`${K}future-provider`, '{"key":"sk-TEST-future"}');
    sessionStorage.setItem('cp.session.v1', '{"role":"guest","code":"X"}');
    localStorage.setItem('cp.lang.v1', '"ja"');
    sessionStorage.refuse = 'QuotaExceededError';
    expect(keys.set('gemini', 'AIzaTEST2222222222222efgh', { remember: false }).ok).toBe(false); // memory only
    sessionStorage.refuse = null;

    keys.wipeAll();
    const left = [...sessionStorage.keys(), ...localStorage.keys()];
    expect(left.filter((k) => k.startsWith(K))).toEqual([]);
    expect(left.sort()).toEqual(['cp.lang.v1', 'cp.session.v1']);
    for (const p of ['openai', 'anthropic', 'gemini', 'local'] as const) expect(getKey(p)).toBeNull();
    expect(keys.list()).toEqual([]);
    expect(() => keys.wipeAll()).not.toThrow();
  });
});

// AC-19 (story 3-2, review O-3, W5 R2 kickoff L4): a key this tab could only keep in memory yields to a key another
// tab saves later. The other tab is simulated as the browser does it: the entry appears in localStorage and this
// window receives a `storage` event (the writing tab never gets one). Requests are read from a scripted fetch.
describe('memory-only key yields to a newer key saved in another tab (AC-19)', () => {
  const K1 = 'sk-TEST-this-tab-memory-key-K1K1';
  const K2 = 'sk-TEST-other-tab-saved-key-K2K2';

  // The statically imported module graph, so chat(), testConnection and the decider read this very store.
  afterEach(() => {
    staticStore.keys.wipeAll();
  });

  function setup() {
    const ks = staticStore;
    localStorage.refuse = 'QuotaExceededError';
    expect(ks.keys.set('openai', K1, { remember: true })).toEqual({ ok: false, code: 'E-KEY-STORAGE', last4: 'K1K1' });
    expect(ks.getKey('openai')?.key).toBe(K1);
    localStorage.refuse = null; // storage has recovered
    const reply = { status: 200, body: { choices: [{ message: { content: '{"action":"fold"}' } }] } };
    const f = createMockFetch([reply, reply, reply]);
    vi.stubGlobal('fetch', f);
    const sendAll = async (): Promise<string[]> => {
      await chat({ provider: 'openai', model: 'm', messages: [{ role: 'user', content: 'x' }], maxTokens: 1, timeoutMs: 10_000 });
      await testConnection('openai', 'm');
      const input = {
        v: 1,
        seat: 0,
        view: { seats: [], hand: null, me: { holeCards: null } },
        legal: { fold: true, check: false, call: null, bet: null, raise: null, allIn: { to: 0 }, reopened: true },
        metrics: {
          equity: { value: 0.5, method: 'exact', samples: null, halfWidth95: null, opponents: 1 },
          potOdds: null,
          requiredEquity: null,
          effectiveStack: 0,
          spr: null,
          position: { label: 'BB', inPosition: null },
          verdict: null,
          basis: 'vs_random_hands',
        },
        style: 'balanced',
        lang: 'en',
        name: 'Bot',
        model: { provider: 'openai', model: 'm' },
        chatTail: [],
        myPriorThoughts: [],
      } as unknown as Parameters<ReturnType<typeof createLlmBotDecider>['decide']>[0];
      await createLlmBotDecider().decide(input, new AbortController().signal);
      return f.calls.map((c) => c.headers.authorization ?? '');
    };
    return { ...ks, sendAll };
  }

  const otherTabSaves = (newValue: string | null, key = `${K}openai`): void => {
    if (newValue === null) localStorage.removeItem(key);
    else localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  };

  it('another tab saves K2: chat(), testConnection and the decider all send K2; list() shows its last4; K1 is dropped', async () => {
    const { keys, getKey, sendAll } = setup();
    otherTabSaves(JSON.stringify({ key: K2 }));
    expect(await sendAll()).toEqual([`Bearer ${K2}`, `Bearer ${K2}`, `Bearer ${K2}`]);
    expect(keys.list()).toEqual([{ provider: 'openai', last4: 'K2K2', remembered: true, endpoint: null }]);
    // Dropped, not just shadowed: when the other tab later removes K2, K1 does not come back.
    otherTabSaves(null);
    expect(getKey('openai')).toBeNull();
  });

  it('control: storage recovers but nobody saves a new key -> K1 stays (the failed-write fallback is kept)', async () => {
    const { keys, sendAll } = setup();
    expect(await sendAll()).toEqual([`Bearer ${K1}`, `Bearer ${K1}`, `Bearer ${K1}`]);
    expect(keys.list()).toEqual([{ provider: 'openai', last4: 'K1K1', remembered: false, endpoint: null }]);
  });

  it('events that are not a new valid key for that provider change nothing', async () => {
    const { getKey } = setup();
    otherTabSaves(null); // a removal
    otherTabSaves('not json');
    otherTabSaves(JSON.stringify({ nope: 1 }));
    localStorage.removeItem(`${K}openai`);
    otherTabSaves(JSON.stringify({ key: K2 }), `${K}anthropic`); // another provider
    window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null })); // clear() in another tab
    window.dispatchEvent(new StorageEvent('storage', { key: 'cp.lang.v1', newValue: '"ja"' }));
    expect(getKey('openai')?.key).toBe(K1);
    expect(getKey('anthropic')?.key).toBe(K2);
  });

  it('without an event, an older stored copy the page could not remove never beats the memory key', () => {
    const { keys, getKey } = staticStore;
    localStorage.setItem(`${K}openai`, JSON.stringify({ key: 'sk-TEST-older-key-K0K0K0K0' }));
    localStorage.refuse = 'SecurityError';
    localStorage.refuseRemove = true;
    expect(keys.set('openai', K1, { remember: true }).ok).toBe(false);
    localStorage.refuse = null;
    localStorage.refuseRemove = false; // readable again, the older copy is still there
    expect(getKey('openai')?.key).toBe(K1);
    expect(keys.list()[0]?.last4).toBe('K1K1');
  });

  it('a page that never failed a write is not listening at all', async () => {
    const add = vi.spyOn(globalThis, 'addEventListener');
    const { keys } = await fresh();
    keys.set('openai', FAKE, { remember: true });
    expect(add.mock.calls.filter(([type]) => type === 'storage')).toEqual([]);
    add.mockRestore();
  });
});

describe('keyFingerprint (3-2 D-S15: unblock a bot when its key changes)', () => {
  it('null without a key; stable for the same key; changes with the key and with the local endpoint; never the key', async () => {
    const { keys, keyFingerprint } = await fresh();
    expect(keyFingerprint('openai')).toBeNull();
    keys.set('openai', FAKE, { remember: false });
    const a = keyFingerprint('openai');
    expect(Number.isInteger(a)).toBe(true);
    keys.set('openai', FAKE, { remember: true }); // same key, other area
    expect(keyFingerprint('openai')).toBe(a);
    keys.set('openai', `${FAKE}2`, { remember: false });
    expect(keyFingerprint('openai')).not.toBe(a);
    keys.set('local', '', { remember: false });
    const l1 = keyFingerprint('local');
    keys.set('local', '', { remember: false, endpoint: 'http://127.0.0.1:11434/v1' });
    expect(keyFingerprint('local')).not.toBe(l1);
    expect(String(keyFingerprint('openai'))).not.toContain('TEST');
  });
});

// R3-L5 (SEC-R3-04): the "Other model…" field refuses key-shaped text. Fake keys are assembled at run time from a
// prefix and filler, so no complete key shape is a literal in this file (a secret scanner would rightly flag one);
// each carries TEST. The real lengths are what matter: legacy OpenAI 51, Gemini 39, Anthropic 108 (over the 100
// the field allows, so the cut value is checked too).
describe('looksLikeApiKey (R3-L5)', () => {
  const { looksLikeApiKey } = staticStore;
  const fake = (prefix: string, length: number): string => `${prefix}TEST${'x7Q_'.repeat(40)}`.slice(0, length);
  const SHAPES: Record<string, string> = {
    'OpenAI legacy (sk- + 48)': fake('sk-', 51),
    'OpenAI project key': fake('sk-proj-', 164),
    'OpenAI service account key': fake('sk-svcacct-', 164),
    'OpenAI admin key': fake('sk-admin-', 140),
    'Anthropic key': fake('sk-ant-api03-', 108),
    'Gemini key (AIza + 35)': fake('AIza', 39),
  };

  it.each(Object.entries(SHAPES))('%s is a key alone, cut to the 100-character field, and inside other text', (_, key) => {
    for (const text of [key, key.slice(0, 100), `"${key}"`, `Bearer ${key}`, `  ${key}\n`, `model=${key}`, `my key: ${key} thanks`]) {
      expect(looksLikeApiKey(text), text).toBe(true);
    }
  });

  // The ids a user types into "Other model…" (picker ids, dated ids, Ollama tags, Hugging Face paths, a fine-tune
  // id), long ids up to the 100-character limit, and words that contain "sk-" or "AIza" without being a key.
  const ORDINARY = [
    ...(['openai', 'anthropic', 'gemini', 'local'] as const).flatMap((p) => models.list(p).map((m) => m.id)),
    'gpt-5-mini',
    'gpt-4o-2024-08-06',
    'o3-mini',
    'o4-mini-deep-research-2025-06-26',
    'chatgpt-4o-latest',
    'ft:gpt-4o-mini-2024-07-18:my-org:custom-suffix:AbC12xYz',
    'claude-3-5-sonnet-20241022',
    'claude-opus-4-1-20250805',
    'gemini-2.5-pro-preview-06-05',
    'models/gemini-2.0-flash-001',
    'llama3.1:8b',
    'qwen2.5-coder:32b-instruct-q4_K_M',
    'deepseek-r1:70b',
    'gpt-oss:120b',
    'hf.co/bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M',
    'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    'mistral-large-latest',
    'sky-t1-32b-preview',
    `llama3@sha256:${'0123456789abcdef'.repeat(4)}`,
    'task-specific-classifier-v2-0000000000',
    'risk-averse-finetune-2025-01-01-abcdefgh',
    // Glued "sk-" near misses (SEC-R3C-03 branch 2 needs an upper-case letter AND a digit in the 41 after "sk-").
    'whisk-classifier-2025-01-01-abcdefghijklmnop',
    'task-Specific-Classifier-Version-Alpha-Beta',
    'gpt-4o-mini',
    'claude-sonnet-5-5',
    'gemini-2.5-flash',
    'クロード',
    'a'.repeat(100),
    '',
  ];

  it('no ordinary model id (picker list, dated and tagged ids, paths, near misses) looks like a key', () => {
    expect(ORDINARY.filter((id) => looksLikeApiKey(id))).toEqual([]);
    expect(ORDINARY.length).toBeGreaterThan(25); // the picker ids were really included
  });

  it('the floor of each shape: one character short is not a key', () => {
    expect(looksLikeApiKey(fake('sk-', 23))).toBe(true); // sk- + 20
    expect(looksLikeApiKey(fake('sk-', 22))).toBe(false); // sk- + 19
    expect(looksLikeApiKey(fake('AIza', 39))).toBe(true);
    expect(looksLikeApiKey(fake('AIza', 38))).toBe(false); // AIza + 34
    expect(looksLikeApiKey(`x${fake('sk-', 23)}`)).toBe(true); // glued sk- + 20 (body has T and 7)
    expect(looksLikeApiKey(`x${fake('sk-', 22)}`)).toBe(false); // glued sk- + 19
  });

  // SEC-R3C-03 (lead R4 L2): a key pasted right behind the id the field already holds (update mode opens the field
  // filled with the seated bot's id), with no space, is still a key. Before R4 every one of these was false.
  it('a key glued right after a letter or digit (behind a model id) is still a key', () => {
    for (const [, key] of Object.entries(SHAPES)) {
      for (const id of ['gpt-4o-mini', 'claude-sonnet-5-5', 'gemini-2.5-flash', 'llama3.1:8b', 'x', '7']) {
        expect(looksLikeApiKey(`${id}${key}`), `${id}+key`).toBe(true);
        expect(looksLikeApiKey(`${id}${key}`.slice(0, 100)), `${id}+key cut to 100`).toBe(true);
      }
    }
    expect(looksLikeApiKey(`k${fake('AIza', 39)}`)).toBe(true);
    expect(looksLikeApiKey(`gpt-4o-mini${fake('sk-proj-', 164)}`)).toBe(true);
  });

  it('the glued branch needs a random-looking body: lower-case only or no digit is an ordinary id', () => {
    expect(looksLikeApiKey(`xsk-${'a1'.repeat(20)}`)).toBe(false); // digits, no upper case
    expect(looksLikeApiKey(`xsk-${'aB'.repeat(20)}`)).toBe(false); // upper case, no digit
    expect(looksLikeApiKey(`xsk-${'a'.repeat(41)}B7${'a'.repeat(10)}`)).toBe(false); // both, but after the first 41
    expect(looksLikeApiKey(`xsk-${'a'.repeat(39)}B7${'a'.repeat(10)}`)).toBe(true); // both within the first 41
    for (const id of ['gpt-4o-mini', 'claude-sonnet-5-5', 'gemini-2.5-flash']) expect(looksLikeApiKey(id), id).toBe(false);
  });

  it('reads no stored key: the answer is the same with a key saved and without', async () => {
    const { keys: store, looksLikeApiKey: shape } = await fresh();
    const saved = fake('sk-', 51);
    expect(shape('gpt-5-mini')).toBe(false);
    store.set('openai', saved, { remember: false });
    expect(shape('gpt-5-mini')).toBe(false);
    expect(shape(saved)).toBe(true);
    store.wipeAll();
    expect(shape(saved)).toBe(true);
  });
});

// R3-L8 (SEC-R3-08): another tab's "Delete everything" reaches this tab's keys. storage posts {type: 'storage.wiped'}
// on BroadcastChannel 'checky' when its wipeAll resolves (backend.md section 0); this tab's sessionStorage keys and
// memory copies are reachable only from here, so the key store wipes them when it hears that message.
describe('wipe message from another tab (R3-L8)', () => {
  /** A key in each place this tab can hold one: sessionStorage (remember off), localStorage, page memory. */
  function holdKeys(keys: typeof staticStore.keys): void {
    keys.set('openai', FAKE, { remember: false });
    keys.set('anthropic', 'sk-ant-TEST-111111111111abcd', { remember: true });
    sessionStorage.refuse = 'QuotaExceededError';
    expect(keys.set('gemini', 'AIzaTEST2222222222222efgh', { remember: false }).ok).toBe(false); // memory only
    sessionStorage.refuse = null;
    sessionStorage.setItem('cp.session.v1', '{"role":"guest","code":"X"}');
    expect(keys.list().map((k) => k.provider)).toEqual(['openai', 'anthropic', 'gemini']);
  }

  it('the wipe message clears memory and both areas; nothing else on the channel does anything', async () => {
    const { keys, onWipeMessage } = await fresh();
    holdKeys(keys);
    for (const other of [null, undefined, 'storage.wiped', ['storage.wiped'], {}, { type: 'storage.wipe' }, { type: 'STORAGE.WIPED' }, { kind: 'storage.wiped' }, { type: 1 }]) {
      onWipeMessage(other);
      expect(keys.list(), JSON.stringify(other)).toHaveLength(3);
    }
    onWipeMessage({ type: 'storage.wiped' });
    expect(keys.list()).toEqual([]);
    expect([...sessionStorage.keys(), ...localStorage.keys()].filter((k) => k.startsWith(K))).toEqual([]);
    expect(sessionStorage.getItem('cp.session.v1')).not.toBeNull(); // not ours: the app's session entry is storage's
    expect(() => onWipeMessage({ type: 'storage.wiped' })).not.toThrow(); // idempotent
  });

  it('a browser without BroadcastChannel, or one whose constructor throws, still loads the key store', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const a = await fresh();
    a.keys.set('openai', FAKE, { remember: false });
    expect(a.keys.list()).toHaveLength(1);
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        constructor() {
          throw new DOMException('denied', 'SecurityError');
        }
      },
    );
    const b = await fresh();
    expect(b.keys.list()).toHaveLength(1);
    b.keys.wipeAll();
    expect(b.keys.list()).toEqual([]);
  });

  // Last in the file on purpose: every module instance fresh() made above listens too, and one of them may hear
  // this post after the test ends; nothing runs after it to be disturbed.
  it('a real post on BroadcastChannel("checky") from another tab wipes this tab (listening from module load)', async () => {
    const { keys } = await fresh();
    holdKeys(keys);
    const otherTab = new BroadcastChannel('checky');
    try {
      otherTab.postMessage({ type: 'storage.wiped' });
      await vi.waitFor(() => expect(keys.list()).toEqual([]));
      expect([...sessionStorage.keys(), ...localStorage.keys()].filter((k) => k.startsWith(K))).toEqual([]);
    } finally {
      otherTab.close();
    }
  });
});
