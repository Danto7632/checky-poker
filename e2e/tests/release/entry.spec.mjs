// Release build with its real CSP: notice, nickname, language, landing, links. US1, US2, US42, US43, US45, US46.
import { test, expect } from '@playwright/test';
import { person, onboard, RELEASE, dump, sleep, tid } from '../../lib/app.mjs';
import { readFileSync } from 'node:fs';

const DEMO = readFileSync(new URL('../../node_modules/.artifacts/release/demo/en.txt', import.meta.url), 'utf8').trim();

test('TC-GATE-1 no app route shows a game before the notice is accepted', async ({ browser }) => {
  const p = await person(browser);
  for (const r of ['/app', '/practice', '/host', '/join#K7M2Q9XRT4', '/arena', '/history', '/settings', '/help/connect', `/replay#${DEMO}`]) {
    await p.go('/legal/terms'); // leave the app so a hash-only change still reloads it
    await p.go(r);
    await expect(p.t('G-01.ctaAdult'), r).toBeVisible();
    await expect(p.t('G-01.items').locator('li'), r).toHaveCount(5);
    await expect(p.page.locator(`${tid('T-01.felt')}, ${tid('V-02.stage')}`), r).toHaveCount(0);
  }
  expect(p.log.ws).toEqual([]);
  expect(p.foreign()).toEqual([]);
});

test('TC-GATE-2 "I do not meet the age" blocks, stores nothing, asks again after reload', async ({ browser }) => {
  const p = await person(browser);
  await p.go('/app');
  await p.t('G-01.ctaMinor').click();
  await expect(p.t('G-02.card')).toBeVisible();
  expect((await dump(p.page)).local['cp.consent.v1']).toBeUndefined();
  await p.page.reload();
  await expect(p.t('G-01.ctaAdult')).toBeVisible();
});

test('TC-GATE-3 accepted once; an older notice version asks again', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const consent = JSON.parse((await dump(p.page)).local['cp.consent.v1']);
  expect(consent.version).toBe(2);
  await p.go('/app');
  await expect(p.t('H-01.practice')).toBeVisible();
  await expect(p.t('G-01.ctaAdult')).toHaveCount(0);
  await p.page.evaluate((c) => localStorage.setItem('cp.consent.v1', JSON.stringify({ ...c, version: 1 })), consent);
  await p.go('/app');
  await expect(p.t('G-01.ctaAdult')).toBeVisible();
});

test('TC-NICK-1 nickname 1-16 characters, one field only', async ({ browser }) => {
  const p = await person(browser);
  await p.go('/app');
  await p.t('G-01.ctaAdult').click();
  await expect(p.page.locator('input')).toHaveCount(1);
  const go = p.t('P-01.continue');
  const usable = async () => (await go.isEnabled()) && (await go.getAttribute('aria-disabled')) !== 'true';
  const seen = {};
  for (const [k, v] of Object.entries({ empty: '', spaces: '   ', one: 'a', sixteen: 'x'.repeat(16), seventeen: 'x'.repeat(17), emoji16: '\u{1F0A1}'.repeat(16) })) {
    await p.t('P-01.nickname').fill(v);
    seen[k] = await usable();
  }
  expect(seen).toEqual({ empty: false, spaces: false, one: true, sixteen: true, seventeen: false, emoji16: true });
  await p.t('P-01.nickname').fill('<img src=x>');
  await go.click();
  await expect(p.t('H-01.practice')).toBeVisible();
  expect(await p.page.locator('img[src="x"]').count()).toBe(0);
  expect(p.foreign()).toEqual([]);
});

for (const [locale, lang] of [['ja-JP', 'ja'], ['ko-KR', 'en'], ['fr-FR', 'en'], ['en-US', 'en']]) {
  test(`TC-LANG-1 browser language ${locale} opens the app in ${lang}`, async ({ browser }) => {
    const p = await person(browser, { locale });
    await p.go('/app');
    await expect(p.t('G-01.ctaAdult')).toBeVisible();
    await expect(p.page.locator('html')).toHaveAttribute('lang', lang);
  });
}

for (const [path, lang] of [['/', 'en'], ['/ja/', 'ja']]) {
  test(`TC-LAND-1 landing ${lang}: demo plays, links, hreflang, only static requests`, async ({ browser }) => {
    const p = await person(browser);
    await p.go(path);
    await expect(p.page.locator('html')).toHaveAttribute('lang', lang);
    await expect(p.page.locator('h1')).toBeVisible();
    await expect.poll(() => p.page.locator(tid('L-01.demoLive')).getAttribute('data-frame').then(Number), { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
    const alternates = await p.page.locator('link[rel=alternate][hreflang]').evaluateAll((l) => l.map((e) => e.hreflang).sort());
    expect(alternates).toEqual(['en', 'ja', 'x-default']);
    const out = await p.page.locator('a[href^="http"]').evaluateAll((l) => [...new Set(l.map((a) => new URL(a.href).host))].filter((h) => h !== location.host));
    expect(out).toEqual(['github.com']);
    expect(p.foreign()).toEqual([]);
    expect(await p.page.evaluate(() => window.__csp)).toEqual([]);
  });
  test(`TC-LAND-2 landing ${lang} reads without JavaScript and does not autoplay with reduced motion`, async ({ browser }) => {
    const off = await person(browser, { javaScriptEnabled: false });
    await off.go(path);
    expect((await off.page.locator('main').innerText()).length).toBeGreaterThan(400);
    await expect(off.page.locator('a[href="/practice"], a[href^="/practice"]').first()).toBeVisible();
    const calm = await person(browser, { reducedMotion: 'reduce' });
    await calm.go(path);
    await expect(calm.t('L-01.demoToggle')).toBeVisible({ timeout: 20_000 });
    await sleep(4000); // without the setting the demo is past frame 3 by now (TC-LAND-1)
    expect(Number((await calm.t('L-01.demoLive').count()) ? await calm.t('L-01.demoLive').getAttribute('data-frame') : 0)).toBe(0);
    await calm.t('L-01.demoToggle').click();
    await expect.poll(() => calm.t('L-01.demoLive').getAttribute('data-frame', { timeout: 2000 }).then(Number, () => 0)).toBeGreaterThan(0);
  });
}

test('TC-ERR-1 unknown path is a 404 page; bad codes never start a connection', async ({ browser }) => {
  const p = await person(browser);
  expect((await p.go('/nope')).status()).toBe(404);
  await onboard(p, 'Mina');
  for (const bad of ['K7M2Q', 'K7M2Q-9XRT0', 'K7M2Q-9XRTI']) {
    await p.t('H-01.code').fill(bad);
    await p.t('H-01.codeJoin').click();
    await expect(p.t('H-01.codeError'), bad).toBeVisible();
  }
  expect(p.log.ws).toEqual([]);
  expect(new URL(p.page.url()).pathname).toBe('/app');
});

test('TC-NET-1 a friend room on the release build only tries hosts named in its CSP', async ({ browser }) => {
  const p = await person(browser);
  await p.context.addInitScript(() => {
    window.__ice = [];
    const Real = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Real { constructor(c) { window.__ice.push(...(c?.iceServers ?? []).flatMap((s) => s.urls)); super({ ...c, iceServers: [] }); } };
  });
  const csp = (await (await fetch(`${RELEASE}/app`)).headers.get('content-security-policy')).match(/connect-src ([^;]+)/)[1].split(' ');
  await onboard(p, 'Mina');
  await p.t('H-01.friends').click();
  await p.t('R-01.open').click();
  await expect.poll(() => p.log.ws.length, { timeout: 20_000 }).toBeGreaterThan(3);
  await sleep(3000);
  expect([...new Set(p.log.ws.map((u) => new URL(u).origin))].filter((o) => !csp.includes(o))).toEqual([]);
  const api = p.foreign();
  expect(api.every((r) => r.endsWith('/api/turn')), String(api)).toBe(true);
  expect((await p.page.evaluate(() => window.__ice)).filter((u) => !/^(stun|turns?):(stun|turn)\.cloudflare\.com|^stun:stun\.l\.google\.com/.test(u))).toEqual([]);
});
