// A-STO-EXPORT / A-STO-IMPORT (export.file.v1, SS24): the only way records survive a browser clean-up or a new device
// while there is no server (charter R4).
//
// exportAll reads profile, settings and every hand in ONE readonly transaction and streams them into a Blob made of
// pieces (no single 40 MB string, AP8). What it can contain is fixed by where it reads: IndexedDB profile/settings/
// hands hold no API key (Web Storage, ai/keys only), no device secret (the `device` store is never read here), no
// room code or rpk (cp.session.v1 / never stored) — SC12 by structure. A stored record the import would refuse
// (saved before hands.put checked every record, lead R3-L1) is left out and counted (ExportBlob.skippedRecords), so
// the file always imports again; the import is all or nothing, and one such record used to lose the whole backup.
// A read IndexedDB rejects ends the export with E-STO-BLOCKED (R3-L21, readFailed below); nothing is half-written.
//
// importAll is all or nothing in two phases (data-model import_rules, SS24 rule 3):
//   1. check, outside any transaction: size cap -> JSON -> format -> formatVersion -> top-level keys -> profile,
//      settings (known keys only — unknown ones and an out-of-range llmCap are left out and counted, R3-L3 — then
//      assertNoForbiddenFields, the settings.patch helper) -> favorites -> every record through upgradeRecord, the
//      text clean-up (R3-L2) and the strict check (import-schema.ts) -> the rows to write, with their summaries.
//   2. write, in ONE readwrite transaction over [profile, settings, hands] (db.ts importRows): stored ids are
//      skipped, any failed request aborts it.
// A failure in either phase rejects and leaves the database exactly as it was.
import { CheckyError, isCheckyError } from '@checky/engine/util';
import { summarizeRecord } from '@checky/engine/record';
import { APP_VERSION, debugLog } from '@/config';
import type { Backend, HandRow, KvRow } from './db';
import {
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  SchemaError,
  checkFavorites,
  checkFileShape,
  checkProfile,
  checkSettings,
  importableRecord,
} from './import-schema';
import { profileFromRow } from './profile';
import { FORBIDDEN_FIELDS, assertNoForbiddenFields, defaultSettings, normalizeSettings } from './settings';
import type { ExportBlob, ImportOptions, ImportReport, LangStore } from './types';

// ponytail: fixed 128 MiB import cap (1.6x the data-model section 9 extreme of 80 MB for 10k hands) so a stray huge
// file cannot exhaust the tab before parsing; raise it, or parse the hands array in a stream, if a user's own export
// is ever refused for size.
export const IMPORT_MAX_BYTES = 128 * 1024 * 1024;
/** onProgress cadence (PH-17) — also where checking yields to the event loop so a progress bar can paint. */
const PROGRESS_EVERY = 500;

const corrupt = (cause?: unknown): CheckyError => new CheckyError('E-STO-IMPORT-CORRUPT', cause === undefined ? undefined : { cause });

/**
 * A failed read as a storage code (lead R3-L21 (b) — existing codes only, so S-02 / V-01 show err.<code> instead of
 * nothing). IndexedDB rejects a read transaction when this tab's connection is closing or gone — the usual cause is
 * another tab deleting or upgrading the database while the export starts (the version change closes this
 * connection) — or when the browser's storage fails (UnknownError). E-STO-BLOCKED ("close other tabs and reload")
 * is the code whose remedy fits both: a reload opens a fresh connection. E-STO-UNAVAILABLE does not fit — it is the
 * banner signal of a page running on memory, never a rejection (exceptions 2.6). A CheckyError passes as it is.
 */
const readFailed = (e: unknown): CheckyError => (isCheckyError(e) ? e : new CheckyError('E-STO-BLOCKED', { cause: e }));

export async function exportAll(backend: () => Promise<Backend>): Promise<ExportBlob> {
  const pieces: string[] = [];
  const favorites: string[] = [];
  let skippedRecords = 0;
  const visit = (row: HandRow): void => {
    try {
      importableRecord(row.body);
    } catch {
      skippedRecords += 1; // any throw: the import would refuse this record (it treats every throw as CORRUPT)
      return;
    }
    // The record body as stored (the import cleans its text again); the row's summary and fav are not part of the
    // file (favourites travel in `favorites`).
    pieces.push(pieces.length === 0 ? '' : ',', JSON.stringify(row.body));
    if (row.fav === 1) favorites.push(row.id);
  };
  let read: Awaited<ReturnType<Backend['readAll']>>;
  try {
    read = await (await backend()).readAll(visit);
  } catch (e) {
    throw readFailed(e);
  }
  const { profile, settings } = read;
  if (skippedRecords > 0) debugLog('E-STO-IMPORT-CORRUPT', { exportSkipped: skippedRecords }); // a count, never a record
  const me = profileFromRow(profile);
  const head = JSON.stringify({
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    // null when this browser has no profile yet; importAll then leaves the importing browser's profile alone.
    profile: me === null ? null : { nickname: me.nickname, avatarSeed: me.avatarSeed, lang: me.lang },
    settings: normalizeSettings(settings?.values),
  });
  // `head` is a closed JSON object: reopen it before the closing brace to append hands and favorites.
  const blob = new Blob([head.slice(0, -1), ',"hands":[', ...pieces, '],"favorites":', JSON.stringify(favorites), '}'], { type: 'application/json' });
  return Object.defineProperty(blob, 'skippedRecords', { value: skippedRecords, enumerable: true }) as ExportBlob;
}

// ponytail: setTimeout(0) is throttled to >= 1 s per call in a hidden tab (longer after minutes in Chrome), so a 10,000-
// record import left in a background tab can pass AP9's 20 s; yield with MessageChannel or scheduler.yield() instead
// if a slow background import is ever reported (review 4-1 o-2).
const yieldToBrowser = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function importAll(backend: () => Promise<Backend>, lang: LangStore, file: Blob, opts: ImportOptions = {}): Promise<ImportReport> {
  if (!(file instanceof Blob)) throw new TypeError('importAll: file must be a File or Blob');
  const withProfileSettings = opts.withProfileSettings ?? true;
  const onProgress = opts.onProgress;

  // ---- phase 1: check everything (no transaction is open) ----
  if (file.size > IMPORT_MAX_BYTES) throw new CheckyError('E-STO-IMPORT-FORMAT'); // larger than any export of ours
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch (e) {
    throw corrupt(e); // unreadable, not UTF-8 text or not JSON (also a JSON nested too deep to parse)
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data) || (data as { format?: unknown }).format !== EXPORT_FORMAT) {
    throw new CheckyError('E-STO-IMPORT-FORMAT');
  }
  const version = (data as { formatVersion?: unknown }).formatVersion;
  if (!Number.isSafeInteger(version) || (version as number) < 1) throw corrupt();
  if ((version as number) > EXPORT_FORMAT_VERSION) throw new CheckyError('E-STO-IMPORT-NEWER');
  // formatVersion 1 is the only one so far: the converter chain is the identity (a v2 adds `if (v === 1) …` here).

  let profile: ReturnType<typeof checkProfile>;
  let settings: ReturnType<typeof checkSettings>['values'];
  let skippedSettings: number;
  let favorites: string[];
  try {
    checkFileShape(data);
    profile = checkProfile(data.profile);
    // Known keys first, so what is kept is at most three levels deep: assertNoForbiddenFields recurses, and on an
    // unchecked value a 30 KB file nested 5,000 deep overflowed the stack (a RangeError, review m-1). Unknown keys
    // are dropped unread — except a key-like name (apiKey, key, secret, token), which still refuses the file (AC-2 ⑥:
    // a file that carries a key is not quietly half-imported).
    ({ values: settings, skipped: skippedSettings } = checkSettings(data.settings));
    assertNoForbiddenFields(settings, 'settings'); // Q-014: the same helper settings.patch uses
    for (const k of Object.keys(data.settings as object)) if (FORBIDDEN_FIELDS.includes(k)) throw new TypeError(`forbidden settings field at settings.${k}`);
    favorites = checkFavorites(data.favorites);
  } catch (e) {
    if (e instanceof SchemaError || e instanceof TypeError) throw corrupt(e);
    throw e;
  }

  const total = data.hands.length;
  onProgress?.({ checked: 0, total });
  const rows: HandRow[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < total; i += 1) {
    try {
      const rec = importableRecord(data.hands[i], `hands[${i}]`);
      // A repeat of an id earlier in the same file is skipped like one already stored (it was still checked).
      if (!ids.has(rec.id)) {
        ids.add(rec.id);
        rows.push({ id: rec.id, v: 1, playedAt: rec.playedAt, mode: rec.mode, fav: 0, summary: summarizeRecord(rec), body: rec });
      }
    } catch (e) {
      if (isCheckyError(e)) throw e;
      throw corrupt(e); // SchemaError, or anything a malformed value made the summary or replay throw
    }
    const checked = i + 1;
    if (checked % PROGRESS_EVERY === 0 && checked < total) {
      onProgress?.({ checked, total });
      await yieldToBrowser(); // allowed: no transaction is open yet
    }
  }
  onProgress?.({ checked: total, total });

  const now = new Date().toISOString();
  const profileRow: KvRow | null = withProfileSettings && profile !== null ? { key: 'me', ...profile, updatedAt: now } : null;
  const settingsRow: KvRow | null = withProfileSettings ? { key: 'app', values: { ...defaultSettings(), ...settings } } : null;

  // ---- phase 2: one transaction ----
  let added: number;
  try {
    ({ added } = await (await backend()).importRows({ rows, favorites: new Set(favorites.filter((id) => ids.has(id))), profile: profileRow, settings: settingsRow }));
  } catch (e) {
    if (isCheckyError(e) && e.code === 'E-STO-QUOTA') throw e;
    throw corrupt(e); // exceptions 2.6: any other write failure — the transaction was aborted, nothing changed
  }
  // A-STO-LANG (D-P8): the profile's language is also the boot language; written only after the commit.
  if (profileRow !== null && profile !== null) lang.set(profile.lang);
  return {
    added,
    skippedDuplicate: total - added,
    profileApplied: profileRow !== null,
    settingsApplied: settingsRow !== null,
    skippedSettings: settingsRow !== null ? skippedSettings : 0,
  };
}
