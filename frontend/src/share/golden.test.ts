// Story 4-2 AC-10 (SS26-AC1, SS31 rule 3, AF-28): every link in __golden__/v1 decodes, today and in every later
// build, to the record written next to it. The goldens are append-only: a new link format gets __golden__/v2 and
// decodeV2, and these files are never edited or regenerated (SS26 rule 2). Each NN-*.expected.json is the decoder
// output at creation, checked by hand against the payload table (ml.md R3), without the fields that depend on the
// moment or the build: playedAt, shared.importedAt and appVersion.
//
// The landing demo files (frontend/public/demo/{en,ja}.txt, Andrew 5-3) are read in place, never copied (AF-28):
// they must decode too, and hold no person's name or unshown card (SS31-AC2). Until they exist the test says
// "pending: demo files absent" and 5-2 closes it (D-S20).
import type { HandRecordV1 } from '@checky/engine/record';
import { describe, expect, it } from 'vitest';
import { decodeShare } from './decode';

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
  const files = Object.entries(demos);

  it('decode like any link, with no person named and no unshown card of a person (SS31-AC2)', async () => {
    if (files.length === 0) {
      console.info('pending: demo files absent (frontend/public/demo/{en,ja}.txt — 5-3 commits them, 5-2 closes this check)');
      return;
    }
    for (const [file, text] of files) {
      const r = await decodeShare(text.trim());
      expect(r.ok, file).toBe(true);
      if (!r.ok) continue;
      const people = r.record.seats.filter((s) => s.kind !== 'bot');
      expect(people.every((s) => s.name === 'Hero' || /^Player [A-E]$/.test(s.name)), file).toBe(true);
      const shown = new Set([r.record.me.seat, ...r.record.showdown.map((s) => s.seat)]);
      for (const s of people) if (!shown.has(s.seat)) expect(JSON.stringify(r.record.botReveals.filter((b) => b.seat === s.seat)), file).toBe('[]');
    }
  });
});
