// Lead R3-L3 (review 4-1 o-1 · o-4 · SEC-R3-I1): the import reads settings leniently and times strictly.
//   - a settings key this build does not know is left out unread and counted (ImportReport.skippedSettings); the
//     import goes on and formatVersion stays 1 — a newer build may add a key without making older builds refuse;
//   - an llmCap outside 1..DV10 is left out (the default stays) and counted;
//   - a key-like name (apiKey, key, secret, token) still refuses the whole file (AC-2 ⑥);
//   - every ISO time (playedAt, createdAt, importedAt, exportedAt) must be exactly what Date#toISOString() prints.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { defaults } from '@/config';
import type { HandRecordV1 } from '@checky/engine/record';
import { regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, asShared, coachingFor, dumpDb, fileOf, openRaw, stamped } from './testing';

const T0 = Date.parse('2026-12-19T10:00:00.000Z');
const rec = stamped(regressionRecords('r3-l3').find((x) => x.rec.me.seat !== null)!.rec, T0);
const fresh = (indexedDB = new IDBFactory()) => createStorage({ indexedDB, localStorage: new MemoryWebStorage() });
const fileWith = (over: Record<string, unknown> = {}) => ({ format: 'checky-poker-export', formatVersion: 1, appVersion: 'dev', exportedAt: new Date(T0).toISOString(), profile: null, settings: {}, hands: [], favorites: [], ...over });

/** The stored settings row as it is on disk (to see that a dropped key never reached it). */
async function rawSettings(indexedDB: IDBFactory): Promise<Record<string, unknown>> {
  const db = await openRaw(indexedDB);
  try {
    return await new Promise((resolve) => {
      const r = db.transaction('settings').objectStore('settings').get('app');
      r.onsuccess = () => resolve((r.result as { values: Record<string, unknown> }).values);
    });
  } finally {
    db.close();
  }
}

const nested = (depth: number): string => `${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}`;

describe('R3-L3 settings: unknown keys and an out-of-range llmCap are left out and counted', () => {
  it('unknown keys (a value, an object, one nested 100,000 deep, an own __proto__) are dropped unread; the rest applies', async () => {
    const indexedDB = new IDBFactory();
    const storage = fresh(indexedDB);
    const text = JSON.stringify(fileWith({ hands: [rec] })).replace(
      '"settings":{}',
      `"settings":{"sound":true,"themeV2":"dark","layout":{"compact":true},"deep":${nested(100_000)},"__proto__":{"polluted":true}}`,
    );
    const report = await storage.importAll(fileOf(text));
    expect(report).toEqual({ added: 1, skippedDuplicate: 0, profileApplied: false, settingsApplied: true, skippedSettings: 4 });
    expect((await storage.settings.get()).sound).toBe(true);
    expect(Object.keys(await rawSettings(indexedDB)).sort()).toEqual(
      ['chipUnit', 'effectsVolume', 'lastPracticeBots', 'lastRoomSettings', 'liveEquityPractice', 'llmCap', 'musicVolume', 'muted', 'providerModels', 'shortcutKeys', 'shortcutsOn', 'sound', 'thoughtsOpen'],
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([0, -1, defaults.DV10 + 1, 1.5, '300', null, 1e300])('llmCap %s is out of range: left out, the default stays, counted', async (cap) => {
    const storage = fresh();
    await storage.settings.patch({ sound: true });
    expect(await storage.importAll(fileOf(fileWith({ settings: { llmCap: cap, sound: false } })))).toMatchObject({ settingsApplied: true, skippedSettings: 1 });
    expect(await storage.settings.get()).toMatchObject({ llmCap: defaults.DV10, sound: false });
  });

  it.each([1, 120, defaults.DV10])('llmCap %s is in range and applies', async (cap) => {
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith({ settings: { llmCap: cap } })))).toMatchObject({ skippedSettings: 0 });
    expect((await storage.settings.get()).llmCap).toBe(cap);
  });

  it('settings.get() reads a stored out-of-range llmCap as the default, the same rule', async () => {
    const storage = fresh();
    await storage.settings.patch({ llmCap: 5000 });
    expect((await storage.settings.get()).llmCap).toBe(defaults.DV10);
  });

  it('withProfileSettings false: settings are not applied, so nothing is counted as skipped', async () => {
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith({ settings: { themeV2: 'dark' } })), { withProfileSettings: false })).toMatchObject({ settingsApplied: false, skippedSettings: 0 });
  });

  it.each(['apiKey', 'key', 'secret', 'token'])('a top-level settings key named %s still refuses the whole file (AC-2 ⑥), changing nothing', async (name) => {
    const indexedDB = new IDBFactory();
    const storage = fresh(indexedDB);
    await storage.hands.put(rec);
    const before = await dumpDb(indexedDB);
    await expect(storage.importAll(fileOf(fileWith({ settings: { sound: true, [name]: 'sk-TEST-0123456789abcdef' } })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT' });
    expect(await dumpDb(indexedDB)).toBe(before);
  });

  it('a known key with a wrong value still refuses the file (only unknown keys and llmCap are lenient)', async () => {
    await expect(fresh().importAll(fileOf(fileWith({ settings: { sound: 'yes' } })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT', cause: { path: 'settings.sound' } });
  });
});

const KEYS = { fold: 'f', call: 'c', raise: 'r', unit: 'u', pause: 'p', mute: 'm', thoughts: 't' };

describe('sound, chip unit (1.0.4-p10), shortcuts and the thoughts panel (1.0.4-p12)', () => {
  // What every build before p10 exported: `sound: false` was written without the player ever seeing a switch.
  const OLD = { sound: false, liveEquityPractice: false, lastRoomSettings: null, lastPracticeBots: null, providerModels: {}, llmCap: 300 };
  const DEFAULTS = { musicVolume: 40, effectsVolume: 100, muted: false, chipUnit: 'chips', shortcutsOn: true, shortcutKeys: KEYS, thoughtsOpen: true };

  it('a file from before them imports; the new keys get their defaults and the old `sound: false` does not mute', async () => {
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith({ settings: OLD })))).toMatchObject({ settingsApplied: true, skippedSettings: 0 });
    expect(await storage.settings.get()).toEqual({ ...OLD, ...DEFAULTS });
  });

  it.each([
    ['musicVolume', 101],
    ['musicVolume', 12.5],
    ['effectsVolume', -1],
    ['effectsVolume', '100'],
    ['muted', 1],
    ['chipUnit', 'BB'],
    ['shortcutsOn', 'yes'],
    ['thoughtsOpen', null],
  ])('%s: %j refuses the file, and a stored one reads as the default', async (key, value) => {
    const storage = fresh();
    await expect(storage.importAll(fileOf(fileWith({ settings: { [key]: value } })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT', cause: { path: `settings.${key}` } });
    await storage.settings.patch({ [key]: value } as never);
    expect(await storage.settings.get()).toMatchObject(DEFAULTS);
  });

  it.each([
    ['two actions on one key', { ...KEYS, fold: 'c' }, ''],
    ['an action missing', { fold: 'f', call: 'c' }, ''],
    ['an unknown action', { ...KEYS, thoughts: undefined, dance: 't' }, ''],
    ['an inherited name as an action', { ...KEYS, toString: 'x' }, ''],
    ['an upper-case letter', { ...KEYS, fold: 'F' }, '.fold'],
    ['a key with a name', { ...KEYS, fold: 'Enter' }, '.fold'],
    ['the space bar', { ...KEYS, fold: ' ' }, '.fold'],
    ['a Korean letter', { ...KEYS, fold: '\u3139' }, '.fold'],
    ['not an object', ['f'], ''],
  ])('shortcutKeys with %s refuses the file, and a stored one reads as the default', async (_, value, at) => {
    const storage = fresh();
    await expect(storage.importAll(fileOf(fileWith({ settings: { shortcutKeys: value } })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT', cause: { path: `settings.shortcutKeys${at}` } });
    await storage.settings.patch({ shortcutKeys: value } as never);
    expect((await storage.settings.get()).shortcutKeys).toEqual(KEYS);
  });

  it.each([
    { musicVolume: 0, effectsVolume: 100, muted: true, chipUnit: 'bb' },
    { shortcutsOn: false, thoughtsOpen: false, shortcutKeys: { ...KEYS, fold: 'c', call: 'f', raise: '1', unit: '/' } },
  ])('valid values apply: %o', async (settings) => {
    const storage = fresh();
    await storage.importAll(fileOf(fileWith({ settings })));
    expect(await storage.settings.get()).toMatchObject(settings);
  });
});

describe('R3-L3 ISO times are exactly toISOString() output', () => {
  const BAD = ['1', 'December 17, 2026', '2026-12-19', '2026-12-19T10:00:00Z', '2026-12-19T19:00:00.000+09:00', '2026-02-30T00:00:00.000Z', '2026-12-19T24:00:00.000Z', ' 2026-12-19T10:00:00.000Z', ''];

  it.each(BAD)('playedAt %j refuses the import file', async (t) => {
    await expect(fresh().importAll(fileOf(fileWith({ hands: [{ ...rec, playedAt: t }] })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT' });
  });

  it.each(BAD.filter((t) => t !== ''))('playedAt %j is refused by hands.put too (stored ⊆ importable)', async (t) => {
    await expect(fresh().hands.put({ ...rec, playedAt: t })).rejects.toThrow(/record refused at record\.playedAt/);
  });

  it.each(BAD)('exportedAt, coaching createdAt and shared.importedAt %j are refused as well', async (t) => {
    await expect(fresh().importAll(fileOf(fileWith({ exportedAt: t })))).rejects.toMatchObject({ code: 'E-STO-IMPORT-CORRUPT', cause: { path: 'file.exportedAt' } });
    const storage = fresh();
    await storage.hands.put(rec);
    await expect(storage.hands.attachCoaching(rec.id, { ...coachingFor(rec), createdAt: t })).rejects.toBeInstanceOf(TypeError);
    const shared: HandRecordV1 = asShared(rec, 1);
    await expect(fresh().hands.put({ ...shared, shared: { importedAt: t, anonymized: true } })).rejects.toThrow(/record refused at record\.shared/);
  });

  it('what toISOString prints is accepted, a far-future six-digit year included', async () => {
    const far = new Date(Date.UTC(12345, 0, 1)).toISOString();
    expect(far).toBe('+012345-01-01T00:00:00.000Z');
    const storage = fresh();
    await storage.hands.put({ ...rec, playedAt: far });
    expect(await fresh().importAll(fileOf(fileWith({ exportedAt: far, hands: [{ ...rec, playedAt: far }] })))).toMatchObject({ added: 1 });
  });
});
