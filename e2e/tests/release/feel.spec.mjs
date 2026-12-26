// How the app answers a finger (motion-spec M-PRESS, M-DRAG, M-GRAB; user request 2026-12-27): real touch input on a
// phone-sized page of the release build.
import { test, expect } from '@playwright/test';
import { person, onboard, sleep } from '../../lib/app.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

async function table(browser, ctx = PHONE) {
  const p = await person(browser, ctx);
  await onboard(p, 'Mina');
  await p.go('/practice');
  await p.t('PR-01.turnNone').click();
  await p.t('PR-01.dealIn').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  const cdp = await p.context.newCDPSession(p.page);
  /** `at`: when it happened (ms since the epoch), for a movement whose speed matters: the messages themselves are slow. */
  const touch = (type, x, y, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }], ...(at === undefined ? {} : { timestamp: at / 1000 }) });
  const box = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  return { p, touch, box };
}

test('TC-FEEL-1 a button gives way under the finger and springs back; leaving it does nothing', async ({ browser }) => {
  const { p, touch, box } = await table(browser);
  const menu = p.t('T-01.menu');
  const rest = await box(menu);
  const [x, y] = [rest.x + rest.w / 2, rest.y + rest.h / 2];
  await touch('touchStart', x, y);
  await expect.poll(async () => (await box(menu)).w, { timeout: 1000 }).toBeLessThan(rest.w * 0.92);
  await touch('touchMove', x - 150, y + 250);
  await touch('touchEnd');
  await expect.poll(async () => (await box(menu)).w).toBeCloseTo(rest.w, 1);
  await expect(p.t('T-05.sheet')).toHaveCount(0);
  expect(p.log.errors).toEqual([]);
});

test('TC-FEEL-2 the menu sheet follows the finger, springs back, can be caught and is flicked away', async ({ browser }) => {
  const { p, touch, box } = await table(browser);
  const sheet = p.t('T-05.sheet');
  const open = async () => {
    await p.t('T-01.menu').tap();
    await expect(sheet).toBeVisible();
    await sleep(500);
    return box(sheet);
  };
  const home = await open();
  const x = 120;
  const y = home.y + 24;
  // One to one downwards.
  await touch('touchStart', x, y);
  for (const dy of [10, 30, 60, 90]) { await touch('touchMove', x, y + dy); await sleep(30); }
  expect((await box(sheet)).y - home.y).toBeCloseTo(90, 0);
  // Upwards it resists: 100 px of finger, clearly less of sheet.
  await touch('touchMove', x, y - 100);
  const up = home.y - (await box(sheet)).y;
  expect(up).toBeGreaterThan(10);
  expect(up).toBeLessThan(70);
  // Held still and let go: back where it was, still open.
  await touch('touchMove', x, y + 70);
  await sleep(200);
  await touch('touchEnd');
  await expect.poll(async () => (await box(sheet)).y).toBeCloseTo(home.y, 0);
  await expect(sheet).toHaveAttribute('data-state', 'open');
  // Caught while it springs back: it stays under the finger.
  await touch('touchStart', x, y);
  await touch('touchMove', x, y + 200);
  await sleep(200);
  await touch('touchMove', x, y + 199);
  await touch('touchEnd');
  await sleep(60);
  const moving = await box(sheet);
  await touch('touchStart', x, moving.y + 20);
  await sleep(150);
  const caught = await box(sheet);
  await sleep(150);
  expect((await box(sheet)).y).toBeCloseTo(caught.y, 0);
  await touch('touchEnd');
  await sleep(700);
  // A short, fast flick closes it, and focus goes back to the menu button.
  const t0 = Date.now();
  await touch('touchStart', x, y, t0);
  for (const [i, dy] of [10, 22, 38, 56, 74, 90].entries()) await touch('touchMove', x, y + dy, t0 + 16 * (i + 1));
  await touch('touchEnd', 0, 0, t0 + 112);
  await expect(sheet).toHaveCount(0);
  await expect(p.t('T-01.menu')).toBeFocused();
  // It opens again in its place.
  expect((await open()).y).toBeCloseTo(home.y, 0);
  expect(p.log.errors).toEqual([]);
  expect(await p.page.evaluate(() => window.__csp)).toEqual([]);
});

test('TC-FEEL-3 the bet slider keeps the place it was taken by, and reaches all-in', async ({ browser }) => {
  const { p, touch, box } = await table(browser);
  await expect(p.t('T-01.raise').or(p.t('T-01.bet'))).toBeVisible({ timeout: 60_000 });
  await p.t('T-01.raise').or(p.t('T-01.bet')).tap();
  const knob = p.page.getByRole('slider');
  const amount = async () => Number(await knob.getAttribute('aria-valuenow'));
  const least = await amount();
  const k = await box(knob);
  const y = k.y + k.h / 2;
  // Taken 10 px right of its middle: nothing jumps.
  await touch('touchStart', k.x + k.w / 2 + 10, y);
  await touch('touchMove', k.x + k.w / 2 + 11, y);
  expect(await amount()).toBe(least);
  await expect.poll(async () => (await box(knob)).w, { timeout: 1000 }).toBeGreaterThan(k.w * 1.1);
  await touch('touchMove', k.x + k.w / 2 + 70, y);
  await expect.poll(amount).toBeGreaterThan(least);
  const at = await box(knob);
  expect(at.x + at.w / 2 - (k.x + k.w / 2)).toBeGreaterThan(50);
  expect(at.x + at.w / 2 - (k.x + k.w / 2)).toBeLessThan(70);
  await touch('touchMove', 389, y);
  await expect.poll(amount).toBe(Number(await knob.getAttribute('aria-valuemax')));
  await touch('touchEnd');
  await expect(p.t('T-01.sizerConfirm')).toContainText(/all-in/i);
  expect(p.log.errors).toEqual([]);
});

test('TC-FEEL-4 reduced motion: a press only dims, a sheet does not move with the finger', async ({ browser }) => {
  const { p, touch, box } = await table(browser, { ...PHONE, reducedMotion: 'reduce' });
  const menu = p.t('T-01.menu');
  const rest = await box(menu);
  await touch('touchStart', rest.x + 22, rest.y + 22);
  await expect.poll(() => menu.evaluate((el) => Number(getComputedStyle(el).opacity)), { timeout: 1000 }).toBeLessThan(0.8);
  expect((await box(menu)).w).toBe(rest.w);
  await touch('touchEnd');
  const sheet = p.t('T-05.sheet');
  await expect(sheet).toBeVisible();
  await sleep(300);
  const home = await box(sheet);
  await touch('touchStart', 120, home.y + 24);
  await touch('touchMove', 120, home.y + 200);
  expect((await box(sheet)).y).toBe(home.y);
  await touch('touchEnd');
  await expect(sheet).toHaveAttribute('data-state', 'open');
});
