#!/usr/bin/env node
// brand-assets.mjs — makes the landing's binary assets with the system Chrome over the DevTools protocol (story 5-3
// AC-11, task 1.1, D-53-2): no npm dependency, no image tool, fonts = the bundled woff2 files in node_modules.
//
//   node frontend/scripts/brand-assets.mjs icons
//       public/favicon.ico          16 + 32 PNG images in one ICO (scripts/brand/favicon-16.svg, public/favicon.svg)
//       public/apple-touch-icon.png 180 x 180, the symbol on the ink-950 tile with 12 % padding
//       public/icon-192.png, public/icon-512.png      manifest "any": the symbol on the ink tile, corners rounded as
//                                                    favicon.svg's (7 / 32), transparent outside the tile
//       public/icon-maskable-512.png                 manifest "maskable": full-bleed ink, no corner, no transparency,
//                                                    the symbol inside the central safe circle (radius 40 %)
//       public/og/og-en.png         1200 x 630 from scripts/brand/og-en.svg (07-design/brand/og-a.svg)
//       public/og/og-ja.png         1200 x 630 from scripts/brand/og-ja.svg (w5-r4-design-pre §4)
//     --only=app makes the three manifest icons and leaves the other files as they are.
//   node frontend/scripts/brand-assets.mjs captures --base http://127.0.0.1:4173
//       public/demo/poster-<lang>.webp   1280 x 800: the landing demo box on its first scene after the blinds (the
//                                        demo hand of public/demo/<lang>.txt, played by the built landing itself)
//       public/landing/u3-<lang>.webp    960 x 600: the V-02 hand review's decision panel (CalcGrid) on Hero's river
//                                        call in share/__golden__/v1/07-heads-up.txt — numbers computed by the app's
//                                        own metrics Worker, nothing typed in (US45)
//     --only=poster / --only=u3 makes one kind. --base is a `vite preview` of a release build (`npm run build && cd frontend && npx vite preview --port 4173
//     --strictPort --host 127.0.0.1`). After capturing, build again so the landing references the new files.
//
// Chrome: CHROME env or /Applications/Google Chrome.app. Every run uses a new temporary profile and resolves no host
// but loopback (--host-resolver-rules), so nothing leaves the machine. Uses Node's global WebSocket (Node >= 22).
// ponytail: macOS Chrome path by default and fixed sleeps-by-polling; set CHROME on other systems, and move to a
// pinned Playwright when W6 adds it (the E2E runner would own this then).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(HERE, '..');
const ROOT = path.resolve(FRONTEND, '..');
const PUBLIC = path.join(FRONTEND, 'public');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FONTS = {
  display: path.join(ROOT, 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2'),
  ui: path.join(ROOT, 'node_modules/pretendard-jp/dist/web/variable/woff2/PretendardJPVariable.woff2'),
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Starts a headless Chrome and returns a small CDP client for its first page. */
async function launch(extraArgs = []) {
  const profile = mkdtempSync(path.join(tmpdir(), 'checky-brand-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--allow-file-access-from-files',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
      '--disable-background-networking',
      '--disable-component-update',
      '--hide-scrollbars',
      ...extraArgs,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let page;
  for (let i = 0; i < 100 && page === undefined; i++) {
    await sleep(150);
    try {
      page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page');
    } catch {
      // not listening yet
    }
  }
  if (page === undefined) throw new Error(`Chrome did not start (${CHROME})`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    const p = msg.id === undefined ? undefined : pending.get(msg.id);
    if (p === undefined) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
    else p.resolve(msg.result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  // The expression is coerced to a boolean in the page: a DOM node cannot be returned by value.
  const waitFor = async (expression, label = expression, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = await evaluate(`!!(${expression})`).catch(() => false);
      if (v) return v;
      await sleep(50);
    }
    throw new Error(`timeout: ${label}`);
  };
  const close = async () => {
    ws.close();
    proc.kill('SIGTERM');
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  };
  return { send, evaluate, waitFor, close };
}

/** Screenshot of a viewport-sized page or of a clip, as a Buffer. */
async function shot(b, { format = 'png', clip, quality } = {}) {
  const { data } = await b.send('Page.captureScreenshot', { format, ...(quality === undefined ? {} : { quality }), ...(clip ? { clip } : {}), captureBeyondViewport: false });
  return Buffer.from(data, 'base64');
}

/** An HTML file that shows one SVG with the bundled fonts loaded under the names the brand SVGs use. */
function svgPage(dir, name, svg) {
  const html = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:'Bricolage Grotesque';src:url(${pathToFileURL(FONTS.display).href}) format('woff2');font-weight:200 800;font-stretch:75% 100%}
@font-face{font-family:'Pretendard Variable';src:url(${pathToFileURL(FONTS.ui).href}) format('woff2');font-weight:45 920}
html,body{margin:0;background:transparent}svg{display:block}
</style>${svg}`;
  const file = path.join(dir, `${name}.html`);
  writeFileSync(file, html);
  return pathToFileURL(file).href;
}

async function render(b, url, width, height) {
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await b.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await b.send('Page.navigate', { url });
  await b.waitFor('document.readyState === "complete"');
  await b.evaluate('document.fonts.ready.then(() => true)');
  return shot(b, { clip: { x: 0, y: 0, width, height, scale: 1 } });
}

/** ICO container holding PNG images (supported by every current browser and by Windows since Vista). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

/** favicon.svg's ink colour (= tokens.css --ink-950) and the bare symbol markup (scripts/brand/symbol.svg, no <svg>). */
function brandParts() {
  const fav = readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8');
  const ink = /<rect[^>]*fill="(#[0-9A-Fa-f]{6})"/.exec(fav)[1];
  const symbol = readFileSync(path.join(HERE, 'brand', 'symbol.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
  return { ink, symbol: symbol.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '') };
}

/**
 * The symbol's 64-unit box drawn `inner` px wide, centred on a `size` px ink tile with corner radius `rx` (0 = square).
 * The symbol is centred in its own box (painted extent x 2.25..61.75, y 10.25..53.75), so centring the box centres it.
 */
function tileSvg(size, inner, rx = 0) {
  const { ink, symbol } = brandParts();
  const at = (size - inner) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${rx}" fill="${ink}"/><g transform="translate(${at} ${at}) scale(${inner / 64})">${symbol}</g></svg>`;
}

/** The symbol on a full ink-950 tile, 12 % padding each side (iOS rounds the corners itself). */
const appleTouchSvg = () => tileSvg(180, 180 * 0.76);

/** Manifest "any" icon: the apple tile's proportions with favicon.svg's rounded corners (desktop docks show it as is). */
const anyIconSvg = (size) => tileSvg(size, size * 0.76, (size * 7) / 32);

// Maskable (W3C manifest "icon masks"): a launcher may cut the icon to any shape that contains the central circle of
// radius 40 % of the size. The symbol's farthest painted point from its centre (32, 32) is the round cap of the right
// knock mark's top end, 31.3 units away. Drawn with that point at 32 % of the size, the symbol keeps 8 % of the size
// clear inside the safe circle and spans about three quarters of the smallest mask (the circle), as much as it spans
// the Apple tile. head-links.test.ts checks the pixels: ink and opaque everywhere outside the circle.
const MASKABLE_REACH = 0.32;
const SYMBOL_REACH = 31.3;
const maskableSvg = (size) => tileSvg(size, ((size * MASKABLE_REACH) / SYMBOL_REACH) * 64);

/** The manifest's PNG icons (public/manifest.json lists the same three files with these sizes). */
async function appIcons(b, dir) {
  for (const size of [192, 512]) writeFileSync(path.join(PUBLIC, `icon-${size}.png`), await render(b, svgPage(dir, `any-${size}`, anyIconSvg(size)), size, size));
  writeFileSync(path.join(PUBLIC, 'icon-maskable-512.png'), await render(b, svgPage(dir, 'maskable-512', maskableSvg(512)), 512, 512));
}

async function icons(only) {
  const dir = mkdtempSync(path.join(tmpdir(), 'checky-brand-src-'));
  const b = await launch();
  try {
    await appIcons(b, dir);
    if (only === 'app') {
      console.log('icons: icon-192.png, icon-512.png, icon-maskable-512.png');
      return;
    }
    const f16 = await render(b, svgPage(dir, 'f16', readFileSync(path.join(HERE, 'brand', 'favicon-16.svg'), 'utf8')), 16, 16);
    const f32 = await render(b, svgPage(dir, 'f32', readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8').replace('<svg ', '<svg width="32" height="32" ')), 32, 32);
    writeFileSync(path.join(PUBLIC, 'favicon.ico'), ico([{ size: 16, data: f16 }, { size: 32, data: f32 }]));
    writeFileSync(path.join(PUBLIC, 'apple-touch-icon.png'), await render(b, svgPage(dir, 'apple', appleTouchSvg()), 180, 180));
    mkdirSync(path.join(PUBLIC, 'og'), { recursive: true });
    for (const lang of ['en', 'ja']) {
      const svg = readFileSync(path.join(HERE, 'brand', `og-${lang}.svg`), 'utf8');
      writeFileSync(path.join(PUBLIC, 'og', `og-${lang}.png`), await render(b, svgPage(dir, `og-${lang}`, svg), 1200, 630));
    }
    console.log('icons: icon-192.png, icon-512.png, icon-maskable-512.png, favicon.ico (16, 32), apple-touch-icon.png (180), og/og-en.png, og/og-ja.png (1200 x 630)');
  } finally {
    await b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Clip of an element, scaled so the output is exactly `width` pixels wide. */
async function elementShot(b, selector, width, height) {
  const r = await b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }; })()`);
  const scale = width / r.w;
  if (Math.abs(r.h * scale - height) > 1) throw new Error(`${selector}: ${r.w} x ${r.h} is not ${width}:${height}`);
  return shot(b, { format: 'webp', quality: 82, clip: { x: r.x, y: r.y, width: r.w, height: height / scale, scale } });
}

async function poster(base, lang) {
  const b = await launch();
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); // the clip's scale renders at the output size
    await b.send('Page.navigate', { url: `${base}${lang === 'ja' ? '/ja/' : '/'}` });
    // The first scene after the blinds: frame 2 (0 = the deal, 1 = small blind, 2 = big blind). Paused there with the
    // demo's own control, so the stage holds still; the control itself is outside the captured box.
    await b.waitFor('document.querySelector("[data-testid=\\"L-01.demoLive\\"]")?.dataset.frame === "2"', 'demo frame 2');
    await b.evaluate('document.querySelector("[data-testid=\\"L-01.demoToggle\\"]").click()');
    await b.evaluate('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 600)))');
    const frame = await b.evaluate('document.querySelector("[data-testid=\\"L-01.demoLive\\"]").dataset.frame');
    if (frame !== '2') throw new Error(`poster ${lang}: paused on frame ${frame}`);
    mkdirSync(path.join(PUBLIC, 'demo'), { recursive: true });
    writeFileSync(path.join(PUBLIC, 'demo', `poster-${lang}.webp`), await elementShot(b, '.lp-demo-stage', 1280, 800));
  } finally {
    await b.close();
  }
}

async function u3(base, lang) {
  const link = readFileSync(path.join(FRONTEND, 'src/share/__golden__/v1/07-heads-up.txt'), 'utf8').trim();
  const b = await launch();
  const click = (id) => b.evaluate(`document.querySelector('[data-testid="${id}"]').click()`);
  try {
    await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); // the clip's scale renders at the output size
    await b.send('Page.navigate', { url: `${base}/replay#${link}` });
    await b.waitFor('document.querySelector(\'[data-testid="G-01.ctaAdult"]\')', 'G-01');
    // The UI language comes from the gate's language switch (headless Chrome keeps the system locale whatever --lang
    // says); the choice is stored, so V-02 opens in it too.
    await b.evaluate(`(() => { const el = document.querySelector('[data-testid="G-01.language"] select') ?? document.querySelector('[data-testid="G-01.language"]'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, '${lang}'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await b.waitFor(`document.documentElement.lang === '${lang}'`, `UI language ${lang}`);
    await click('G-01.ctaAdult');
    // P-01 (first visit): a nickname, then continue. The shared hand names its people Hero / Player A anyway.
    await b.waitFor('document.querySelector(\'[data-testid="P-01.nickname"]\')', 'P-01');
    await b.evaluate(`(() => { const el = document.querySelector('[data-testid="P-01.nickname"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'Mina'); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click('P-01.continue');
    await b.waitFor('document.querySelector(\'[data-testid="SH-02.save"]\')', 'SH-02');
    await click('SH-02.save');
    await b.waitFor('/Saved|保存しました/.test(document.querySelector(\'[data-testid="SH-02.save"]\')?.textContent ?? "") || document.querySelector(\'[data-testid="SH-02.saved"]\')', 'saved');
    await b.send('Page.navigate', { url: `${base}/history` });
    await b.waitFor('document.querySelector(\'[data-testid="V-01.row0"] a\')', 'V-01');
    await b.evaluate(`document.querySelector('[data-testid="V-01.row0"] a').click()`); // the row's link opens V-02
    // Hero's river call (action 10): win chance against one random hand, pot odds and the call threshold.
    await b.waitFor('document.querySelector(\'[data-testid="V-02.row10"]\')', 'V-02 timeline');
    await click('V-02.row10');
    await b.waitFor('document.querySelector(\'[data-testid="V-02.calcGridWin"]\') && !document.querySelector(\'[data-testid="V-02.calcGridLoading"]\')', 'CalcGrid');
    await b.evaluate('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 600)))');
    await b.evaluate(`document.querySelector('[data-testid="V-02.decisionPanel"]').scrollIntoView({ block: 'center' })`);
    const facts = await b.evaluate(`document.querySelector('[data-testid="V-02.calcGrid"]').innerText`);
    console.log(`u3 ${lang}: CalcGrid text = ${JSON.stringify(facts)}`);
    mkdirSync(path.join(PUBLIC, 'landing'), { recursive: true });
    writeFileSync(path.join(PUBLIC, 'landing', `u3-${lang}.webp`), await panelShot(b));
  } finally {
    await b.close();
  }
}

/** The decision panel cut to 960 x 600 (16:10) from its top-left corner, padded with the page background. */
async function panelShot(b) {
  const r = await b.evaluate(`(() => { const r = document.querySelector('[data-testid="V-02.decisionPanel"]').getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, w: r.width }; })()`);
  const pad = 16;
  const w = r.w + 2 * pad;
  const scale = 960 / w;
  return shot(b, { format: 'webp', quality: 82, clip: { x: r.x - pad, y: r.y - pad, width: w, height: 600 / scale, scale } });
}

async function captures(base, only) {
  if (only !== 'u3') for (const lang of ['en', 'ja']) await poster(base, lang);
  if (only !== 'poster') for (const lang of ['en', 'ja']) await u3(base, lang);
  console.log('captures: demo/poster-en.webp, demo/poster-ja.webp (1280 x 800), landing/u3-en.webp, landing/u3-ja.webp (960 x 600)');
}

const [mode] = process.argv.slice(2);
const baseAt = process.argv.indexOf('--base');
if (mode === 'icons') await icons(process.argv.includes('--only=app') ? 'app' : null);
else if (mode === 'captures' && baseAt > 0) await captures(process.argv[baseAt + 1].replace(/\/$/, ''), process.argv.includes('--only=u3') ? 'u3' : process.argv.includes('--only=poster') ? 'poster' : null);
else {
  console.error('usage: brand-assets.mjs icons [--only=app] | captures --base <vite preview URL>');
  process.exit(2);
}
