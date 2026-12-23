// BYOK key store (A-AI-KEYS, storage.webstorage.v1, SS18, ADR-0009). The only code that reads or writes
// `cp.byok.v1.<provider>` (lint: the literal is allowed in ai/keys/** only).
//
// remember off (default) -> sessionStorage, on -> localStorage, same key, value {key, endpoint?}; the other area's
// copy is removed. Keys never go to IndexedDB, exports, URLs, logs or error objects. If Web Storage refuses the
// write (SecurityError, QuotaExceededError, storage disabled) the key lives in this page's memory only and set()
// reports E-KEY-STORAGE; requests can still use it until the page is closed (M17S-19 3).
//
// Memory holds only those failed writes. A key that was stored is read back from storage on every get(), so a
// removal in another tab is seen at the next request instead of a stale in-memory copy being used. A memory copy
// also yields to a key another tab saves later (`storage` event, story 3-2 AC-19): "for this page" in M17S-19 3
// means "instead of the write that failed" (W5 R2 kickoff L4), not "over newer keys saved elsewhere".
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
 * Another tab wrote one of our entries. A valid new key for a provider this page holds only in memory replaces
 * that memory copy; get() then reads the new key from storage. A removal or an unreadable value changes nothing:
 * only a newer saved key is a reason to stop using the key this page could not store. The event fires in other
 * tabs only (never in the writing one), so a key this page saves itself never comes through here.
 */
function onStorage(e: StorageEvent): void {
  if (e.key === null || !e.key.startsWith(PREFIX)) return;
  const p = e.key.slice(PREFIX.length);
  if (isProvider(p) && memory.has(p) && parse(e.newValue) !== null) memory.delete(p);
}

let watching = false;

/** Listens only once a memory copy exists, so a page that never failed a write adds no listener. */
function watchOtherTabs(): void {
  if (watching || typeof globalThis.addEventListener !== 'function') return;
  globalThis.addEventListener('storage', onStorage);
  watching = true;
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
    watchOtherTabs();
    return { ok: false, code: 'E-KEY-STORAGE', last4: last4(k) };
  }
  memory.delete(provider);
  return { ok: true, last4: last4(k) };
}

/** ai internal only (never exported from the ai index, ADR-0009): the key and endpoint a request should use. */
export function getKey(provider: ProviderId): StoredKey | null {
  return memory.get(provider) ?? read('sessionStorage', provider) ?? read('localStorage', provider);
}

/**
 * ai internal: a 32-bit FNV-1a fingerprint of the key (and local endpoint) a request would use now, null when
 * there is none. The bot decider keeps it, never the key, to notice that a blocked bot's key was replaced
 * (D-S15). It lives in memory only and is never logged. Two different keys share a fingerprint with chance
 * 2^-32; then a blocked bot stays blocked until the key changes again, nothing worse.
 */
export function keyFingerprint(provider: ProviderId): number | null {
  const k = getKey(provider);
  if (k === null) return null;
  const text = `${k.key}\n${k.endpoint ?? ''}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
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

// R3-L8 (SEC-R3-08): "Delete everything" in another tab. When storage's wipeAll resolves it posts
// {type: 'storage.wiped'} on the BroadcastChannel 'checky' (backend.md section 0, R3 closing notice; ai may not import
// storage, so the two literals are restated here). The wiping tab ran keys.wipeAll() first, which also cleared the
// shared localStorage; this tab's sessionStorage keys and memory copies are reachable from this tab only, so it runs
// the same wipe. Idempotent, so the wiping tab hearing its own message (another channel object there) is harmless.
const WIPE_CHANNEL = 'checky';

/** ai internal (tests): the reaction to one message on the wipe channel. Anything but the wipe message is ignored. */
export function onWipeMessage(data: unknown): void {
  if (typeof data === 'object' && data !== null && Reflect.get(data, 'type') === 'storage.wiped') wipeAll();
}

// Listening starts when this module loads, not on first use: a tab reloaded with a session key holds it before any
// call here. A browser without BroadcastChannel, or one that refuses to make it, just gets no cross-tab wipe.
try {
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(WIPE_CHANNEL);
    channel.onmessage = (e: MessageEvent<unknown>) => onWipeMessage(e.data);
    // Node (the test runner) would keep its process alive for an open channel; browsers have no unref.
    const unref: unknown = Reflect.get(channel, 'unref');
    if (typeof unref === 'function') unref.call(channel);
  }
} catch {
  // No channel: this tab keeps its keys until it is closed, as before R3-L8.
}

// The published prefixes of the cloud keys this app takes (K-01). OpenAI (sk-proj-, sk-svcacct-, sk-admin- and the
// legacy sk- + 48) and Anthropic (sk-ant-) share 'sk-'; the 20-character floor is far below every real key and far
// above any model id. Google AI Studio (Gemini) keys are 'AIza' + 35. Three branches:
//   1. 'sk-' + 20 not preceded by a letter or digit: a key on its own or after a quote, space, '=' or "Bearer ".
//   2. 'sk-' glued right after a letter or digit (a key pasted behind the id the field already held — SEC-R3C-03,
//      lead R4 L2): only when the first 41 characters after 'sk-' hold an upper-case letter AND a digit, as a random
//      key body does. Words that merely end in those letters ("task-specific-…", "risk-averse-…2025") are lower-case and
//      stay ordinary model ids.
//   3. 'AIza' + 35 anywhere: no model id carries that run.
const KEY_SHAPE =
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}|sk-(?=[A-Za-z0-9_-]{0,40}[A-Z])(?=[A-Za-z0-9_-]{0,40}[0-9])[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35}/;

/**
 * R3-L5 (SEC-R3-04): whether `text` holds something shaped like a cloud API key, so the "Other model…" field can
 * refuse a key pasted where a model id goes (a model id reaches every seat's view, the records, exports and share
 * links). The whole text is searched, not only its start: a paste often brings a quote, "Bearer " or a line break.
 * A key cut by the field's 100-character limit still matches. Pure: it reads no stored key.
 */
// ponytail: prefix shapes only, so a key without one of these prefixes (an OpenAI-compatible proxy's) passes; the
// glued branch misses a key with no upper-case letter or no digit in the 41 characters after 'sk-' (always for a
// lower-case hex proxy key such as "sk-or-v1-…", 0.07-0.36 % of random OpenAI-shaped keys and none of Anthropic's in a
// seeded 200k sample, R4 close) and refuses an id with a word ending in "sk-" before 20+ mixed-case-and-digit characters
// (e.g. "whisk-Qwen2-7B-Instruct-v1"). On a field report of a missed paste, also compare with the saved keys here
// (they never leave this module); on one of a refused real model id, drop branch 2.
export function looksLikeApiKey(text: string): boolean {
  return KEY_SHAPE.test(text);
}
