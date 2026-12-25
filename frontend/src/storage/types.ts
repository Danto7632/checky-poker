// Public shapes of the storage module (api.storage.v1, storage.idb.v1, storage.webstorage.v1 — R0 part).
//
// Sync rule (S11-F10): only the localStorage-backed parts (consent, lang) are synchronous; everything that
// touches IndexedDB or crypto.subtle returns a Promise. Story 4-1 (R3) completed the contract: exportAll, importAll
// and wipeAll on StorageApi; the mode/favorite filters, setFavorite and attachCoaching on HandStore (I-21).
import type {
  BotSpec,
  Card,
  HandRecordV1,
  Lang,
  ProviderId,
  RecordMode,
  RoomSettings,
} from '@checky/engine/record';

export interface LocalProfile {
  nickname: string;
  avatarSeed: number;
  lang: Lang;
  /** ISO 8601 */
  updatedAt: string;
}

/** What a table shortcut does; `ShortcutKeys` holds the key of each. */
export type ShortcutAction = 'fold' | 'call' | 'raise' | 'unit' | 'pause' | 'mute' | 'thoughts';
/** One printable ASCII character per action, lower case, all different (import-schema isShortcutKey). */
export type ShortcutKeys = Record<ShortcutAction, string>;

export interface AppSettings {
  /**
   * Unused since 1.0.4-p10. Every row saved before then holds `false` without the player ever having seen a switch, so
   * reading it would keep them silent. Still accepted, so older files import.
   */
  sound: boolean;
  /** 0..100, whole numbers. */
  musicVolume: number;
  /** 0..100, whole numbers. */
  effectsVolume: number;
  /** Silences music and effects; the two volumes keep their values. */
  muted: boolean;
  /** Unit of the chip amounts on the table, in replays and in the history. */
  chipUnit: 'chips' | 'bb';
  /** The table's single-key shortcuts as a whole. */
  shortcutsOn: boolean;
  shortcutKeys: ShortcutKeys;
  /**
   * The bots' thoughts panel is unfolded: from 1024 px the whole side panel (chat included), below it the sheet that
   * rises after a hand. Folded, it stays folded on the next hands.
   */
  thoughtsOpen: boolean;
  liveEquityPractice: boolean;
  lastRoomSettings: RoomSettings | null;
  lastPracticeBots: BotSpec[] | null;
  providerModels: Partial<Record<ProviderId, string>>;
  llmCap: number;
}

export interface HandListItem {
  id: string;
  playedAt: string;
  mode: RecordMode;
  myPosition: string | null;
  myCards: [Card, Card] | null;
  myNet: number | null;
  /** The hand's own big blind, so its net can be shown in BB. */
  bigBlind: number;
  favorite: boolean;
  botCount: number;
}

export interface ProfileStore {
  get(): Promise<LocalProfile | null>;
  /** Throws CheckyError('E-PROFILE-NICK-INVALID'). Also writes cp.lang.v1 with the same language. */
  save(p: { nickname: string; avatarSeed: number; lang: Lang }): Promise<void>;
}

export interface LangStore {
  get(): Lang | null;
  set(lang: Lang): void;
}

export interface DeviceStore {
  /** 32 bytes, created on first use, never exported. */
  getSecret(): Promise<Uint8Array>;
  /** rpk = b64url(SHA-256('checky/rpk/v1' || secret || roomCode))[0..22] */
  roomPlayerKey(code: string): Promise<string>;
  regenerate(): Promise<void>;
}

export interface SettingsStore {
  get(): Promise<AppSettings>;
  /** Throws TypeError when `partial` carries a forbidden field (apiKey, key, secret, token) at any depth. */
  patch(partial: Partial<AppSettings>): Promise<AppSettings>;
}

export interface ConsentStore {
  get(): { version: number; acceptedAt: string } | null;
  accept(version: number): void;
  clear(): void;
}

/** The coaching block a record carries (record.hand.v1 `coaching`, non-null). */
export type HandCoaching = NonNullable<HandRecordV1['coaching']>;

export interface HandListOptions {
  /** Only this mode. */
  mode?: RecordMode;
  /** true = favourites only. false or absent = no favourite filter (there is no "not favourite" filter). */
  favorite?: boolean;
  /** The `next` of the previous page, unchanged. A cursor that does not decode restarts at the first page. */
  cursor?: string;
  /** 1..50, default 50; larger values are cut to 50. */
  limit?: number;
}

export interface HandStore {
  /**
   * playedAt must be filled (TypeError on ''). Re-saving the same id keeps the stored fav and coaching. A record the
   * import would refuse is refused here too, in every mode (TypeError 'hands.put: record refused at <path>', R3-L1):
   * what storage holds can always be exported and imported again.
   */
  put(rec: HandRecordV1): Promise<void>;
  get(id: string): Promise<HandRecordV1 | null>;
  /** Newest first; equal playedAt -> id descending. Filters per HandListOptions; `next` is null on the last page. */
  list(opts?: HandListOptions): Promise<{ items: HandListItem[]; next: string | null }>;
  /** Marks or unmarks a favourite. An unknown id changes nothing (no error). */
  setFavorite(id: string, on: boolean): Promise<void>;
  /**
   * Stores the coaching on the record (body.coaching; the row summary is unchanged). Exactly the keys of
   * HandCoaching are accepted — anything else (a key, a chat line ...) is a TypeError. An unknown id changes nothing.
   */
  attachCoaching(id: string, coaching: HandCoaching): Promise<void>;
  count(): Promise<number>;
}

/** api.storage.v1 ImportReport. skippedDuplicate counts ids already stored and repeats inside the file. */
export interface ImportReport {
  added: number;
  skippedDuplicate: number;
  profileApplied: boolean;
  settingsApplied: boolean;
  /**
   * Top-level settings keys of the file that were not applied (R3-L3): keys this build does not know, and an llmCap
   * outside 1..DV10. 0 when settings were not applied. createStorage always sets it; optional only so StorageApi
   * test doubles written before this field still type-check.
   */
  skippedSettings?: number;
}

/**
 * exportAll's result: the export.file.v1 Blob itself, plus how many stored records were left out because an import
 * would refuse them (R3-L1: stored before hands.put checked every record — a tampered host view, an old build). The
 * file therefore always imports again. createStorage always sets skippedRecords (0 normally); optional only so
 * StorageApi test doubles that return a plain Blob still type-check.
 */
export type ExportBlob = Blob & { readonly skippedRecords?: number };

export interface ImportOptions {
  /** Default true: the file's profile and settings replace this browser's. */
  withProfileSettings?: boolean;
  /** {checked: 0, total} once when checking starts, then every 500 records, then once at the end (PH-17). */
  onProgress?: (p: { checked: number; total: number }) => void;
}

/**
 * Storage problems the app shows as a banner (E-STO-UNAVAILABLE at open or when localStorage refuses the consent
 * write — R0-L2, E-STO-QUOTA per failed write, E-STO-BLOCKED while an open of ours waits on another tab or another
 * tab holds a newer database version — this tab then runs in memory until reloaded). A deletion by another tab is
 * not an issue: the next call reopens. E-STO-UNAVAILABLE never changes once set. The game keeps running in every case.
 */
export type StorageIssue = 'E-STO-UNAVAILABLE' | 'E-STO-QUOTA' | 'E-STO-BLOCKED';

export interface StorageApi {
  profile: ProfileStore;
  device: DeviceStore;
  settings: SettingsStore;
  consent: ConsentStore;
  lang: LangStore;
  hands: HandStore;
  /**
   * export.file.v1 as an application/json Blob (one readonly transaction). No API key, device secret, room code or
   * rpk can be in it: none of them is stored in IndexedDB profile/settings/hands. The download name is the app's.
   * Only records the import accepts are written; the rest are counted in skippedRecords (ExportBlob).
   */
  exportAll(): Promise<ExportBlob>;
  /**
   * All or nothing: every record is checked before one readwrite transaction writes anything. Rejects with
   * CheckyError E-STO-IMPORT-FORMAT | E-STO-IMPORT-NEWER | E-STO-IMPORT-CORRUPT | E-STO-QUOTA — and then nothing
   * changed. Accepts any Blob (a File is one).
   */
  importAll(file: Blob, opts?: ImportOptions): Promise<ImportReport>;
  /**
   * Deletes the `checky` database and the five non-key cp.* Web Storage entries (data-model-erd section 8). Never
   * touches the API-key entries (ai/keys) — the app calls keys.wipeAll() first. Rejects with CheckyError
   * E-STO-BLOCKED (another tab holds the database; the deletion still completes once it closes) or
   * E-STO-WIPE-FAILED; calling again continues. Each time it resolves it posts WIPE_CHANNEL {type:'storage.wiped'}
   * to this origin's other tabs (R3-L8).
   */
  wipeAll(): Promise<void>;
  /** Current issue, or null. Updated asynchronously (IndexedDB opens lazily). */
  issue(): StorageIssue | null;
  /** Called on every issue change; returns unsubscribe. */
  onIssue(listener: (issue: StorageIssue | null) => void): () => void;
}
