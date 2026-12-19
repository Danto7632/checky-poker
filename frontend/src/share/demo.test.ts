// Story 4-2 AC-11 (A-SHR-DEMO, SS31 rules 1-5, US46 AC3/AC5/AC9, FS-LAND-1): loadDemo reads /demo/<lang>.txt from
// the same origin, falls back to /demo/en.txt when that file is missing, decodes it like any link, and touches no
// storage (it can run before the consent gate). fetch is stubbed; the demo text is a real link of a fixed record.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARENA, SHORT } from './__tests__/records';
import { loadDemo } from './demo';
import { encodeShare } from './encode';

const fragment = async (r: typeof ARENA): Promise<string> => {
  const { url } = await encodeShare(r, { origin: 'https://checkypoker.pages.dev' });
  return url.slice(url.indexOf('#') + 1);
};

/** A fetch stub serving `files` (path -> body) with 200 and everything else with 404; records each call. */
function serve(files: Record<string, string>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const f = vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const body = files[url];
    return Promise.resolve(body === undefined ? new Response('not found', { status: 404 }) : new Response(body, { status: 200 }));
  });
  vi.stubGlobal('fetch', f);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadDemo', () => {
  it('ja missing (404) -> /demo/en.txt -> the decoded record; same-origin paths only, redirects refused', async () => {
    const en = await fragment(ARENA);
    const calls = serve({ '/demo/en.txt': `${en}\n` });
    const rec = await loadDemo('ja');
    expect(calls.map((c) => c.url)).toEqual(['/demo/ja.txt', '/demo/en.txt']);
    for (const c of calls) {
      expect(c.url.startsWith('/') && !c.url.startsWith('//')).toBe(true); // relative: this origin, never another
      expect(c.init).toMatchObject({ redirect: 'error', credentials: 'same-origin' });
    }
    expect(rec.mode).toBe('shared');
    expect(rec.seats.map((s) => s.name)).toEqual(['Rule B', 'Claude', 'Rule T', 'Gemini']);
  });

  it('the language file when it is there (no fallback request)', async () => {
    const calls = serve({ '/demo/ja.txt': await fragment(SHORT), '/demo/en.txt': await fragment(ARENA) });
    const rec = await loadDemo('ja');
    expect(calls.map((c) => c.url)).toEqual(['/demo/ja.txt']);
    expect(rec.lang).toBe('ja');
  });

  it('en asks for en only; ko (flagged off) falls back to en like any missing file', async () => {
    const en = await fragment(ARENA);
    const a = serve({ '/demo/en.txt': en });
    await loadDemo('en');
    expect(a.map((c) => c.url)).toEqual(['/demo/en.txt']);
    const b = serve({ '/demo/en.txt': en });
    await loadDemo('ko');
    expect(b.map((c) => c.url)).toEqual(['/demo/ko.txt', '/demo/en.txt']);
  });

  it('a network failure for the language file also falls back; both missing rejects with a plain Error', async () => {
    const en = await fragment(ARENA);
    vi.stubGlobal('fetch', vi.fn((url: string) => (url === '/demo/en.txt' ? Promise.resolve(new Response(en)) : Promise.reject(new TypeError('Failed to fetch')))));
    expect((await loadDemo('ja')).mode).toBe('shared');
    serve({});
    await expect(loadDemo('ja')).rejects.toThrow('demo: no demo file');
  });

  it('a demo file that is there but broken rejects with its decode code and does not fall back', async () => {
    const calls = serve({ '/demo/ja.txt': '1.AAAA', '/demo/en.txt': await fragment(ARENA) });
    await expect(loadDemo('ja')).rejects.toMatchObject({ code: 'E-SHR-CORRUPT' });
    expect(calls.map((c) => c.url)).toEqual(['/demo/ja.txt']);
  });

  it('an unknown language is a caller bug (no request)', async () => {
    const calls = serve({});
    await expect(loadDemo('../x' as 'en')).rejects.toThrow(RangeError);
    expect(calls).toEqual([]);
  });

  it('reads and writes no storage (runs before the gate)', async () => {
    serve({ '/demo/en.txt': await fragment(ARENA) });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const open = vi.fn();
    vi.stubGlobal('indexedDB', { open });
    await loadDemo('ja');
    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
