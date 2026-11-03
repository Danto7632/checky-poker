// AC-2 (where keys live), AC-3 (replace / remove), AC-4 (E-KEY-STORAGE memory fallback), AC-9 (I-22 wipeAll).
// Both Web Storage areas are replaced by MemStorage (a Map behind the Storage interface) so a write can be made to
// throw: happy-dom does not route calls through Storage.prototype, so a prototype spy would not reach them. A fresh
// module per case because the memory fallback is module state. Every key below is a made-up test value (K7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const K = 'cp.byok.v1.';
const FAKE = 'sk-TEST-0000000000000000wxyz';

/** Web Storage over a Map. `refuse` makes setItem throw that DOMException name, as a full or blocked store does. */
class MemStorage implements Storage {
  private readonly m = new Map<string, string>();
  refuse: string | null = null;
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
