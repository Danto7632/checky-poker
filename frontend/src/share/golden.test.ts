// Story 4-2 AC-10 (SS26-AC1, SS31 rule 3, AF-28): every link in __golden__/v1 decodes, today and in every later
// build, to the record written next to it. The goldens are append-only: a new link format gets __golden__/v2 and
// decodeV2, and these files are never edited or regenerated (SS26 rule 2). Each NN-*.expected.json is the decoder
// output at creation, checked by hand against the payload table (ml.md R3), without the fields that depend on the
// moment or the build: playedAt, shared.importedAt and appVersion.
//
// The landing demo files (frontend/public/demo/{en,ja}.txt, Andrew 5-3) are read in place, never copied (AF-28):
// both must be there and decode like any link, with every record field filled, no person's name and no unshown card
// (SS31-AC2), and loadDemo('ja') must read the ja file (en when ja is missing). Story 5-2 AC-5 closed the "pending"
// branch the R3 version had (D-S20); where the hand comes from is demo-hand.test.ts (lead L10).
import type { HandRecordV1 } from '@checky/engine/record';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeShare } from './decode';
import { loadDemo } from './demo';

const links = import.meta.glob('./__golden__/v1/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const expected = import.meta.glob('./__golden__/v1/*.expected.json', { import: 'default', eager: true }) as Record<string, unknown>;
const demos = import.meta.glob('../../public/demo/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const GOLDENS = Object.keys(links)
  .sort()
  .map((file) => ({ name: file.replace(/^.*\//, '').replace(/\.txt$/, ''), link: links[file]!.trim(), expected: expected[file.replace(/\.txt$/, '.expected.json')] }));

/** The decoded record without the fields that change with the moment of decoding and the build. */
function stable(record: HandRecordV1): unknown {
  const { playedAt: _playedAt, appVersion: _appVersion, shared, ...rest } = record;
  return { ...rest, shared: shared === null ? null : { anonymized: shared.anonymized } };
}

describe('share goldens v1 (decoder regression, kept forever)', () => {
  it('has the 8 required kinds and every link has its expected record', () => {
    expect(GOLDENS.map((g) => g.name)).toEqual(
      expect.arrayContaining(['01-example', '02-six-river', '03-arena', '04-trimmed-thoughts', '05-chat-dropped', '06-over-limit', '07-heads-up', '08-side-pots']),
    );
    for (const g of GOLDENS) expect(g.expected, g.name).toBeDefined();
  });

  it.each(GOLDENS)('$name decodes to its expected record', async ({ link, expected: want }) => {
    expect(link).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    const r = await decodeShare(link);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(stable(r.record)).toEqual(want);
    expect(r.record.playedAt).toBe(r.record.shared?.importedAt);
  });

  it('covers what each golden is there for', async () => {
    const get = async (name: string): Promise<HandRecordV1> => {
      const r = await decodeShare(GOLDENS.find((g) => g.name === name)!.link);
      if (!r.ok) throw new Error(name);
      return r.record;
    };
    expect((await get('03-arena')).botReveals.map((b) => [b.engine, b.provider, b.style])).toHaveLength(4);
    expect((await get('03-arena')).me).toEqual({ seat: null, holeCards: null });
    expect((await get('04-trimmed-thoughts')).botReveals.flatMap((b) => b.decisions).some((d) => d.thought.endsWith('…'))).toBe(true);
    expect(GOLDENS.find((g) => g.name === '06-over-limit')!.link.length + 'https://checkypoker.pages.dev/replay#'.length).toBeGreaterThan(2000);
    expect((await get('07-heads-up')).botChat.some((c) => c.actionIndex === null)).toBe(true);
    expect((await get('08-side-pots')).pots.length).toBeGreaterThanOrEqual(3);
    expect((await get('02-six-river')).seats.filter((s) => s.kind === 'bot')).toHaveLength(3);
  });
});

describe('landing demo files (SS31, read in place)', () => {
  const files = Object.entries(demos).map(([file, text]) => ({ lang: file.replace(/^.*\//, '').replace(/\.txt$/, ''), text: text.trim() }));
  afterEach(() => vi.unstubAllGlobals());

  it('both files are there, one link each', () => {
    expect(files.map((f) => f.lang).sort()).toEqual(['en', 'ja']);
    for (const f of files) expect(f.text, f.lang).toMatch(/^1\.[A-Za-z0-9_-]+$/);
  });

  it('decode like any link, every record field filled, with no person named and no unshown card of a person (SS31-AC2)', async () => {
    const golden = await decodeShare(GOLDENS.find((g) => g.name === '01-example')!.link);
    if (!golden.ok) throw new Error('01-example');
    for (const { lang, text } of files) {
      const r = await decodeShare(text);
      expect(r.ok, lang).toBe(true);
      if (!r.ok) continue;
      const rec = r.record;
      // record_fill: the same fields as any decoded record, none left undefined, the file's language.
      expect(Object.keys(rec).sort(), lang).toEqual(Object.keys(golden.record).sort());
      expect(Object.values(rec).includes(undefined), lang).toBe(false);
      expect(rec.lang, lang).toBe(lang);
      expect(rec.mode, lang).toBe('shared');
      expect(rec.shared?.anonymized, lang).toBe(true);
      for (const s of rec.seats.filter((x) => x.kind === 'bot')) expect(s.bot, `${lang} seat ${s.seat}`).not.toBeNull();
      const people = rec.seats.filter((s) => s.kind !== 'bot');
      expect(people.every((s) => s.name === 'Hero' || /^Player [A-E]$/.test(s.name)), lang).toBe(true);
      const shown = new Set([rec.me.seat, ...rec.showdown.map((s) => s.seat)]);
      for (const s of people) if (!shown.has(s.seat)) expect(JSON.stringify(rec.botReveals.filter((b) => b.seat === s.seat)), lang).toBe('[]');
    }
  });

  it("loadDemo('ja') reads the ja file, loadDemo('en') the en file, and ja falls back to en when its file is missing", async () => {
    const byPath = new Map(files.map((f) => [`/demo/${f.lang}.txt`, f.text]));
    const serve = (paths: ReadonlyMap<string, string>) =>
      vi.stubGlobal('fetch', (url: string) => Promise.resolve(paths.has(url) ? new Response(paths.get(url)) : new Response('', { status: 404 })));
    serve(byPath);
    expect((await loadDemo('ja')).lang).toBe('ja');
    expect((await loadDemo('en')).lang).toBe('en');
    serve(new Map([['/demo/en.txt', byPath.get('/demo/en.txt')!]]));
    expect((await loadDemo('ja')).lang).toBe('en');
  });
});
