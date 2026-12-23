// Code annotation standard (GitHub Docs principles, Thomas 5-3 n-1): comments in the app sources, the build scripts
// and the Vite config are written in English, even where they quote a Korean spec heading — translate the quote.
// Korean is product copy only (the KR notice, ko.ts, test fixtures about Korean text), and those live in strings,
// which this test does not read: it looks at line comments (`// …`) and block-comment lines (`/* …`, ` * …`).
// Legacy sources are dormant (ADR-0005) and excluded.
import { describe, expect, it } from 'vitest';
import { readRepoFile } from '../testing/node-fs';

const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../legacy/**'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const scripts = import.meta.glob('../../../scripts/*.mjs', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const all: Record<string, string> = { ...sources, ...scripts, 'vite.config.ts': readRepoFile('frontend/vite.config.ts') };

const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/;

/** The comment part of a line: after `//` (not `://`, a URL), or the whole line inside a block comment. */
function commentOf(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.startsWith('/*') || trimmed.startsWith('*')) return trimmed;
  const at = line.search(/(?<![:'"`\\])\/\/ /);
  return at === -1 ? null : line.slice(at);
}

describe('comments are in English (n-1)', () => {
  it('reads the app sources, the scripts and the config', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(200);
    expect(Object.keys(scripts).some((f) => f.endsWith('scan-dist.mjs'))).toBe(true);
  });

  it('no Hangul in any comment', () => {
    const hits = Object.entries(all).flatMap(([file, src]) =>
      src.split('\n').flatMap((line, i) => {
        const comment = commentOf(line);
        return comment !== null && HANGUL.test(comment) ? [`${file}:${i + 1}: ${comment}`] : [];
      }),
    );
    expect(hits).toEqual([]);
  });

  it('the matcher sees a Korean quote in a comment and ignores Korean in a string', () => {
    expect(HANGUL.test(commentOf('// (lead R4 L2 확인 3)') ?? '')).toBe(true);
    expect(HANGUL.test(commentOf(' * ui-spec T-02: "바텀시트 반 열림"') ?? '')).toBe(true);
    expect(commentOf("const n = '한국어'; ")).toBeNull();
    expect(commentOf("fetch('https://example.org/x')")).toBeNull();
  });
});
