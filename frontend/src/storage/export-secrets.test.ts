// Story 4-1 AC-3 (US35 AC2, SC12 storage part, D12; kickoff L6): with a fake API key in Web Storage, a device secret,
// an active room in cp.session.v1 and a rpk computed, the export file has none of them in any spelling, its settings
// have no key-like field (even when the stored row was written around settings.patch), and every exported record
// holds only cards its device saw (must_not_contain).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { HandRecordV1 } from '@checky/engine/record';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, openRaw } from './testing';

const FAKE_KEY = 'sk-TEST-0123456789abcdef';
const ROOM = 'K7M2Q9XRT4';
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const b64url = (b: Uint8Array) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('AC-3 nothing secret in exportAll (SC12, D12)', () => {
  it('no fake key, no device secret (bytes, hex, base64, base64url), no room code, no rpk; settings key-free; records self-view only', async () => {
    const indexedDB = new IDBFactory();
    const ls = new MemoryWebStorage();
    const ss = new MemoryWebStorage();
    ls.setItem('cp.byok.v1.openai', JSON.stringify({ key: FAKE_KEY }));
    ss.setItem('cp.byok.v1.anthropic', JSON.stringify({ key: FAKE_KEY }));
    ss.setItem('cp.session.v1', JSON.stringify({ role: 'guest', code: ROOM }));
    const storage = createStorage({ indexedDB, localStorage: ls, sessionStorage: ss });
    const secret = await storage.device.getSecret();
    const rpk = await storage.device.roomPlayerKey(ROOM);
    await storage.profile.save({ nickname: 'Mina', avatarSeed: 7, lang: 'en' });
    await storage.settings.patch({ sound: true, providerModels: { openai: 'gpt-5-mini' } });
    const all = regressionRecords('secrets');
    const seen = new Map<string, Set<string>>();
    let n = 0;
    for (const x of all) {
      const rec: HandRecordV1 = cloneRecord(x.rec, (n += 1), Date.parse('2026-12-05T00:00:00.000Z') + n * 1_000);
      seen.set(rec.id, x.seen);
      await storage.hands.put(rec);
    }

    const text = await (await storage.exportAll()).text();
    expect(text).not.toContain('sk-TEST-');
    expect(text).not.toContain('cp.');
    for (const spelling of [hex(secret), b64(secret), b64url(secret), b64url(secret).slice(0, 16), secret.join(',')]) expect(text).not.toContain(spelling);
    expect(text).not.toContain(ROOM);
    expect(text).not.toContain(rpk);
    const file = JSON.parse(text) as { settings: Record<string, unknown>; hands: HandRecordV1[]; profile: Record<string, unknown> };
    expect(Object.keys(file.profile).sort()).toEqual(['avatarSeed', 'lang', 'nickname']);
    const keysIn = (v: unknown): string[] => (typeof v === 'object' && v !== null ? Object.entries(v).flatMap(([k, x]) => [k, ...keysIn(x)]) : []);
    for (const k of ['apiKey', 'key', 'secret', 'token']) expect(keysIn(file.settings)).not.toContain(k);
    expect(file.hands).toHaveLength(all.length);
    for (const rec of file.hands) expect(collectCardLeaks(rec, seen.get(rec.id)!)).toEqual([]);
  });

  it('a settings row written around settings.patch (a nested token, an unknown key) is exported without them', async () => {
    const indexedDB = new IDBFactory();
    const storage = createStorage({ indexedDB, localStorage: undefined });
    await storage.settings.get(); // opens the database
    const db = await openRaw(indexedDB);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite');
      tx.objectStore('settings').put({
        key: 'app',
        values: { sound: true, apiKey: FAKE_KEY, providerModels: { openai: 'gpt', token: FAKE_KEY }, lastRoomSettings: { seatCount: 6, secret: FAKE_KEY } },
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    const text = await (await storage.exportAll()).text();
    expect(text).not.toContain(FAKE_KEY);
    const file = JSON.parse(text) as { settings: Record<string, unknown> };
    expect(file.settings).toEqual({ sound: true, musicVolume: 40, effectsVolume: 100, muted: false, chipUnit: 'chips', shortcutsOn: true, shortcutKeys: { fold: 'f', call: 'c', raise: 'r', unit: 'u', pause: 'p', mute: 'm', thoughts: 't' }, thoughtsOpen: true, liveEquityPractice: true, lastRoomSettings: null, lastPracticeBots: null, providerModels: {}, llmCap: 300 });
    // and settings.get() reads the same normalised value
    expect(await storage.settings.get()).toEqual(file.settings);
  });
});
