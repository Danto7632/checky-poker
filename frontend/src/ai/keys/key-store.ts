// BYOK key store (A-AI-KEYS, storage.webstorage.v1, SS18, ADR-0009). The only code that reads or writes
// `cp.byok.v1.<provider>` (lint: the literal is allowed in ai/keys/** only).
//
// remember off (default) -> sessionStorage, on -> localStorage, same key, value {key, endpoint?}; the other area's
// copy is removed. Keys never go to IndexedDB, exports, URLs, logs or error objects. If Web Storage refuses the
// write (SecurityError, QuotaExceededError, storage disabled) the key lives in this page's memory only and set()
// reports E-KEY-STORAGE; requests can still use it until the page is closed (M17S-19 3).
//
// Memory holds only those failed writes. A key that was stored is read back from storage on every get(), so a
// removal in another tab is seen at the next request instead of a stale in-memory copy being used.
// The local provider's endpoint (Ollama URL) is stored here and nowhere else (M33-03); its key may be ''.
import type { ProviderId } from '@checky/engine/protocol';

const PROVIDERS = ['openai', 'anthropic', 'gemini', 'local'] as const satisfies readonly ProviderId[];
const PREFIX = 'cp.byok.v1.';
const storageKey = (p: ProviderId): string => `${PREFIX}${p}`;

export interface StoredKey {
  key: string;
  /** local only; null = the default endpoint. */
  endpoint: string | null;
}

export interface KeyListItem {
  provider: ProviderId;
  last4: string;
  remembered: boolean;
  endpoint: string | null;
}

export type KeySetResult = { ok: true; last4: string } | { ok: false; code: 'E-KEY-STORAGE'; last4: string };

const memory = new Map<ProviderId, StoredKey>();

type Area = 'sessionStorage' | 'localStorage';

/** The storage object, or null when the browser refuses access to it (the getter itself can throw). */
function area(name: Area): Storage | null {
  try {
    return globalThis[name];
  } catch {
    return null;
  }
}

/** Last four characters for the key list. Too short a value would be mostly shown, so it shows nothing. */
function last4(key: string): string {
  return key.length >= 8 ? key.slice(-4) : '';
}

/** Parses a stored value. Storage is outside our control (devtools, extensions), so anything else is "no key". */
function parse(raw: string | null): StoredKey | null {
  if (raw === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const key: unknown = Reflect.get(v, 'key');
  const endpoint: unknown = Reflect.get(v, 'endpoint');
  if (typeof key !== 'string' || (endpoint !== undefined && typeof endpoint !== 'string')) return null;
  return { key, endpoint: endpoint ?? null };
}

function read(name: Area, p: ProviderId): StoredKey | null {
  try {
    return parse(area(name)?.getItem(storageKey(p)) ?? null);
  } catch {
    return null;
  }
}

function removeFrom(name: Area, p: ProviderId): void {
  try {
    area(name)?.removeItem(storageKey(p));
  } catch {
    // Unreadable storage holds nothing we could remove.
  }
}

function isProvider(p: unknown): p is ProviderId {
  return typeof p === 'string' && (PROVIDERS as readonly string[]).includes(p);
}

/**
 * Saves a key (trimmed) and, for 'local', the endpoint. A cloud key must not be empty; 'local' may have '' (the
 * endpoint is what matters). Throws RangeError for an unknown provider or an empty cloud key (caller bugs: the key
 * screen validates first).
 */
function set(provider: ProviderId, key: string, opts: { remember: boolean; endpoint?: string }): KeySetResult {
  if (!isProvider(provider)) throw new RangeError('keys.set: unknown provider');
  const k = key.trim();
  if (k === '' && provider !== 'local') throw new RangeError('keys.set: empty key');
  const ep = provider === 'local' ? opts.endpoint?.trim() : undefined;
  const entry: StoredKey = { key: k, endpoint: ep === undefined || ep === '' ? null : ep };
  const value = JSON.stringify(entry.endpoint === null ? { key: k } : { key: k, endpoint: entry.endpoint });
  const target: Area = opts.remember ? 'localStorage' : 'sessionStorage';
  removeFrom(opts.remember ? 'sessionStorage' : 'localStorage', provider);
  try {
    const s = area(target);
    if (s === null) throw new DOMException('storage unavailable', 'SecurityError');
    s.setItem(storageKey(provider), value);
  } catch {
    // Whatever was there before is now out of date: this page uses the memory copy, nothing else does.
    removeFrom(target, provider);
    memory.set(provider, entry);
    return { ok: false, code: 'E-KEY-STORAGE', last4: last4(k) };
  }
  memory.delete(provider);
  return { ok: true, last4: last4(k) };
}

/** ai internal only (never exported from the ai index, ADR-0009): the key and endpoint a request should use. */
export function getKey(provider: ProviderId): StoredKey | null {
  return memory.get(provider) ?? read('sessionStorage', provider) ?? read('localStorage', provider);
}

function list(): KeyListItem[] {
  const out: KeyListItem[] = [];
  for (const provider of PROVIDERS) {
    const mem = memory.get(provider);
    const session = mem === undefined ? read('sessionStorage', provider) : null;
    const local = mem === undefined && session === null ? read('localStorage', provider) : null;
    const entry = mem ?? session ?? local;
    if (entry === null) continue;
    out.push({ provider, last4: last4(entry.key), remembered: local !== null, endpoint: entry.endpoint });
  }
  return out;
}

function remove(provider: ProviderId): void {
  memory.delete(provider);
  removeFrom('sessionStorage', provider);
  removeFrom('localStorage', provider);
}

/** I-22: every `cp.byok.v1.` entry in both areas (unknown providers included) and the memory copies. Idempotent. */
function wipeAll(): void {
  memory.clear();
  for (const name of ['sessionStorage', 'localStorage'] as const) {
    try {
      const s = area(name);
      if (s === null) continue;
      // Collect first: removing while walking by index shifts the remaining entries.
      const doomed: string[] = [];
      for (let i = 0; i < s.length; i += 1) {
        const k = s.key(i);
        if (k?.startsWith(PREFIX) === true) doomed.push(k);
      }
      for (const k of doomed) s.removeItem(k);
    } catch {
      // A storage that cannot be read holds no key of ours that a request could use.
    }
  }
}

/** A-AI-KEYS module object (no factory, AF-17). `get` is deliberately not part of it. */
export const keys = { list, set, remove, wipeAll };
