// Story 5-3 AC-11 (D-53-4) and the image sizes behind AC-1 / AC-2: every icon, manifest and image a page or a manifest
// points at is a real file in frontend/public/ (Vite copies it to dist as is), with the size the markup claims.
// The pages are the generated static pages and the app shell; the sizes are read from the files' own headers.
import { describe, expect, it } from 'vitest';
import { built } from '../landing/__tests__/facts';
import { icoSizes, imageSize } from '../landing/__tests__/image-size';
import { NOT_FOUND_FILE, POSTER_SIZE, STATIC_PAGES, U3_SIZE } from '../landing/pages';
import { readRepoBytes, readRepoFile, repoFileExists } from '../testing/node-fs';

const PUBLIC = 'frontend/public';
const appShell = new DOMParser().parseFromString(readRepoFile('frontend/app.html'), 'text/html');
const docs = [...STATIC_PAGES.map((p) => [p.file, built(p.file).doc] as const), [NOT_FOUND_FILE, built(NOT_FOUND_FILE).doc] as const, ['app.html', appShell] as const];

describe.each(docs)('%s <head> links', (_, doc) => {
  it('icon order: SVG first, then the ICO, then the Apple touch icon; theme-color = --ink-950', () => {
    const icons = [...doc.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map((l) => [l.getAttribute('rel'), l.getAttribute('href')]);
    expect(icons).toEqual([
      ['icon', '/favicon.svg'],
      ['icon', '/favicon.ico'],
      ['apple-touch-icon', '/apple-touch-icon.png'],
    ]);
    const ink = /--ink-950:\s*(#[0-9A-Fa-f]{6})/.exec(readRepoFile('frontend/src/styles/tokens.css'))![1];
    expect(doc.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(ink);
  });

  it('every icon / manifest / image reference is a file in public/', () => {
    const refs = [...doc.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((l) => l.getAttribute('href')!);
    refs.push(...[...doc.querySelectorAll('img')].map((i) => i.getAttribute('src')!));
    for (const ref of refs) expect(repoFileExists(`${PUBLIC}${ref}`), ref).toBe(true);
  });
});

describe('icon and image files', () => {
  it('favicon.ico holds 16 and 32 px images; apple-touch-icon.png is 180 x 180', () => {
    expect(icoSizes(readRepoBytes(`${PUBLIC}/favicon.ico`))).toEqual([16, 32]);
    expect(imageSize(readRepoBytes(`${PUBLIC}/apple-touch-icon.png`))).toEqual({ type: 'png', width: 180, height: 180 });
  });

  it.each(['en', 'ja'])('the %s poster and U3 capture have the sizes the pages reserve (no layout shift)', (lang) => {
    expect(imageSize(readRepoBytes(`${PUBLIC}/demo/poster-${lang}.webp`))).toEqual({ type: 'webp', ...POSTER_SIZE });
    expect(imageSize(readRepoBytes(`${PUBLIC}/landing/u3-${lang}.webp`))).toEqual({ type: 'webp', ...U3_SIZE });
  });

  it('manifest.json and browserconfig.xml name Checky Poker, the ink colour and real files only (D-53-4)', () => {
    const manifest = JSON.parse(readRepoFile(`${PUBLIC}/manifest.json`)) as { name: string; icons: { src: string }[]; theme_color: string };
    expect(manifest.name).toBe('Checky Poker');
    for (const icon of manifest.icons) expect(repoFileExists(`${PUBLIC}${icon.src}`), icon.src).toBe(true);
    const ink = /--ink-950:\s*(#[0-9A-Fa-f]{6})/.exec(readRepoFile('frontend/src/styles/tokens.css'))![1];
    expect(manifest.theme_color).toBe(ink);
    const tiles = [...readRepoFile(`${PUBLIC}/browserconfig.xml`).matchAll(/src="([^"]+)"/g)].map((m) => m[1]!);
    expect(tiles.length).toBeGreaterThan(0);
    for (const src of tiles) expect(repoFileExists(`${PUBLIC}${src}`), src).toBe(true);
  });

  it('D-53-3: the images without a known source stay gone', () => {
    for (const f of ['main.png', 'main2.png']) expect(repoFileExists(`${PUBLIC}/${f}`), f).toBe(false);
  });

  // 1.0.4-p10: the owner asked for the old sounds back, which reverses D-53-3 for these four files.
  it('the four sound files ship in formats every browser plays, and ATTRIBUTIONS.md says what is known of each', () => {
    const attributions = readRepoFile('frontend/ATTRIBUTIONS.md');
    for (const f of ['bgm.mp3', 'card-place.m4a', 'card-slide.m4a', 'victory.mp3']) {
      expect(repoFileExists(`${PUBLIC}/sound/${f}`), f).toBe(true);
      expect(attributions, f).toContain(`public/sound/${f}`);
    }
    for (const f of ['card-place.ogg', 'card-slide.ogg']) expect(repoFileExists(`${PUBLIC}/sound/${f}`), f).toBe(false);
  });
});
