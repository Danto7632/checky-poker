// hands store (A-STO-HANDS): rows {id, v, playedAt, mode, fav, summary, body}. The record is built by the engine from
// the views this device received (D12) — storage persists it as given and never adds data.
//
// put_rule: re-saving an id keeps the stored fav and coaching (same transaction). A record with playedAt '' is
// refused: session record-sink must stamp the device time first (S11-F09). So is, in every mode, a record the import
// would refuse (lead R3-L1, SEC-R3-02): a modified friend-room host can send views the protocol accepts but whose
// record does not replay, and before this check one such record made the guest's whole backup unimportable. The
// record is stored as given — the import cleans text itself. After the first successful write the origin asks once
// for persistent storage (navigator.storage.persist — main thread only, may be refused).
// hands.list maps rows to HandListItem exactly per api.storage.v1 hand_list_mapping (AF-11), newest first with the
// mode / favourite filters of story 4-1; setFavorite and attachCoaching change one stored row in one transaction.
import { base64urlDecode, base64urlEncode, utf8Decode, utf8Encode } from '@checky/engine/util';
import { summarizeRecord, upgradeRecord, type HandRecordV1 } from '@checky/engine/record';
import type { Backend, HandRow, ListCursor } from './db';
import { SchemaError, checkCoaching, importableRecord, isRecordMode } from './import-schema';
import type { HandListItem, HandStore } from './types';

const MAX_LIMIT = 50;

function toItem(row: HandRow): HandListItem {
  return {
    id: row.id,
    playedAt: row.playedAt,
    mode: row.mode,
    favorite: row.fav === 1,
    myPosition: row.summary.myPosition,
    myCards: row.summary.myCards,
    myNet: row.summary.myNet,
    bigBlind: row.body.table.bb, // from the record, not the summary: rows stored before 1.0.4-p10 have no such field
    botCount: row.summary.botCount,
  };
}

// The cursor is opaque to callers: base64url(JSON [playedAt, id]) of the last row of the page.
function encodeCursor(row: HandRow): string {
  return base64urlEncode(utf8Encode(JSON.stringify([row.playedAt, row.id])));
}

/** null for anything that is not a cursor this module made: the list then starts again at the first page. */
function decodeCursor(cursor: string): ListCursor | null {
  try {
    const v: unknown = JSON.parse(utf8Decode(base64urlDecode(cursor)));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string') return [v[0], v[1]];
  } catch {
    // not base64url / not UTF-8 / not JSON
  }
  return null;
}

export interface HandStoreHooks {
  /** Called once after the first successful write (persist request). */
  afterFirstWrite(): void;
}

export function createHandStore(backend: () => Promise<Backend>, hooks: HandStoreHooks): HandStore {
  let wrote = false;
  return {
    async put(rec: HandRecordV1) {
      if (typeof rec !== 'object' || rec === null || rec.v !== 1 || typeof rec.id !== 'string' || rec.id === '') {
        throw new TypeError('hands.put: not a HandRecordV1');
      }
      if (typeof rec.playedAt !== 'string' || rec.playedAt === '') throw new TypeError('hands.put: playedAt is empty');
      try {
        importableRecord(rec);
      } catch (e) {
        // About 0.1 ms per record (the replay check). The path names fields only, never a value.
        throw new TypeError(`hands.put: record refused at ${e instanceof SchemaError ? e.path : 'record'}`);
      }
      const row: HandRow = { id: rec.id, v: 1, playedAt: rec.playedAt, mode: rec.mode, fav: 0, summary: summarizeRecord(rec), body: rec };
      await (await backend()).putHand(row, (prev, next) =>
        prev === undefined ? next : { ...next, fav: prev.fav, body: { ...next.body, coaching: prev.body.coaching ?? next.body.coaching } },
      );
      if (!wrote) {
        wrote = true;
        hooks.afterFirstWrite();
      }
    },
    async get(id) {
      const row = await (await backend()).getHand(id);
      return row === undefined ? null : upgradeRecord(row.body);
    },
    async list(opts = {}) {
      const { mode, favorite, cursor } = opts;
      if (mode !== undefined && !isRecordMode(mode)) throw new TypeError('hands.list: unknown mode');
      if (favorite !== undefined && typeof favorite !== 'boolean') throw new TypeError('hands.list: favorite must be a boolean');
      const asked = opts.limit ?? MAX_LIMIT;
      if (!Number.isInteger(asked) || asked < 1) throw new RangeError('hands.list: limit must be a positive integer');
      const limit = Math.min(asked, MAX_LIMIT); // contract limit <= 50: a larger page request is cut, not refused
      const after = cursor === undefined ? null : decodeCursor(cursor);
      // Read one extra row to know whether another page exists.
      const rows = await (await backend()).listHands({ mode: mode ?? null, favorite: favorite === true, after, limit: limit + 1 });
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(toItem), next: rows.length > limit && last !== undefined ? encodeCursor(last) : null };
    },
    async setFavorite(id, on) {
      if (typeof id !== 'string') throw new TypeError('hands.setFavorite: id must be a string');
      if (typeof on !== 'boolean') throw new TypeError('hands.setFavorite: on must be a boolean');
      const fav = on ? 1 : 0;
      await (await backend()).updateHand(id, (row) => ({ ...row, fav }));
    },
    async attachCoaching(id, coaching) {
      if (typeof id !== 'string') throw new TypeError('hands.attachCoaching: id must be a string');
      try {
        checkCoaching(coaching);
      } catch (e) {
        // A programming error, not a user-facing code: exactly the HandCoaching keys, nothing else (no key, no chat).
        if (e instanceof SchemaError) throw new TypeError(`hands.attachCoaching: not a coaching block (${e.path})`);
        throw e;
      }
      // Only body.coaching changes: the summary has no coaching field, and fav stays as it is.
      const copy = structuredClone(coaching);
      await (await backend()).updateHand(id, (row) => ({ ...row, body: { ...row.body, coaching: copy } }));
    },
    async count() {
      return (await backend()).countHands();
    },
  };
}
