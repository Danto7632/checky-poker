// V-01 date groups / relative time / review header (story 4-3 AC-1, design-pre §7.5) and the export file name (AC-11).
import { describe, expect, it } from 'vitest';
import { translate } from '../i18n/useT';
import { exportFileName } from '../settings/export-download';
import { dayGroupLabel, groupByDay, recordHeader, relativeTime } from './format';

// Local times, so the expectations hold in any time zone the suite runs in.
const NOW = new Date(2026, 11, 18, 15, 0, 0);
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h, 0, 0).toISOString();

describe('day group label', () => {
  it.each([
    ['en', at(2026, 11, 18), 'Today'],
    ['en', new Date(2026, 11, 17, 23, 59).toISOString(), 'Yesterday'],
    ['en', at(2026, 11, 1), 'Dec 1'],
    ['en', at(2025, 11, 31), 'Dec 31, 2025'],
    ['ja', at(2026, 11, 18), '今日'],
    ['ja', at(2026, 11, 17), '昨日'],
    ['ja', at(2026, 11, 1), '12月1日'],
    ['ja', at(2025, 11, 31), '2025年12月31日'],
  ] as const)('%s %s -> %s', (lang, iso, label) => {
    expect(dayGroupLabel(iso, NOW, lang)).toBe(label);
  });

  it('groups a newest-first list into contiguous local days', () => {
    const items = [at(2026, 11, 18, 14), at(2026, 11, 18, 9), at(2026, 11, 17), at(2026, 10, 2)].map((playedAt) => ({ playedAt }));
    expect(groupByDay(items, NOW, 'en').map((g) => [g.label, g.items.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      ['Nov 2', 1],
    ]);
  });
});

describe('relative time (tooltip carries the absolute one)', () => {
  it.each([
    ['en', new Date(2026, 11, 18, 14, 55).toISOString(), '5 minutes ago'],
    ['en', new Date(2026, 11, 18, 12, 0).toISOString(), '3 hours ago'],
    ['en', at(2026, 11, 16, 15), '2 days ago'],
    ['ja', new Date(2026, 11, 18, 14, 55).toISOString(), '5 分前'],
  ] as const)('%s %s -> %s', (lang, iso, text) => {
    expect(relativeTime(iso, NOW, lang)).toBe(text);
  });
});

describe('V-02 header (D-43-4)', () => {
  it('a numbered record reads "Hand #12 · Practice · <date>", a shared one has no number', () => {
    const t = (k: Parameters<typeof translate>[1], v?: Record<string, string>) => translate('en', k, v);
    const base = { mode: 'practice' as const, playedAt: at(2026, 11, 18) };
    expect(recordHeader({ ...base, no: 12 }, t, 'en')).toMatch(/^Hand #12 · Practice · Dec 18, 2026/);
    expect(recordHeader({ ...base, mode: 'shared', no: null }, t, 'en')).toMatch(/^Shared with me · Dec 18, 2026/);
    const tj = (k: Parameters<typeof translate>[1], v?: Record<string, string>) => translate('ja', k, v);
    expect(recordHeader({ ...base, no: 1234 }, tj, 'ja')).toMatch(/^ハンド #1,234・練習・2026/);
  });
});

describe('export file name (AC-11)', () => {
  it('uses the LOCAL date', () => {
    expect(exportFileName(new Date(2026, 0, 5, 23, 59))).toBe('checky-poker-export-20260105.json');
    expect(exportFileName(new Date(2026, 11, 18, 0, 1))).toBe('checky-poker-export-20261218.json');
  });
});
