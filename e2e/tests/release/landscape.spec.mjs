// A phone held sideways (the table's layout C) and the home screen app, on the release build. jsdom lays nothing out,
// so this is where the layout is measured: nothing off the screen, nothing scrolling, no seat on the board or under
// my cards, and what I press beside the felt instead of under it.
import { test, expect } from '@playwright/test';
import { person, onboard, act, sleep, RELEASE } from '../../lib/app.mjs';

// CSS px of real phones lying down, with the browser's bars taken off the height: iPhone 14 (Safari), a 780 x 360
// Android (Chrome), iPhone SE, and a 640 x 360 Android — there the felt column is under its floor of 500 and the
// board is smaller.
const SIDEWAYS = [[844, 340], [780, 304], [667, 375], [640, 300]];

/** What is wrong with the table as it stands on screen now (an empty list = nothing). */
const wrong = (page, { sizer = false } = {}) => page.evaluate((open) => {
  const q = (id) => document.querySelector(`[data-testid="${id}"]`);
  const box = (e) => e.getBoundingClientRect();
  const shown = (e) => e !== null && box(e).width > 0 && box(e).height > 0;
  const inside = (b) => b.left >= -0.5 && b.top >= -0.5 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5;
  const meet = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const out = [];
  const column = q('T-01.scroll');
  const slot = q('T-01.slot') ?? q('A-02.spectatorBar');
  if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the screen');
  if (column.scrollHeight > column.clientHeight + 1) out.push(`the table scrolls: ${column.scrollHeight} in ${column.clientHeight}`);
  const seats = [...document.querySelectorAll('[data-testid^="T-01.seat"]')].filter((e) => /seat\d+$/.test(e.dataset.testid) && shown(e));
  if (seats.length < 2) out.push(`seats on screen: ${seats.length}`);
  const board = box(q('T-01.board'));
  const hole = shown(q('T-01.holeCards')) ? box(q('T-01.holeCards')) : null;
  // My seat is the lowest one (screen position 0); my cards stand right beside it.
  const mine = seats.reduce((a, b) => (box(a).top > box(b).top ? a : b), seats[0]);
  for (const seat of seats) {
    const b = box(seat);
    if (!inside(b)) out.push(`${seat.dataset.testid} is cut`);
    if (meet(b, board)) out.push(`${seat.dataset.testid} lies on the board`);
    // The open sizer may lie over the far end of the felt column; nothing I read while sizing is there (checked below).
    if (!open && meet(b, box(slot))) out.push(`${seat.dataset.testid} is under the column`);
    if (hole !== null && seat !== mine && meet(b, hole)) out.push(`${seat.dataset.testid} meets my cards`);
  }
  if (hole !== null) {
    if (!inside(hole)) out.push('my cards are cut');
    if (meet(hole, board)) out.push('my cards lie on the board');
    if (meet(hole, box(slot))) out.push('my cards are under the column');
  }
  if (meet(board, box(slot))) out.push('the board is under the column');
  for (const b of document.querySelectorAll('header button, [data-testid="T-01.slot"] button, [data-testid="A-02.spectatorBar"] button')) {
    if (shown(b) && !inside(box(b))) out.push(`button "${b.getAttribute('aria-label') ?? b.textContent}" is cut`);
  }
  if (box(slot).top > box(column).bottom - 1) out.push('the column stands under the felt');
  return out;
}, sizer);

/** Nothing wrong once the screen has come to rest: a deal in flight or the action bar sliding in is not the layout. */
const settled = (page, label, opts) => expect.poll(() => wrong(page, opts), { message: label, timeout: 8_000, intervals: [150] }).toEqual([]);

const turn = async (p, w, h) => {
  await p.page.setViewportSize({ width: w, height: h });
  await sleep(250); // the felt follows its row (a size container) in the next frames
};

test('TC-LAND-1 practice on a phone held sideways: all on one screen, I act beside the felt, upright again it is as before', async ({ browser }) => {
  test.setTimeout(240_000);
  const p = await person(browser, { viewport: { width: 844, height: 340 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await onboard(p, 'Mina');
  await p.go('/practice');
  await p.t('PR-01.bots5').click();
  await p.t('PR-01.turnNone').click();
  await p.t('PR-01.dealIn').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  for (const [w, h] of SIDEWAYS) {
    await turn(p, w, h);
    // my turn with a bet to size (some turns only offer a call: play on to the next)
    await expect.poll(async () => {
      if (await p.t('T-01.raise').or(p.t('T-01.bet')).first().isVisible()) return true;
      if (await p.t('T-06.refill').isVisible()) await p.t('T-06.refill').click();
      else await act(p.page, 'fold');
      return false;
    }, { timeout: 90_000, intervals: [200] }).toBe(true);
    await settled(p.page, `${w}x${h} my turn`);
    await expect(p.t('T-01.holeCards')).toBeVisible();
    await expect(p.t('T-01.fullscreen')).toBeVisible();
    await p.t('T-01.raise').or(p.t('T-01.bet')).first().click();
    await expect(p.t('T-01.sizerInput')).toBeVisible();
    await sleep(250);
    await settled(p.page, `${w}x${h} sizer`, { sizer: true });
    await p.t('T-01.sizerBack').click();
    await act(p.page, 'fold');
    // between my turns: the same screen without the action bar
    await sleep(400);
    await settled(p.page, `${w}x${h} waiting`);
  }
  // upright: the slot is under the felt again, and the HUD has no full-screen button (the menu has the switch)
  await turn(p, 390, 844);
  const upright = await p.page.evaluate(() => {
    const b = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return { under: b('T-01.slot').top >= b('T-01.scroll').bottom - 1, wide: document.documentElement.scrollWidth <= innerWidth };
  });
  expect(upright).toEqual({ under: true, wide: true });
  await expect(p.t('T-01.fullscreen')).toHaveCount(0);
  await p.t('T-01.menu').click();
  await expect(p.t('T-05.fullscreen')).toBeVisible();
  expect(p.log.errors).toEqual([]);
  expect(await p.page.evaluate(() => window.__csp)).toEqual([]);
});

test('TC-LAND-2 bots only on a phone held sideways: the table on one screen, the thoughts and the controls beside it', async ({ browser }) => {
  const p = await person(browser, { viewport: { width: 844, height: 340 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await onboard(p, 'Mina');
  await p.t('H-01.arena').click();
  await p.t('A-01.count6').click();
  await expect(p.t('A-01.start')).not.toHaveAttribute('aria-busy', 'true');
  await p.t('A-01.start').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  for (const [w, h] of SIDEWAYS) {
    await turn(p, w, h);
    await expect(p.t('A-02.thoughtFeed')).toBeVisible();
    await settled(p.page, `${w}x${h}`);
    expect(await p.page.evaluate(() => document.querySelector('[data-testid="A-02.spectatorBar"]').contains(document.querySelector('[data-testid="A-02.thoughtFeed"]')))).toBe(true);
    // one way out there: the HUD's Leave ("Stop watching" would take the feed's height)
    await expect(p.t('A-02.pause').or(p.t('A-02.resume')).first()).toBeVisible();
    await expect(p.t('A-02.hudLeave')).toBeVisible();
    await expect(p.t('A-02.leave')).toBeHidden();
  }
  expect(p.log.errors).toEqual([]);
});

test('TC-INSTALL-1 the home screen app: a manifest that opens /app full screen with its icons, and Install on home when the browser offers it', async ({ browser, request }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const link = await p.page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(new URL(link, `${RELEASE}/app`).href)).json();
  expect([manifest.id, manifest.start_url, manifest.scope, manifest.display]).toEqual(['/app', '/app', '/', 'fullscreen']);
  // What Chrome asks of an installable page: a 192 and a 512 icon; the maskable one is what Android cuts to its shape.
  expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`)).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));
  for (const icon of manifest.icons) {
    const res = await request.get(new URL(icon.src, `${RELEASE}/`).href);
    expect([icon.src, res.status(), res.headers()['content-type']]).toEqual([icon.src, 200, icon.type]);
    if (icon.type !== 'image/png') continue;
    const png = await res.body(); // IHDR: width and height at bytes 16 and 20
    expect([icon.src, png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([icon.src, ...icon.sizes.split('x').map(Number)]);
  }
  expect(await p.page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
  // No offer from the browser yet: no row. Chrome's offer (the event it fires when the page can be installed) brings it.
  await expect(p.t('H-01.install')).toHaveCount(0);
  await p.page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__prompted = (window.__prompted ?? 0) + 1; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: 'dismissed' });
    window.dispatchEvent(e);
    window.__kept = e.defaultPrevented; // the browser's own banner stays away
  });
  await expect(p.t('H-01.install')).toBeVisible();
  await p.t('H-01.installCta').click();
  await expect(p.t('H-01.install')).toHaveCount(0);
  expect(await p.page.evaluate(() => [window.__prompted, window.__kept])).toEqual([1, true]);
  expect(p.log.errors).toEqual([]);
  expect(p.foreign()).toEqual([]);
});
