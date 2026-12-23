// Story 4-1 AC-2 (MS-R3-4 / SS24-AC2, US36 AC3) and kickoff L6 (import files are untrusted input): every bad file is
// refused with its code and the database — every store, byte for byte — is exactly what it was. Failures found while
// checking never open a write (0 put calls); a failure in the middle of the 10,000-record write transaction aborts it.
// Review fixes: deep nesting is CORRUPT wherever it sits (m-1), the seat-kind and shared-id rules each refuse on their
// own (m-3 T6, T8), and every text one code point past its RECORD_LIMITS cap is refused (M-1, the other side).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { CheckyError, normalizeNickname } from '@checky/engine/util';
import { defaults } from '@/config';
import { boundaryRecords, cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { SchemaError, checkCoaching, checkProfile } from './import-schema';
import { IMPORT_MAX_BYTES, exportAll } from './porter';
import type { Backend } from './db';
import { MemoryWebStorage, dumpDb, fileOf, stamped } from './testing';
import type { StorageApi } from './types';

const T0 = Date.parse('2026-12-04T00:00:00.000Z');
const base = regressionRecords('atomic');
const good = base.filter((x) => x.source !== 'friend-guest').map((x, i) => stamped(x.rec, T0 + i * 1_000));
const withMetrics = good.find((r) => r.botReveals.some((b) => b.decisions.some((d) => d.metrics !== null)))!;
const shortBoard = good.find((r) => r.board.length < 5)!; // ended before the river: more board would be future cards
const humanSeatRec = good.find((r) => r.mode === 'friend' && r.seats.some((s) => s.kind === 'human') && r.botReveals.length > 0)!;
/** A friend record with a person (not me) who never showed: their cards appear nowhere and decide nothing. */
const humanFolder = good.find((r) => r.mode === 'friend' && r.seats.some((s) => s.kind === 'human' && !r.showdown.some((x) => x.seat === s.seat)))!;
/** An engine-made record with every text at its cap (100-character model, 24, 200, 120 code points). */
const atCap = stamped(boundaryRecords('atomic-boundary').find((x) => x.source === 'friend-host' && x.rec.botChat.length > 0 && x.rec.botReveals.some((b) => b.chat.length > 0))!.rec, T0);
const botSeatOf = (r: HandRecordV1) => r.seats.find((s) => s.kind === 'bot')!;
const decisionOf = (r: HandRecordV1) => r.botReveals.find((b) => b.decisions.length > 0)!.decisions[0]!;
/** Valid JSON nested `n` objects deep — built as text: JSON.stringify itself recurses. */
const nested = (n: number): string => `${'{"x":'.repeat(n)}1${'}'.repeat(n)}`;
const headWith = (rest: string): string =>
  `{"format":"checky-poker-export","formatVersion":1,"appVersion":"a","exportedAt":"2026-12-18T00:00:00.000Z",${rest}}`;

const fileWith = (hands: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
  format: 'checky-poker-export',
  formatVersion: 1,
  appVersion: 'abc1234',
  exportedAt: '2026-12-18T00:00:00.000Z',
  profile: { nickname: 'Imp', avatarSeed: 9, lang: 'en' },
  settings: { sound: true },
  hands,
  favorites: [],
  ...over,
});

/** A storage with 50 records, a profile, settings and a device secret; plus its whole-database dump. */
async function fifty(): Promise<{ storage: StorageApi; indexedDB: IDBFactory; before: string }> {
  const indexedDB = new IDBFactory();
  const storage = createStorage({ indexedDB, localStorage: new MemoryWebStorage() });
  for (const r of good.slice(0, 50)) await storage.hands.put(r);
  await storage.hands.setFavorite(good[3]!.id, true);
  await storage.profile.save({ nickname: 'Mina', avatarSeed: 7, lang: 'en' });
  await storage.settings.patch({ sound: false, llmCap: 77 });
  await storage.device.getSecret();
  return { storage, indexedDB, before: await dumpDb(indexedDB) };
}

/** `mutate` applied to a deep copy of a record that otherwise passes. */
const broken = (rec: HandRecordV1, mutate: (r: Record<string, unknown> & HandRecordV1) => void): unknown => {
  const r = JSON.parse(JSON.stringify(rec)) as Record<string, unknown> & HandRecordV1;
  mutate(r);
  return r;
};
const firstMetrics = (r: HandRecordV1) => r.botReveals.find((b) => b.decisions.some((d) => d.metrics !== null))!.decisions.find((d) => d.metrics !== null)!.metrics!;

afterEach(() => vi.restoreAllMocks());

type Case = [name: string, file: () => File | Blob, code: string];

const CASES: Case[] = [
  // ① .. ⑦ of AC-2
  ['① broken JSON', () => fileOf('{"format":"checky-poker-export",'), 'E-STO-IMPORT-CORRUPT'],
  ['② another format', () => fileOf({ ...fileWith([]), format: 'something-else' }), 'E-STO-IMPORT-FORMAT'],
  ['③ formatVersion 2', () => fileOf(fileWith([good[60]], { formatVersion: 2 })), 'E-STO-IMPORT-NEWER'],
  ['④ a record without actions', () => fileOf(fileWith([good[60], broken(good[61]!, (r) => delete (r as Partial<HandRecordV1>).actions)])), 'E-STO-IMPORT-CORRUPT'],
  ['④ a record with an unknown field', () => fileOf(fileWith([broken(good[60]!, (r) => (r.extra = 1))])), 'E-STO-IMPORT-CORRUPT'],
  ['④ seats[].kind outside me|human|bot', () => fileOf(fileWith([broken(good[60]!, (r) => ((r.seats[0] as { kind: string }).kind = 'robot'))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑥ settings.apiKey', () => fileOf(fileWith([], { settings: { sound: true, apiKey: 'sk-TEST-0123456789abcdef' } })), 'E-STO-IMPORT-CORRUPT'],
  ['⑥ a key nested in settings', () => fileOf(fileWith([], { settings: { providerModels: { openai: 'gpt', extra: { token: 'x' } } } })), 'E-STO-IMPORT-CORRUPT'],
  ['⑥ a key nested in an array in settings', () => fileOf(fileWith([], { settings: { lastPracticeBots: [{ engine: 'llm', style: 'tight', provider: 'openai', model: 'm', label: 'B', secret: 's' }] } })), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ "no" as a string', () => fileOf(fileWith([broken(good[60]!, (r) => ((r as { no: unknown }).no = '7'))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ showdown rank outside RankCode', () => fileOf(fileWith([broken(good.find((x) => x.showdown.length > 0)!, (r) => ((r.showdown[0] as { rank: string }).rank = 'royal_flush'))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ metrics.method outside exact|mc', () => fileOf(fileWith([broken(withMetrics, (r) => ((firstMetrics(r) as { method: string }).method = 'approx'))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ exact !== (method === exact)', () => fileOf(fileWith([broken(withMetrics, (r) => (firstMetrics(r).exact = !firstMetrics(r).exact))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ metrics.opponents 0', () => fileOf(fileWith([broken(withMetrics, (r) => (firstMetrics(r).opponents = 0))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ metrics.opponents 6', () => fileOf(fileWith([broken(withMetrics, (r) => (firstMetrics(r).opponents = 6))])), 'E-STO-IMPORT-CORRUPT'],
  ['⑦ metrics.opponents 2.5', () => fileOf(fileWith([broken(withMetrics, (r) => (firstMetrics(r).opponents = 2.5))])), 'E-STO-IMPORT-CORRUPT'],
  // L6: untrusted input beyond the seven
  // Replay-consistent on purpose (a folded person's cards decide nothing), so only the seat-kind rule can refuse it.
  ['D12: a folded person\'s unshown cards smuggled in as a "bot reveal"', () => fileOf(fileWith([broken(humanFolder, (r) => {
    const human = r.seats.find((s) => s.kind === 'human' && !r.showdown.some((x) => x.seat === s.seat))!;
    const used = new Set<string>([...r.board, ...(r.me.holeCards ?? []), ...r.botReveals.flatMap((b) => b.holeCards), ...r.showdown.flatMap((x) => x.cards)]);
    const [a, b] = (['2c', '7d', '9h', 'Js', 'Kc', '3s', '4h', '8d'] as const).filter((c) => !used.has(c));
    r.botReveals.push({ seat: human.seat, name: 'Guest', engine: 'rule', provider: null, model: null, style: 'balanced', holeCards: [a!, b!], decisions: [], chat: [] });
  })])), 'E-STO-IMPORT-CORRUPT'],
  ['D12: hole cards with me.seat null', () => fileOf(fileWith([broken(good.find((x) => x.mode === 'arena')!, (r) => (r.me = { seat: null, holeCards: ['2c', '3d'] }))])), 'E-STO-IMPORT-CORRUPT'],
  ['D12: a chat line on a human seat', () => fileOf(fileWith([broken(humanSeatRec, (r) => r.botChat.push({ seat: r.seats.find((s) => s.kind === 'human')!.seat, actionIndex: null, text: 'hi' }))])), 'E-STO-IMPORT-CORRUPT'],
  ['D12: future board cards (the board filled to 5 on a hand that ended before the river)', () => fileOf(fileWith([broken(shortBoard, (r) => {
    const used = new Set<string>([...r.board, ...(r.me.holeCards ?? []), ...r.botReveals.flatMap((b) => b.holeCards), ...r.showdown.flatMap((s) => s.cards)]);
    const spare = (['2c', '7d', '9h', 'Js', 'Kc', '3s', '4h', '8d', 'Td', 'Qh', '5c', '6s'] as const).filter((c) => !used.has(c));
    r.board = [...r.board, ...spare].slice(0, 5);
  })])), 'E-STO-IMPORT-CORRUPT'],
  ['an rpk-like field on a seat', () => fileOf(fileWith([broken(good[60]!, (r) => ((r.seats[0] as Record<string, unknown>).rpk = 'abc'))])), 'E-STO-IMPORT-CORRUPT'],
  ['a rankDetail result stored on showdown', () => fileOf(fileWith([broken(good.find((x) => x.showdown.length > 0)!, (r) => ((r.showdown[0] as Record<string, unknown>).ranks = ['A']))])), 'E-STO-IMPORT-CORRUPT'],
  ['a __proto__ key', () => fileOf(`{"format":"checky-poker-export","formatVersion":1,"appVersion":"a","exportedAt":"2026-12-18T00:00:00.000Z","profile":null,"settings":{},"hands":[{"__proto__":{"v":1}}]}`), 'E-STO-IMPORT-CORRUPT'],
  ['pots that the actions do not produce', () => fileOf(fileWith([broken(good[60]!, (r) => (r.pots[0]!.amount += 100))])), 'E-STO-IMPORT-CORRUPT'],
  ['a record of version 2', () => fileOf(fileWith([good[60], { ...good[61], v: 2 }])), 'E-STO-IMPORT-NEWER'],
  ['a device secret in the profile', () => fileOf(fileWith([], { profile: { nickname: 'Imp', avatarSeed: 9, lang: 'en', secret: 'AAAA' } })), 'E-STO-IMPORT-CORRUPT'],
  ['a 17-code-point nickname', () => fileOf(fileWith([], { profile: { nickname: 'x'.repeat(17), avatarSeed: 9, lang: 'en' } })), 'E-STO-IMPORT-CORRUPT'],
  ['an unknown top-level key', () => fileOf(fileWith([], { keys: {} })), 'E-STO-IMPORT-CORRUPT'],
  ['favorites not a string list', () => fileOf(fileWith([], { favorites: [1] })), 'E-STO-IMPORT-CORRUPT'],
  ['formatVersion "1" (a string)', () => fileOf(fileWith([], { formatVersion: '1' })), 'E-STO-IMPORT-CORRUPT'],
  ['formatVersion 0', () => fileOf(fileWith([], { formatVersion: 0 })), 'E-STO-IMPORT-CORRUPT'],
  ['a JSON array', () => fileOf('[]'), 'E-STO-IMPORT-FORMAT'],
  ['JSON null', () => fileOf('null'), 'E-STO-IMPORT-FORMAT'],
  ['an empty file', () => fileOf(''), 'E-STO-IMPORT-CORRUPT'],
  ['a JSON array nested 200,000 deep (not an export object)', () => fileOf(`${'['.repeat(200_000)}${']'.repeat(200_000)}`), 'E-STO-IMPORT-FORMAT'],
  // m-1: an object nested deep inside the file is CORRUPT wherever it sits — never a RangeError (settings used to be
  // walked recursively before its keys were checked).
  ['m-1 settings nested 10,000 deep', () => fileOf(headWith(`"profile":null,"settings":{"providerModels":${nested(10_000)}},"hands":[]`)), 'E-STO-IMPORT-CORRUPT'],
  ['m-1 settings nested 100,000 deep', () => fileOf(headWith(`"profile":null,"settings":{"lastPracticeBots":[${nested(100_000)}]},"hands":[]`)), 'E-STO-IMPORT-CORRUPT'],
  ['m-1 profile nested 10,000 deep', () => fileOf(headWith(`"profile":{"nickname":${nested(10_000)},"avatarSeed":1,"lang":"en"},"settings":{},"hands":[]`)), 'E-STO-IMPORT-CORRUPT'],
  ['m-1 favorites nested 10,000 deep', () => fileOf(headWith(`"profile":null,"settings":{},"hands":[],"favorites":[${nested(10_000)}]`)), 'E-STO-IMPORT-CORRUPT'],
  ['m-1 a record field nested 10,000 deep', () => fileOf(headWith(`"profile":null,"settings":{},"hands":[{"v":1,"seats":${nested(10_000)}}]`)), 'E-STO-IMPORT-CORRUPT'],
  // m-3 T6 / T8: replay-consistent on purpose, so only that one rule can refuse it.
  ["T6 a person's seat carrying bot info", () => fileOf(fileWith([broken(humanSeatRec, (r) => {
    r.seats.find((s) => s.kind === 'human')!.bot = { engine: 'rule', provider: null, model: null, label: 'Bot', style: 'balanced' };
  })])), 'E-STO-IMPORT-CORRUPT'],
  ['T6 a bot seat without its bot info', () => fileOf(fileWith([broken(humanSeatRec, (r) => (r.seats.find((s) => s.kind === 'bot')!.bot = null))])), 'E-STO-IMPORT-CORRUPT'],
  ["T8 a practice/friend record under a 'shared:' id", () => fileOf(fileWith([broken(good[60]!, (r) => {
    r.id = `shared:${r.id}`.slice(0, 64);
    r.handId = r.id;
  })])), 'E-STO-IMPORT-CORRUPT'],
  // M-1, the other side: one code point past each cap is still refused (the caps moved to RECORD_LIMITS, not away).
  ['M-1 a seat bot model of 101 code points', () => fileOf(fileWith([broken(atCap, (r) => (botSeatOf(r).bot!.model += 'x'))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a bot reveal model of 101 code points', () => fileOf(fileWith([broken(atCap, (r) => (r.botReveals[0]!.model += 'x'))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a seat name of 25 code points', () => fileOf(fileWith([broken(atCap, (r) => (botSeatOf(r).name += '🂡'))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a thought of 201 code points', () => fileOf(fileWith([broken(atCap, (r) => (decisionOf(r).thought = `${'🂡'.repeat(200)}x`))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a bot chat line of 121 code points', () => fileOf(fileWith([broken(atCap, (r) => (r.botChat[0]!.text = `${'🂡'.repeat(120)}x`))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a revealed chat line of 121 code points', () => fileOf(fileWith([broken(atCap, (r) => (r.botReveals.find((b) => b.chat.length > 0)!.chat[0]!.text = `${'🂡'.repeat(120)}x`))])), 'E-STO-IMPORT-CORRUPT'],
  ['M-1 a settings model id of 101 code points', () => fileOf(fileWith([], { settings: { providerModels: { openai: 'x'.repeat(101) } } })), 'E-STO-IMPORT-CORRUPT'],
  ['larger than the 128 MiB cap (never read)', () => {
    const f = fileOf(fileWith([]));
    Object.defineProperty(f, 'size', { value: IMPORT_MAX_BYTES + 1 });
    f.text = () => Promise.reject(new Error('must not be read'));
    return f;
  }, 'E-STO-IMPORT-FORMAT'],
];

describe('AC-2 a refused import changes nothing (SS24-AC2, kickoff L6)', () => {
  it.each(CASES)('%s -> %s, the database dump is unchanged and no write was attempted', async (_name, file, code) => {
    const { storage, indexedDB, before } = await fifty();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const progress: { checked: number; total: number }[] = [];
    await expect(storage.importAll(file(), { onProgress: (p) => progress.push(p) })).rejects.toMatchObject({ code });
    expect(put).not.toHaveBeenCalled();
    put.mockRestore();
    expect(await dumpDb(indexedDB)).toBe(before);
    expect(await storage.hands.count()).toBe(50);
    // Refused before checking starts (format, version, size): no progress at all; refused while checking: no end call.
    if (code === 'E-STO-IMPORT-FORMAT') expect(progress).toEqual([]);
    expect(progress.filter((p) => p.total > 0 && p.checked === p.total)).toEqual([]);
  });

  it('the good file used above imports (the cases fail for their own reason only)', async () => {
    const { storage } = await fifty();
    const report = await storage.importAll(fileOf(fileWith([good[60], good[61], withMetrics, shortBoard, humanSeatRec, humanFolder, atCap])));
    expect(report.added).toBeGreaterThanOrEqual(3);
    expect(await storage.hands.get(atCap.id)).toEqual(atCap); // the at-cap record itself imports
  });

  it('a non-Blob argument is a TypeError, nothing read', async () => {
    const { storage, indexedDB, before } = await fifty();
    await expect(storage.importAll('file.json' as never)).rejects.toBeInstanceOf(TypeError);
    expect(await dumpDb(indexedDB)).toBe(before);
  });
});

describe('AC-2 ⑤ a write failure in the middle of a 10,000-record import aborts the one transaction', () => {
  const tenThousand = (): File => {
    const recs = Array.from({ length: 10_000 }, (_, i) => cloneRecord(good[i % good.length]!, i, T0 + 10_000_000 + i * 1_000));
    return fileOf(fileWith(recs, { favorites: [recs[7]!.id] }));
  };
  const file = tenThousand();

  it.each([
    ['QuotaExceededError on put #5,000', (): never => {
      throw new DOMException('full', 'QuotaExceededError');
    }, 'E-STO-QUOTA'],
    ['another error on put #5,000', (): never => {
      throw new Error('disk on fire');
    }, 'E-STO-IMPORT-CORRUPT'],
    ['the transaction aborted from outside at put #5,000', 'abort' as const, 'E-STO-IMPORT-CORRUPT'],
  ] as const)('%s -> %s; every store byte-identical, then a clean retry imports all 10,000', async (_name, fail, code) => {
    const { storage, indexedDB, before } = await fifty();
    const realPut = IDBObjectStore.prototype.put;
    let handPuts = 0;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'hands' && ++handPuts === 5_000) {
        if (fail === 'abort') {
          const req = realPut.apply(this, args);
          this.transaction.abort();
          return req;
        }
        fail();
      }
      return realPut.apply(this, args);
    });
    await expect(storage.importAll(file)).rejects.toMatchObject({ code });
    expect(handPuts).toBeGreaterThanOrEqual(5_000);
    vi.restoreAllMocks();
    expect(await dumpDb(indexedDB)).toBe(before);
    expect(await storage.hands.count()).toBe(50);
    expect(await storage.importAll(file)).toMatchObject({ added: 10_000, skippedDuplicate: 0 });
    expect(await storage.hands.count()).toBe(10_050);
  }, 120_000);
});

// Re-review 4-1 r2 o-7: a length check spread the whole string into an array before comparing, so one huge field
// (60 million characters: 1.1 s and about 1 GB to refuse) cost far more than the answer needed. Both checks now
// compare the UTF-16 length first (code points >= UTF-16 length / 2, so the answer is the same). Spreading the
// 40-million-character string below takes about 0.7 s on the machine that set the budget.
describe('o-7 an over-long text field is refused without spreading it', () => {
  const huge = 'a'.repeat(40_000_000);
  const timed = (fn: () => void): number => {
    const t0 = performance.now();
    fn();
    return performance.now() - t0;
  };

  it('normalizeNickname (profile check) answers null at once', () => {
    let out: string | null = '';
    expect(timed(() => (out = normalizeNickname(huge, defaults.DV16)))).toBeLessThan(150);
    expect(out).toBeNull();
    expect(normalizeNickname('😀'.repeat(16), defaults.DV16)).toBe('😀'.repeat(16)); // 32 units, 16 code points: still valid
  });

  // The strip is one linear regex pass (about 35 ms for this string on its own), so this budget is wider than the
  // two above (review 4-1 r3 n-2: wall-clock limits must not flake under four parallel runs); spreading the string
  // into an array, the o-7 regression, takes about 700 ms and still fails it.
  it('checkProfile (R3-L19: the invisible-text rule runs first) still refuses a huge nickname without spreading it', () => {
    let path = '';
    expect(
      timed(() => {
        try {
          checkProfile({ nickname: huge, avatarSeed: 1, lang: 'en' });
        } catch (e) {
          path = (e as SchemaError).path;
        }
      }),
    ).toBeLessThan(400);
    expect(path).toBe('profile.nickname');
  });

  it('the import field check (here the coaching model) refuses at once with its path', () => {
    const coaching = { lang: 'en', provider: 'openai', model: huge, createdAt: '2026-12-19T00:00:00.000Z', items: [] };
    let path = '';
    expect(
      timed(() => {
        try {
          checkCoaching(coaching);
        } catch (e) {
          path = (e as SchemaError).path;
        }
      }),
    ).toBeLessThan(150);
    expect(path).toBe('coaching.model');
  });
});

// Lead R3-L21 (b), Andrew 4-3 frontend.md §28.3 ①: exportAll used to reject with whatever IndexedDB threw (a
// DOMException, no code), so S-02 / V-01 showed nothing. A failed read is now E-STO-BLOCKED — an existing code whose
// remedy ("close other tabs and reload") fits the two ways a read fails: this tab's connection closed by another tab's
// delete or upgrade, or the browser's storage failing. The cause is kept for diagnostics; no file is produced.
describe('R3-L21 an export whose read fails rejects with E-STO-BLOCKED', () => {
  const failing = (readAll: Backend['readAll']): (() => Promise<Backend>) => () => Promise.resolve({ readAll } as unknown as Backend);

  it.each([
    ['the connection is closing (another tab deletes the database)', new DOMException('The database connection is closing.', 'InvalidStateError')],
    ['the transaction was aborted', new DOMException('The transaction was aborted.', 'AbortError')],
    ['the browser storage failed', new DOMException('Internal error.', 'UnknownError')],
    ['a plain Error', new Error('x')],
  ])('%s', async (_name, cause) => {
    const err = await exportAll(failing(() => Promise.reject(cause))).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(CheckyError);
    expect(err).toMatchObject({ code: 'E-STO-BLOCKED', message: 'E-STO-BLOCKED' }); // the message is the code, never a value
    expect((err as CheckyError).cause).toBe(cause);
  });

  it('a read that throws synchronously is mapped too', async () => {
    const boom = new TypeError('sync');
    await expect(
      exportAll(
        failing(() => {
          throw boom;
        }),
      ),
    ).rejects.toMatchObject({ code: 'E-STO-BLOCKED', cause: boom });
  });

  it('a CheckyError from the backend keeps its own code', async () => {
    await expect(exportAll(failing(() => Promise.reject(new CheckyError('E-STO-QUOTA'))))).rejects.toMatchObject({ code: 'E-STO-QUOTA' });
  });

  it('through createStorage: a read refused as by a closing connection rejects E-STO-BLOCKED, and the next export works', async () => {
    // A factory whose opened database refuses one transaction the way a closing IDBDatabase does.
    const real = new IDBFactory();
    let refuseNext = false;
    const factory = new Proxy(real, {
      get(target, prop, receiver) {
        if (prop !== 'open') return Reflect.get(target, prop, receiver) as unknown;
        return (...args: Parameters<IDBFactory['open']>) => {
          const req = target.open(...args);
          req.addEventListener('success', () => {
            const db = req.result;
            const transaction = db.transaction.bind(db);
            db.transaction = ((...t: Parameters<IDBDatabase['transaction']>) => {
              if (refuseNext && t[1] === 'readonly') {
                refuseNext = false;
                throw new DOMException('The database connection is closing.', 'InvalidStateError');
              }
              return transaction(...t);
            }) as IDBDatabase['transaction'];
          });
          return req;
        };
      },
    });
    const storage = createStorage({ indexedDB: factory, localStorage: new MemoryWebStorage(), sessionStorage: new MemoryWebStorage() });
    await storage.profile.save({ nickname: 'Mina', avatarSeed: 7, lang: 'en' });
    refuseNext = true;
    await expect(storage.exportAll()).rejects.toMatchObject({ code: 'E-STO-BLOCKED' });
    expect(storage.issue()).toBeNull(); // an export failure never goes to the banner channel
    const file = JSON.parse(await (await storage.exportAll()).text()) as { profile: { nickname: string } };
    expect(file.profile.nickname).toBe('Mina');
  });
});
