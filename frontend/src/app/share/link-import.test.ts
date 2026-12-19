// Lead R3-L9 (Stephen's objection 1, accepted): "every link the decoder accepts is a record storage keeps and a backup
// carries" is pinned here, on the real modules — decodeShare -> hands.put ("Save to my history") -> exportAll ->
// importAll into a fresh browser. If the decoder ever accepts something storage's checkRecord refuses, the save fails
// (R3-L1 ①); if storage keeps something the import refuses, the backup fails as a whole (import is all or nothing).
// Links: the 9 v1 goldens (share/__golden__/v1, read in place) and a link carrying 500 bot chat lines — the most the
// decoder takes (RECORD_LIMITS.actions also bounds the chat lines; 501 is CORRUPT, SEC-R3-01), made by the real encoder from an engine-made record with
// LLM bot chat (the encoder refuses a record that was itself shared, so not from a golden).
import { describe, expect, it } from 'vitest';
import { RECORD_LIMITS, type HandRecordV1 } from '@checky/engine/record';
import { decodeShare, encodeShare } from '@/share';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { realStorage, recordSet } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';

installDomShims(); // happy-dom has no CompressionStream: the encoder would answer E-SHR-UNSUPPORTED

const R = recordSet(() => practiceRecords(60, 'andrew-r3c'), () => regressionRecords('andrew-r3c'));
const links = import.meta.glob<string>('../../share/__golden__/v1/*.txt', { eager: true, query: '?raw', import: 'default' });
const GOLDEN = Object.entries(links).map(([path, text]) => [path.split('/').at(-1)!, text.trim()] as const);

async function decoded(fragment: string): Promise<HandRecordV1> {
  const r = await decodeShare(fragment);
  if (!r.ok) throw new Error(`the decoder refused it: ${r.code}`);
  return r.record;
}

/** The most chat lines a link may carry: the decoder bounds them by RECORD_LIMITS.actions (500), like the import. */
const CHAT_MAX = RECORD_LIMITS.actions;

/** An engine record whose bot chat is its first line said `lines` times, through the real encoder. */
async function chatLink(lines: number = CHAT_MAX): Promise<string> {
  const base = R.botTalk();
  const line = base.botChat[0]!;
  const record: HandRecordV1 = { ...base, botChat: Array.from({ length: lines }, (_, k) => ({ ...line, text: `gg ${k % 10}` })) };
  const { url, trimmed } = await encodeShare(record, { origin: 'https://checkypoker.pages.dev' });
  expect(trimmed).toBe('none'); // premise: all 500 lines are in the link
  return url.slice(url.indexOf('#') + 1);
}

/** Save -> export -> import into a fresh store: every saved hand comes back identical. */
async function roundTrip(records: HandRecordV1[]): Promise<void> {
  const here = await realStorage();
  for (const r of records) await here.storage.hands.put(r);
  const file = await here.storage.exportAll();
  expect(file.skippedRecords).toBe(0);
  const there = await realStorage();
  const report = await there.storage.importAll(file, { withProfileSettings: false });
  expect(report).toMatchObject({ added: records.length, skippedDuplicate: 0 });
  for (const r of records) expect(await there.storage.hands.get(r.id)).toEqual(await here.storage.hands.get(r.id));
}

describe('a link the decoder accepts is saved, exported and imported (R3-L9)', () => {
  it('the golden directory is there (9 v1 links)', () => {
    expect(GOLDEN.length).toBeGreaterThanOrEqual(9);
  });

  it.each(GOLDEN)('%s', async (_, fragment) => {
    await roundTrip([await decoded(fragment)]);
  });

  it('500 bot chat lines (the decoder\'s limit)', async () => {
    const record = await decoded(await chatLink());
    expect(record.botChat).toHaveLength(CHAT_MAX);
    await roundTrip([record]);
  });

  // One past the limit: whatever the decoder answers must hold the same rule — refused as damaged, or saved and
  // backed up whole. A decoder that took 501 lines again (before SEC-R3-01) fails here at hands.put.
  it('501 bot chat lines: refused by the decoder, or else saved and imported like any other', async () => {
    const r = await decodeShare(await chatLink(CHAT_MAX + 1));
    if (r.ok) await roundTrip([r.record]);
    else expect(r.code).toBe('E-SHR-CORRUPT');
  });

  it('all of them in one browser, one file', async () => {
    const records = [...(await Promise.all(GOLDEN.map(([, f]) => decoded(f)))), await decoded(await chatLink())];
    expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
    await roundTrip(records);
  });
});
