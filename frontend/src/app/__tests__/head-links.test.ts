// Story 5-3 AC-11 (D-53-4) and the image sizes behind AC-1 / AC-2: every icon, manifest and image a page or a manifest
// points at is a real file in frontend/public/ (Vite copies it to dist as is), with the size the markup claims.
// The pages are the generated static pages and the app shell; the sizes are read from the files' own headers.
// Home screen app: manifest.json makes the site installable (display fullscreen, start /app), every page carries the
// same four *-web-app-* metas (pages.ts INSTALL_METAS), and the maskable icon keeps the symbol inside the safe circle.
import { describe, expect, it } from 'vitest';
import { built } from '../landing/__tests__/facts';
import { icoSizes, imageSize } from '../landing/__tests__/image-size';
import { INSTALL_METAS, NOT_FOUND_FILE, POSTER_SIZE, STATIC_PAGES, U3_SIZE } from '../landing/pages';
import { readRepoBytes, readRepoFile, repoFileExists } from '../testing/node-fs';
import { pngPixels } from '../testing/png';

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

  it('home screen app metas: the same four on every page, iOS title "Checky Poker", black-translucent status bar', () => {
    const metas = Object.fromEntries([...doc.querySelectorAll('meta[name$="web-app-capable"], meta[name^="apple-mobile-web-app-"]')].map((m) => [m.getAttribute('name'), m.getAttribute('content')]));
    expect(metas).toEqual(INSTALL_METAS);
    expect(INSTALL_METAS).toEqual({
      'mobile-web-app-capable': 'yes',
      'apple-mobile-web-app-capable': 'yes',
      'apple-mobile-web-app-title': 'Checky Poker',
      'apple-mobile-web-app-status-bar-style': 'black-translucent',
    });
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

  it('manifest.json: installable as a full-screen app that starts at /app (home screen app)', () => {
    const manifest = JSON.parse(readRepoFile(`${PUBLIC}/manifest.json`)) as Record<string, unknown>;
    expect(manifest).toMatchObject({
      id: '/app',
      start_url: '/app',
      scope: '/',
      display: 'fullscreen',
      orientation: 'any',
      lang: 'en',
      short_name: 'Checky Poker',
      categories: ['games'],
      background_color: manifest.theme_color,
    });
    expect(String(manifest.description)).toMatch(/\S/);
    // Third-party URLs never ship (scan-dist S2 / S3): every manifest path is the site's own.
    expect(JSON.stringify(manifest)).not.toMatch(/https?:/);
  });

  it('manifest icons: each PNG has the size it claims; 192 and 512 "any", a 512 "maskable"', () => {
    const { icons } = JSON.parse(readRepoFile(`${PUBLIC}/manifest.json`)) as { icons: { src: string; sizes: string; type: string; purpose?: string }[] };
    for (const icon of icons.filter((i) => i.type === 'image/png')) {
      const [width, height] = icon.sizes.split('x').map(Number);
      expect(imageSize(readRepoBytes(`${PUBLIC}${icon.src}`)), icon.src).toEqual({ type: 'png', width, height });
    }
    const by = (purpose: string) => icons.filter((i) => (i.purpose ?? 'any') === purpose).map((i) => [i.src, i.sizes]);
    expect(by('any')).toEqual(expect.arrayContaining([['/icon-192.png', '192x192'], ['/icon-512.png', '512x512']]));
    expect(by('maskable')).toEqual([['/icon-maskable-512.png', '512x512']]);
  });

  it('the maskable icon is opaque ink everywhere outside the central circle of radius 40 % (W3C icon masks)', () => {
    const ink = /--ink-950:\s*#([0-9A-Fa-f]{6})/.exec(readRepoFile('frontend/src/styles/tokens.css'))![1]!;
    const rgb = [0, 2, 4].map((i) => parseInt(ink.slice(i, i + 2), 16));
    const png = pngPixels(readRepoBytes(`${PUBLIC}/icon-maskable-512.png`));
    const safe = png.width * 0.4;
    let seeThrough = 0;
    let outside = 0;
    let symbol = 0;
    for (let y = 0; y < png.height; y++) {
      for (let x = 0; x < png.width; x++) {
        const [r, g, b, a] = png.at(x, y);
        if (a !== 255) seeThrough += 1;
        const inSafe = Math.hypot(x + 0.5 - png.width / 2, y + 0.5 - png.height / 2) <= safe;
        const isInk = r === rgb[0] && g === rgb[1] && b === rgb[2];
        if (!inSafe && !isInk) outside += 1;
        if (inSafe && !isInk) symbol += 1;
      }
    }
    expect(seeThrough).toBe(0);
    expect(outside).toBe(0);
    expect(symbol).toBeGreaterThan(png.width * png.height * 0.05); // the symbol is drawn, not an empty tile
  });

  it('the "any" icons are the rounded tile: transparent corners, opaque centre', () => {
    for (const size of [192, 512]) {
      const png = pngPixels(readRepoBytes(`${PUBLIC}/icon-${size}.png`));
      expect([png.at(0, 0)[3], png.at(size - 1, size - 1)[3]], `icon-${size}`).toEqual([0, 0]);
      expect(png.at(size / 2, 4)[3], `icon-${size}`).toBe(255);
    }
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
