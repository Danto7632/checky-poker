// Lead R3-L2 (SEC-R3-06, review 4-1 o-3): imported text is cleaned, never refused. Seat names, bot labels and reveal
// names, thoughts, reveal and table bot chat, coaching text and the settings' bot labels lose every character of the
// engine's invisible-text rule (record/limits.ts); coaching text is then cut to RECORD_LIMITS.coachingText. A file this
// app made has no such character, so export -> import -> export gives the same bytes.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { RECORD_LIMITS, hasInvisibleText, type HandRecordV1 } from '@checky/engine/record';
import { normalizeNickname } from '@checky/engine/util';
import { defaults } from '@/config';
import { boundaryRecords, cloneRecord, regressionRecords } from '../../../packages/engine/test/helpers/regression';
import { createStorage } from './index';
import { MemoryWebStorage, asShared, coachingFor, fileOf, stamped } from './testing';
import type { AppSettings, HandCoaching, StorageApi } from './types';

const T0 = Date.parse('2026-12-19T09:00:00.000Z');
const fresh = (): StorageApi => createStorage({ indexedDB: new IDBFactory(), localStorage: new MemoryWebStorage(), sessionStorage: new MemoryWebStorage() });
const cps = (s: string): number => [...s].length;
const fileWith = (hands: unknown[], settings: Partial<AppSettings> = {}) => ({ format: 'checky-poker-export', formatVersion: 1, appVersion: 'dev', exportedAt: new Date(T0).toISOString(), profile: null, settings, hands, favorites: [] });

// A practice record with a bot that revealed, thought and chatted (so every text field is present).
const talky = stamped(
  regressionRecords('r3-l2').find((x) => x.rec.me.seat !== null && x.rec.botChat.length > 0 && x.rec.botReveals.some((b) => b.chat.length > 0 && b.decisions.some((d) => d.thought !== '')))!.rec,
  T0,
);

/** `text` with invisible characters of every class worked in (it reads the same on screen). */
const hide = (text: string): string => `‮${[...text].join('​')}⁦ㅤ\u{E0041}️\u0007`;

describe('R3-L2 imported text is cleaned, not refused', () => {
  it('every text field loses its invisible characters; the record is imported, not refused; everything else is unchanged', async () => {
    const dirty: HandRecordV1 = structuredClone(talky);
    for (const s of dirty.seats) {
      s.name = hide(s.name);
      if (s.bot !== null) s.bot.label = hide(s.bot.label);
    }
    for (const b of dirty.botReveals) {
      b.name = hide(b.name);
      for (const d of b.decisions) d.thought = hide(d.thought);
      for (const c of b.chat) c.text = hide(c.text);
    }
    for (const c of dirty.botChat) c.text = hide(c.text);
    const coaching: HandCoaching = { ...coachingFor(talky), items: coachingFor(talky).items.map((it) => ({ ...it, text: hide(it.text) })) };
    dirty.coaching = coaching;

    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith([dirty])))).toMatchObject({ added: 1 });
    const got = (await storage.hands.get(talky.id))!;
    expect(got).toEqual({ ...talky, coaching: coachingFor(talky) }); // exactly the clean texts back
    const texts = [
      ...got.seats.flatMap((s) => [s.name, s.bot?.label ?? '']),
      ...got.botReveals.flatMap((b) => [b.name, ...b.decisions.map((d) => d.thought), ...b.chat.map((c) => c.text)]),
      ...got.botChat.map((c) => c.text),
      ...got.coaching!.items.map((it) => it.text),
    ];
    expect(texts.some(hasInvisibleText)).toBe(false);
  });

  it('a name that fits its cap only once its invisible characters are gone is imported (cleaned before the length check)', async () => {
    const dirty: HandRecordV1 = structuredClone(talky);
    const bot = dirty.seats.find((s) => s.bot !== null)!;
    bot.name = `${'​'.repeat(30)}${'B'.repeat(RECORD_LIMITS.name)}`; // 54 code points, 24 visible
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith([dirty])))).toMatchObject({ added: 1 });
    expect((await storage.hands.get(talky.id))!.seats.find((s) => s.seat === bot.seat)!.name).toBe('B'.repeat(RECORD_LIMITS.name));
  });

  it('a 1,000,035-character coaching text is cut to 1,000 code points (never half an emoji), after its invisible characters go', async () => {
    const long = `${'​'.repeat(35)}${'🂡'.repeat(999)}xy${'z'.repeat(1_000_000 - 2 * 999 - 2)}`;
    expect(long.length).toBe(1_000_035);
    const dirty: HandRecordV1 = { ...structuredClone(talky), coaching: { ...coachingFor(talky), items: [{ actionIndex: 2, text: long, filtered: 0 }] } };
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith([dirty])))).toMatchObject({ added: 1 });
    const text = (await storage.hands.get(talky.id))!.coaching!.items[0]!.text;
    expect(cps(text)).toBe(RECORD_LIMITS.coachingText);
    expect(text).toBe(`${'🂡'.repeat(999)}x`);
  });

  it("the settings' bot labels are names and are cleaned too; the rest of the settings is not touched", async () => {
    const bots: NonNullable<AppSettings['lastPracticeBots']> = [{ engine: 'llm', style: 'tight', provider: 'openai', model: 'gpt-5-mini', label: hide('Gem') }];
    const storage = fresh();
    expect(await storage.importAll(fileOf(fileWith([], { lastPracticeBots: bots, providerModels: { openai: 'gpt-5-mini' } })))).toMatchObject({ settingsApplied: true });
    expect(await storage.settings.get()).toMatchObject({ lastPracticeBots: [{ ...bots[0], label: 'Gem' }], providerModels: { openai: 'gpt-5-mini' } });
  });

  // Known ceiling, raised to the lead (backend.md §24.6 이의 1): the one Nickname rule (trim + 1..16 code points) lets
  // invisible characters into a person's name, so a record this app made can hold one — here an emoji ZWJ sequence —
  // and the import, which cleans every seat name as R3-L2 decided, stores it without the joiner.
  it('ceiling: a person nickname the app accepts (a ZWJ emoji) loses its joiner on import, so that record is not byte-identical', async () => {
    const name = 'Kai\u{1F469}\u200D\u{1F4BB}';
    expect(normalizeNickname(name, defaults.DV16)).toBe(name); // valid at P-01 and at the host's G.HELLO
    const rec: HandRecordV1 = structuredClone(talky);
    rec.seats[0]!.name = name;
    const storage = fresh();
    await storage.hands.put(rec); // storable as it is
    const b = fresh();
    expect(await b.importAll(await storage.exportAll())).toMatchObject({ added: 1 });
    expect((await b.hands.get(rec.id))!.seats[0]!.name).toBe('Kai\u{1F469}\u{1F4BB}');
  });

  it('the profile nickname is the one Nickname rule (normalizeNickname), as profile.save: kept as it is', async () => {
    const storage = fresh();
    const file = { ...fileWith([]), profile: { nickname: 'Mi​na', avatarSeed: 7, lang: 'en' } };
    expect(await storage.importAll(fileOf(file))).toMatchObject({ profileApplied: true });
    expect((await storage.profile.get())!.nickname).toBe('Mi​na');
  });
});

describe('R3-L2 a file this app made round-trips byte for byte', () => {
  it('export -> import into a fresh browser -> export gives the same file (only exportedAt differs)', async () => {
    const recs = [
      ...regressionRecords('r3-l2-bytes').map((x, i) => (x.source === 'friend-guest' ? cloneRecord(x.rec, 3000 + i, T0 + i * 1_000) : stamped(x.rec, T0 + i * 1_000))),
      ...boundaryRecords('r3-l2-bytes').map((x, i) => cloneRecord(x.rec, 4000 + i, T0 + 500_000 + i * 1_000)),
    ];
    recs.push(asShared(stamped(recs[0]!, T0 + 900_000), 1));
    const a = fresh();
    for (const r of recs) await a.hands.put(r);
    for (const [i, r] of recs.entries()) if (i % 17 === 0) await a.hands.setFavorite(r.id, true);
    // Coaching as the coach stores it: sanitized text (emoji presentation selectors kept), Japanese, and at its cap.
    const items = (r: HandRecordV1, text: string) => r.actions.slice(2, 3).map((x) => ({ actionIndex: x.i, text, filtered: 1 }));
    await a.hands.attachCoaching(recs[3]!.id, { ...coachingFor(recs[3]!), items: items(recs[3]!, 'Good fold ❤️ — 2.5 : 1 was not enough.') });
    await a.hands.attachCoaching(recs[4]!.id, { ...coachingFor(recs[4]!, 'ja'), items: items(recs[4]!, 'ここはコールでよい。🂡'.repeat(10)) });
    await a.hands.attachCoaching(recs[5]!.id, { ...coachingFor(recs[5]!), items: items(recs[5]!, '🂡'.repeat(RECORD_LIMITS.coachingText)) });
    await a.profile.save({ nickname: 'ミナ 😀', avatarSeed: 11, lang: 'ja' });
    await a.settings.patch({ sound: true, llmCap: 300, providerModels: { anthropic: 'claude-haiku-5-5' }, lastPracticeBots: [{ engine: 'llm', style: 'balanced', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude ✨' }] });

    const first = await (await a.exportAll()).text();
    const b = fresh();
    expect(await b.importAll(fileOf(first))).toMatchObject({ added: recs.length, skippedSettings: 0 });
    const second = await (await b.exportAll()).text();
    const noTime = (t: string) => t.replace(/"exportedAt":"[^"]+"/, '"exportedAt":""');
    expect(noTime(second)).toBe(noTime(first));
    expect(first.length).toBeGreaterThan(100_000); // the comparison is over real data
  });
});
