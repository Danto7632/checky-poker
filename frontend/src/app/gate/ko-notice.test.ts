// D31 P4 / P11 (story 5-3 AC-4, AC-21): the one Korean sentence of a release build is the same bytes in the three places
// that must agree — the gate constant, the root README line (and README.ja.md), and scan-dist's allow-list.
import { describe, expect, it } from 'vitest';
import scanAllow from '../../../scripts/scan-allow.json';
import { readRepoFile } from '../testing/node-fs';
import { browserListsKorean, KO_NOTICE } from './ko-notice';

describe('KO_NOTICE', () => {
  it('equals the root README sentence and the scan-dist allow-list entry, byte for byte', () => {
    for (const readme of ['README.md', 'README.ja.md']) expect(readRepoFile(readme).split('\n')).toContain(`> ${KO_NOTICE}`);
    expect(scanAllow.hangul_allowed.map((h) => h.text)).toEqual([KO_NOTICE]);
  });

  it('browserListsKorean: the primary subtag ko in any entry, any case; nothing else', () => {
    expect(browserListsKorean({ language: 'en-US', languages: ['en-US', 'ko'] })).toBe(true);
    expect(browserListsKorean({ language: 'KO-KR', languages: [] })).toBe(true);
    expect(browserListsKorean({ language: 'en-US', languages: ['kok-IN', 'en'] })).toBe(false);
    expect(browserListsKorean(undefined)).toBe(false);
  });
});
