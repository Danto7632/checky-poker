// In-memory StorageApi with the same shape as @/storage (api.storage.v1) — a test double for screen tests (the app
// uses createStorage from @/storage; tests that check storage behaviour use the real module on fake-indexeddb).
// Nothing survives a reload.
//
// It keeps the contract behaviours screens depend on: consent/lang are synchronous, profile.save validates the
// nickname with the shared rule and also writes lang (S11-F07), settings.patch rejects forbidden fields, and the hand
// list is newest first with the mode / favourite filters and 50-row pages (story 4-1 I-21 shape). Export, import and
// wipe are inert stand-ins: S-02's own tests run against the real storage.
import { normalizeNickname, type Lang } from '@checky/engine/protocol';
import { summarizeRecord, type HandRecordV1 } from '@checky/engine/record';
import { defaults } from '@/config';
import type { AppSettings, HandListItem, LocalProfile, StorageApi, StorageIssue } from '@/storage';

const FORBIDDEN = new Set(['apiKey', 'key', 'secret', 'token']);

function hasForbidden(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([k, v]) => FORBIDDEN.has(k) || hasForbidden(v));
}

export const DEFAULT_SETTINGS: AppSettings = {
  sound: false,
  musicVolume: 40,
  effectsVolume: 100,
  muted: false,
  chipUnit: 'chips',
  shortcutsOn: true,
  shortcutKeys: { fold: 'f', call: 'c', raise: 'r', unit: 'u', pause: 'p', mute: 'm', thoughts: 't' },
  thoughtsOpen: true,
  liveEquityPractice: true,
  lastRoomSettings: null,
  lastPracticeBots: null,
  providerModels: {},
  llmCap: 300,
};

export interface MemoryStorage extends StorageApi {
  /** Test helper: simulate an issue (E-STO-UNAVAILABLE ...). */
  setIssue(issue: StorageIssue | null): void;
}

export function createMemoryStorage(seed: { profile?: LocalProfile | null; consentVersion?: number | null; lang?: Lang | null } = {}): MemoryStorage {
  let profile: LocalProfile | null = seed.profile ?? null;
  let consent: { version: number; acceptedAt: string } | null =
    seed.consentVersion == null ? null : { version: seed.consentVersion, acceptedAt: '2026-11-01T00:00:00.000Z' };
  let lang: Lang | null = seed.lang ?? null;
  let settings: AppSettings = { ...DEFAULT_SETTINGS };
  let issue: StorageIssue | null = null;
  const issueListeners = new Set<(i: StorageIssue | null) => void>();
  const rows = new Map<string, { rec: HandRecordV1; fav: boolean }>();
  const item = ({ rec, fav }: { rec: HandRecordV1; fav: boolean }): HandListItem => {
    const sum = summarizeRecord(rec);
    return { id: rec.id, playedAt: rec.playedAt, mode: rec.mode, myPosition: sum.myPosition, myCards: sum.myCards, myNet: sum.myNet, bigBlind: rec.table.bb, favorite: fav, botCount: sum.botCount };
  };

  return {
    profile: {
      get: () => Promise.resolve(profile === null ? null : { ...profile }),
      save: (p) => {
        const nickname = normalizeNickname(p.nickname, defaults.DV16);
        // Same failure shape as CheckyError (app code matches on `code`, never on the class).
        if (nickname === null) return Promise.reject(Object.assign(new Error('E-PROFILE-NICK-INVALID'), { code: 'E-PROFILE-NICK-INVALID' }));
        profile = { nickname, avatarSeed: p.avatarSeed, lang: p.lang, updatedAt: new Date().toISOString() };
        lang = p.lang;
        return Promise.resolve();
      },
    },
    device: {
      getSecret: () => Promise.resolve(new Uint8Array(32)),
      roomPlayerKey: () => Promise.resolve('memory-rpk-00000000000'),
      regenerate: () => Promise.resolve(),
    },
    settings: {
      get: () => Promise.resolve({ ...settings }),
      patch: (partial) => {
        if (hasForbidden(partial)) return Promise.reject(new TypeError('forbidden settings field'));
        settings = { ...settings, ...partial };
        return Promise.resolve({ ...settings });
      },
    },
    consent: {
      get: () => (consent === null ? null : { ...consent }),
      accept: (version) => {
        consent = { version, acceptedAt: new Date().toISOString() };
      },
      clear: () => {
        consent = null;
      },
    },
    lang: {
      get: () => lang,
      set: (l) => {
        lang = l;
      },
    },
    hands: {
      put: (rec) => {
        if (rec.playedAt === '') return Promise.reject(new TypeError('hands.put: playedAt is empty')); // as the real store
        const prev = rows.get(rec.id);
        rows.set(rec.id, { rec: { ...rec, coaching: prev?.rec.coaching ?? rec.coaching }, fav: prev?.fav ?? false });
        return Promise.resolve();
      },
      get: (id) => Promise.resolve(rows.get(id)?.rec ?? null),
      list: (opts = {}) => {
        const all = [...rows.values()]
          .filter((r) => (opts.mode === undefined || r.rec.mode === opts.mode) && (opts.favorite !== true || r.fav))
          .sort((a, b) => b.rec.playedAt.localeCompare(a.rec.playedAt) || b.rec.id.localeCompare(a.rec.id));
        const start = opts.cursor === undefined ? 0 : Math.max(0, all.findIndex((r) => r.rec.id === opts.cursor) + 1);
        const page = all.slice(start, start + Math.min(opts.limit ?? 50, 50));
        const last = page.at(-1);
        return Promise.resolve({ items: page.map(item), next: last !== undefined && start + page.length < all.length ? last.rec.id : null });
      },
      setFavorite: (id, on) => {
        const r = rows.get(id);
        if (r !== undefined) r.fav = on;
        return Promise.resolve();
      },
      attachCoaching: (id, coaching) => {
        const r = rows.get(id);
        if (r !== undefined) r.rec = { ...r.rec, coaching };
        return Promise.resolve();
      },
      count: () => Promise.resolve(rows.size),
    },
    exportAll: () => Promise.resolve(new Blob(['{}'], { type: 'application/json' })),
    importAll: () => Promise.resolve({ added: 0, skippedDuplicate: 0, profileApplied: false, settingsApplied: false }),
    wipeAll: () => {
      rows.clear();
      return Promise.resolve();
    },
    issue: () => issue,
    onIssue: (listener) => {
      issueListeners.add(listener);
      return () => issueListeners.delete(listener);
    },
    setIssue: (next) => {
      issue = next;
      for (const l of issueListeners) l(next);
    },
  };
}
