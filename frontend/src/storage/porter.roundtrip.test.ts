// Story 4-1 AC-1 (MS-R3-4 / SS24-AC1, US36 AC1-AC2, US35 AC1): exportAll -> wipeAll -> importAll gives back every
// record deep-equal, the 7 favourites (file `favorites`, PH-16), the 3 coachings, profile and settings; importing the
// same file again adds nothing; favourites without/with unknown ids/for skipped records; onProgress order (PH-17).
// Review fix M-1 (Thomas R3): records the engine made with every text at its RECORD_LIMITS cap round-trip too.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { RECORD_LIMITS, type HandRecordV1 } from '@checky/engine/record';
import { BOUNDARY_TEXT, boundaryRecords, cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, asShared, coachingFor, fileOf, stamped } from './testing';
import type { AppSettings, StorageApi } from './types';

const T0 = Date.parse('2026-12-03T00:00:00.000Z');
const base = regressionRecords('roundtrip');

/**
 * 120 records: the 102 regression records (practice, friend x2 devices, arena, R2-N1), 13 clones and 5 shared. The
 * guest device's friend records carry the same hand ids as the host's (one hand, two devices), so they get new ids.
 */
function records120(): HandRecordV1[] {
  const out = base.map((x, i) => (x.source === 'friend-guest' ? cloneRecord(x.rec, 1000 + i, T0 + i * 1_000) : stamped(x.rec, T0 + i * 1_000)));
  const practice = base.filter((x) => x.source === 'practice');
  for (let i = 0; i < 13; i += 1) out.push(cloneRecord(practice[i]!.rec, i, T0 + 200_000 + i * 1_000));
  for (let i = 0; i < 5; i += 1) out.push(asShared(stamped(practice[20 + i]!.rec, T0 + 300_000 + i * 1_000), i));
  return out;
}

const SETTINGS: Partial<AppSettings> = {
  sound: true,
  musicVolume: 15,
  effectsVolume: 0,
  muted: true,
  chipUnit: 'bb',
  shortcutsOn: false,
  shortcutKeys: { fold: '1', call: '2', raise: '3', unit: 'u', pause: 'p', mute: 'm', thoughts: '/' },
  thoughtsOpen: false,
  liveEquityPractice: false,
  llmCap: 120,
  providerModels: { anthropic: 'claude-haiku-5-5', openai: 'gpt-5-mini' },
  lastRoomSettings: { seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: true, botChatter: false },
  lastPracticeBots: [{ engine: 'llm', style: 'tight', provider: 'gemini', model: 'gemini-3-flash', label: 'Gem' }],
};

async function seeded(): Promise<{ storage: StorageApi; recs: HandRecordV1[]; favs: string[]; coached: Map<string, HandRecordV1['coaching']>; ls: MemoryWebStorage }> {
  const ls = new MemoryWebStorage();
  const storage = createStorage({ indexedDB: new IDBFactory(), localStorage: ls, sessionStorage: new MemoryWebStorage() });
  const recs = records120();
  for (const r of recs) await storage.hands.put(r);
  const favs = [0, 17, 41, 66, 90, 101, 117].map((i) => recs[i]!.id);
  for (const id of favs) await storage.hands.setFavorite(id, true);
  const coached = new Map<string, HandRecordV1['coaching']>();
  for (const i of [3, 50, 110]) {
    const c = coachingFor(recs[i]!, i === 50 ? 'ja' : 'en');
    await storage.hands.attachCoaching(recs[i]!.id, c);
    coached.set(recs[i]!.id, c);
  }
  await storage.profile.save({ nickname: 'ミナ', avatarSeed: 42, lang: 'ja' });
  await storage.settings.patch(SETTINGS);
  return { storage, recs, favs, coached, ls };
}

describe('AC-1 export -> wipe -> import (SS24-AC1)', () => {
  it('120 records, 7 favourites, 3 coachings, profile and settings come back exactly; a second import adds 0', async () => {
    const { storage, recs, favs, coached, ls } = await seeded();
    const profileBefore = await storage.profile.get();
    const settingsBefore = await storage.settings.get();
    const blob = await storage.exportAll();
    expect(blob.type).toBe('application/json');
    expect(blob.skippedRecords).toBe(0); // R3-L1: every stored record is importable
    const file = JSON.parse(await blob.text()) as Record<string, unknown>;
    expect(file).toMatchObject({ format: 'checky-poker-export', formatVersion: 1, appVersion: expect.any(String) });
    expect(Number.isNaN(Date.parse(file.exportedAt as string))).toBe(false);
    expect(Object.keys(file).sort()).toEqual(['appVersion', 'exportedAt', 'favorites', 'format', 'formatVersion', 'hands', 'profile', 'settings']);
    expect(file.profile).toEqual({ nickname: 'ミナ', avatarSeed: 42, lang: 'ja' });
    expect((file.favorites as string[]).sort()).toEqual([...favs].sort());
    expect(file.hands).toHaveLength(120);

    await storage.wipeAll();
    expect(await storage.hands.count()).toBe(0);
    expect(await storage.profile.get()).toBeNull();
    ls.setItem('cp.lang.v1', 'en'); // the gate after a wipe would set it again; the import must replace it

    const report = await storage.importAll(new File([blob], 'checky-poker-export-20261218.json'), { withProfileSettings: true });
    expect(report).toEqual({ added: 120, skippedDuplicate: 0, profileApplied: true, settingsApplied: true, skippedSettings: 0 });
    expect(await storage.hands.count()).toBe(120);
    for (const r of recs) expect(await storage.hands.get(r.id)).toEqual({ ...r, coaching: coached.get(r.id) ?? null });
    const listedFavs = (await storage.hands.list({ favorite: true })).items.map((x) => x.id);
    expect(listedFavs.sort()).toEqual([...favs].sort());
    expect((await Promise.all(recs.map((r) => storage.hands.get(r.id)))).filter((r) => r!.coaching !== null)).toHaveLength(3);
    const profileAfter = await storage.profile.get();
    expect({ ...profileAfter, updatedAt: '' }).toEqual({ ...profileBefore, updatedAt: '' });
    expect(await storage.settings.get()).toEqual(settingsBefore);
    expect(ls.getItem('cp.lang.v1')).toBe('ja'); // A-STO-LANG: the imported profile's language is the boot language
    expect(storage.lang.get()).toBe('ja');

    // US36 AC2: the same file again
    expect(await storage.importAll(blob)).toEqual({ added: 0, skippedDuplicate: 120, profileApplied: true, settingsApplied: true, skippedSettings: 0 });
    expect(await storage.hands.count()).toBe(120);
  });

  it('withProfileSettings false: records only — profile and settings stay as they are', async () => {
    const { storage } = await seeded();
    const blob = await storage.exportAll();
    const target = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    await target.profile.save({ nickname: 'Other', avatarSeed: 1, lang: 'en' });
    const report = await target.importAll(blob, { withProfileSettings: false });
    expect(report).toEqual({ added: 120, skippedDuplicate: 0, profileApplied: false, settingsApplied: false, skippedSettings: 0 });
    expect((await target.profile.get())!.nickname).toBe('Other');
    expect((await target.settings.get()).sound).toBe(false);
    expect(target.lang.get()).toBe('en');
  });

  it('favorites: absent = none; an id outside the file is ignored; an id of a skipped (already stored) record sets its fav', async () => {
    const { storage, recs } = await seeded();
    const file = JSON.parse(await (await storage.exportAll()).text()) as { favorites?: string[]; hands: HandRecordV1[] };

    const noFavs = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    delete file.favorites;
    expect((await noFavs.importAll(fileOf(file))).added).toBe(120);
    expect((await noFavs.hands.list({ favorite: true })).items).toEqual([]);

    // Already has recs[1] and recs[2] (not favourites there); the file marks recs[1] and an id it does not carry.
    const target = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    await target.hands.put(recs[1]!);
    await target.hands.put(recs[2]!);
    const notInFile = 'zzzzzzzzzzzzzzzzzzzzzz';
    await target.hands.put({ ...recs[3]!, id: notInFile, handId: notInFile });
    const report = await target.importAll(fileOf({ ...file, favorites: [recs[1]!.id, notInFile, 'never-seen'] }));
    expect(report).toMatchObject({ added: 118, skippedDuplicate: 2 });
    expect((await target.hands.list({ favorite: true })).items.map((x) => x.id)).toEqual([recs[1]!.id]);
  });

  it('a record repeated inside the file is added once and counted as skipped', async () => {
    const { storage } = await seeded();
    const file = JSON.parse(await (await storage.exportAll()).text()) as { hands: HandRecordV1[] };
    file.hands.push(file.hands[5]!, file.hands[6]!);
    const target = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    expect(await target.importAll(fileOf(file))).toMatchObject({ added: 120, skippedDuplicate: 2 });
  });

  it('a browser with no profile exports profile null, and importing that file leaves the profile alone', async () => {
    const empty = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    const file = JSON.parse(await (await empty.exportAll()).text()) as Record<string, unknown>;
    expect(file).toMatchObject({ profile: null, hands: [], favorites: [] });
    const target = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    await target.profile.save({ nickname: 'Keep', avatarSeed: 3, lang: 'en' });
    expect(await target.importAll(fileOf(file))).toEqual({ added: 0, skippedDuplicate: 0, profileApplied: false, settingsApplied: true, skippedSettings: 0 });
    expect((await target.profile.get())!.nickname).toBe('Keep');
  });
});

describe('AC-1 onProgress (PH-17)', () => {
  const progressOf = async (n: number): Promise<{ checked: number; total: number }[]> => {
    const recs = Array.from({ length: n }, (_, i) => cloneRecord(base[i % base.length]!.rec, i, T0 + i));
    const calls: { checked: number; total: number }[] = [];
    const target = createStorage({ indexedDB: undefined, localStorage: undefined });
    const file = { format: 'checky-poker-export', formatVersion: 1, appVersion: 'dev', exportedAt: new Date(T0).toISOString(), profile: null, settings: {}, hands: recs, favorites: [] };
    await target.importAll(fileOf(file), { onProgress: (p) => calls.push(p) });
    return calls;
  };

  it('start {0, total} once, every 500, end once: 120 -> exactly 2 calls; 1,000 -> 0/500/1000; 1,001 -> 0/500/1000/1001; 0 -> start and end', async () => {
    expect(await progressOf(120)).toEqual([{ checked: 0, total: 120 }, { checked: 120, total: 120 }]);
    expect((await progressOf(1000)).map((p) => p.checked)).toEqual([0, 500, 1000]);
    expect((await progressOf(1001)).map((p) => p.checked)).toEqual([0, 500, 1000, 1001]);
    expect(await progressOf(0)).toEqual([{ checked: 0, total: 0 }, { checked: 0, total: 0 }]);
  });

  it('works without onProgress', async () => {
    const { storage } = await seeded();
    const target = createStorage({ indexedDB: new IDBFactory(), localStorage: undefined });
    await expect(target.importAll(await storage.exportAll())).resolves.toMatchObject({ added: 120 });
  });
});

// Thomas R3 M-1 (P4): a friend-room AI bot added through "Other model…" with a 65..100-character id is seated, shown
// to everyone and recorded on every device — and the 64-code-point import cap then refused the user's whole export
// (all or nothing, 0 restored; silent and irreversible after export -> delete all -> import). The records here are made
// by the engine with each text exactly at its cap and checked by the protocol validator on the way (boundaryRecords).
describe('M-1 an export of what the app recorded always imports (boundary lengths, engine-made)', () => {
  const T1 = Date.parse('2026-12-18T10:00:00.000Z');
  const made = boundaryRecords('roundtrip-boundary');
  // One hand seen by two devices: the guest's copies get their own ids in this single test database.
  const recs = made.map((x, i) => (x.source === 'friend-guest' ? cloneRecord(x.rec, i, T1 + i * 1_000) : stamped(x.rec, T1 + i * 1_000)));
  const cps = (s: string): number => [...s].length;
  const AI_BOT = { engine: 'llm', style: 'tight', provider: 'openai', model: BOUNDARY_TEXT.model, label: BOUNDARY_TEXT.label } as const;

  it('host and guest records with a 100-character model id, a 24-code-point label, 200/120-code-point thought and chat come back deep-equal', async () => {
    expect(cps(BOUNDARY_TEXT.model)).toBe(100); // the old import cap was 64
    expect(recs.some((r) => r.seats.some((s) => s.bot?.model === BOUNDARY_TEXT.model))).toBe(true);
    const a = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    for (const r of recs) await a.hands.put(r);
    const b = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() }); // a fresh browser
    expect(await b.importAll(await a.exportAll())).toEqual({ added: recs.length, skippedDuplicate: 0, profileApplied: false, settingsApplied: true, skippedSettings: 0 });
    for (const r of recs) expect(await b.hands.get(r.id)).toEqual(r);
  });

  it('a coaching whose model id is 100 characters attaches and round-trips', async () => {
    const a = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    await a.hands.put(recs[0]!);
    const coached = { ...coachingFor(recs[0]!), provider: 'openai' as const, model: BOUNDARY_TEXT.model };
    await a.hands.attachCoaching(recs[0]!.id, coached);
    const b = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    expect(await b.importAll(await a.exportAll())).toMatchObject({ added: 1 });
    expect((await b.hands.get(recs[0]!.id))!.coaching).toEqual(coached);
  });

  // The protocol validator and the reducer read RECORD_LIMITS; import-schema.ts restates the numbers as plain text
  // (the share decoder's own drift guard reads that file as text). One side moving alone fails here.
  it('drift guard: every record limit in import-schema.ts is the engine RECORD_LIMITS value', () => {
    const src = Object.values(import.meta.glob<string>('./import-schema.ts', { query: '?raw', import: 'default', eager: true }))[0]!;
    const limit = (name: string): number => Number(new RegExp(String.raw`const ${name} = (\d+);`).exec(src)?.[1]);
    const restated = {
      name: limit('NAME_MAX'),
      model: limit('MODEL_MAX'),
      thought: limit('THOUGHT_MAX'),
      botChat: limit('BOT_CHAT_MAX'),
      handId: limit('ID_MAX'),
      actions: limit('ACTIONS_MAX'),
      coachingText: limit('COACHING_TEXT_MAX'),
    };
    expect(restated).toEqual({ ...RECORD_LIMITS });
  });

  it('settings holding a 100-character model id: settings.get() keeps it (it used to read back as the default) and it round-trips', async () => {
    const a = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    await a.settings.patch({ providerModels: { openai: BOUNDARY_TEXT.model }, lastPracticeBots: [AI_BOT] });
    const stored = await a.settings.get();
    expect(stored).toMatchObject({ providerModels: { openai: BOUNDARY_TEXT.model }, lastPracticeBots: [AI_BOT] });
    const b = createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage() });
    await b.importAll(await a.exportAll());
    expect(await b.settings.get()).toEqual(stored);
  });
});
