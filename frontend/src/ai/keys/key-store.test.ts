// AC-2 (where keys live), AC-3 (replace / remove), AC-4 (E-KEY-STORAGE memory fallback), AC-9 (I-22 wipeAll).
// Both Web Storage areas are replaced by MemStorage (a Map behind the Storage interface) so a write can be made to
// throw: happy-dom does not route calls through Storage.prototype, so a prototype spy would not reach them. A fresh
// module per case because the memory fallback is module state. Every key below is a made-up test value (K7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLlmBotDecider } from '../bot/llm-decider';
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
