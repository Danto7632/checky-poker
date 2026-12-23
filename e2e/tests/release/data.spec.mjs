// Review, sharing, export / import / delete. US32, US35-41; SC7, SC10, SC12.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { person, onboard, practice, records, dump, shareLink, decodeLink, lastFrame, plate, saveKey, mockOpenAI, fakeKey, store } from '../../lib/app.mjs';

const importFile = async (p, text) => {
  await p.t('S-02.file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(p.t('S-02.importResult')).toBeVisible();
  const message = await p.t('S-02.importMessage').innerText();
  const unchanged = await p.t('S-02.importUnchanged').isVisible();
  await p.t('S-02.importClose').click();
  await expect(p.t('S-02.importResult')).toHaveCount(0);
  return { message, unchanged };
};

test('TC-SHARE-1 a link alone replays the hand in a new browser, with nothing but static files', async ({ browser }) => {
  const a = await person(browser);
  await onboard(a, 'Minaxyz');
  await practice(a, { hands: 2 });
  const recs = await records(a.page);
  for (const r of recs) {
    const url = await shareLink(a, r.id);
    expect(url.length).toBeLessThanOrEqual(2000);
    const payload = decodeLink(url);
    expect(JSON.stringify(payload)).not.toContain('Minaxyz');
    expect(url).not.toContain('Minaxyz');
    expect(payload[7]).toBe(r.me.holeCards.join(''));
    const b = await person(browser);
    await b.page.goto(url);
    await b.t('G-01.ctaAdult').click();
    // US39 AC1 says notice -> replay; the app also asks a first-time visitor for a nickname (qa-summary D-QA-1).
    await b.t('P-01.nickname').fill('Viewer');
    await b.t('P-01.continue').click();
    await expect(b.t('SH-02.badge')).toBeVisible();
    const shown = await lastFrame(b, 'SH-02');
    expect(shown.stacks.slice().sort()).toEqual(r.endStacks.map((s) => plate(s.stack)).sort());
    await a.go('/app');
    await a.go(`/history#h=${encodeURIComponent(r.id)}`);
    expect(await lastFrame(a, 'V-02')).toEqual(shown);
    await expect(b.t('SH-02.endCta')).toBeVisible();
    await expect(b.t('SH-02.friends')).toBeVisible();
    await expect(b.t('SH-02.practice')).toBeVisible();
    expect(b.log.ws).toEqual([]);
    expect(b.foreign()).toEqual([]);
    expect(b.log.requests.some((q) => q.url.includes(url.split('#')[1].slice(0, 40)))).toBe(false);
    await b.t('SH-02.save').click();
    await expect.poll(async () => (await store(b.page, 'hands').catch(() => [])).length).toBe(1);
    expect((await records(b.page))[0].mode).toBe('shared');
    await b.close();
  }
});

test('TC-SHARE-2 damaged and newer links say so and store nothing', async ({ browser }) => {
  const demo = readFileSync(new URL('../../node_modules/.artifacts/release/demo/en.txt', import.meta.url), 'utf8').trim();
  const p = await person(browser);
  await onboard(p, 'Mina');
  const cases = { cut: demo.slice(0, Math.floor(demo.length / 2)), flipped: demo.slice(0, 40) + (demo[40] === 'A' ? 'B' : 'A') + demo.slice(41), empty: '', junk: '1.%%%', newer: `9${demo.slice(1)}` };
  const seen = {};
  for (const [k, v] of Object.entries(cases)) {
    await p.go('/app');
    await p.go(`/replay#${v}`);
    const card = p.page.locator('[data-testid^="SH-03."]').first();
    await expect(card, k).toBeVisible();
    await expect(p.t('SH-03.home'), k).toBeVisible();
    seen[k] = await card.getAttribute('data-testid');
  }
  expect(seen).toEqual({ cut: 'SH-03.corrupt', flipped: 'SH-03.corrupt', empty: 'SH-03.corrupt', junk: 'SH-03.corrupt', newer: 'SH-03.newer' });
  expect(await store(p.page, 'hands')).toEqual([]);
  expect(p.log.errors).toEqual([]);
});

test('TC-DATA-1 export, delete all, import: same hands; again = no duplicates; bad files change nothing', async ({ browser }) => {
  const KEY = fakeKey();
  const p = await person(browser);
  await onboard(p, 'Mina');
  await mockOpenAI(p);
  await expect(await saveKey(p, 'openai', KEY)).toContainText('Connected');
  await practice(p, { hands: 3 });
  await p.go('/history');
  await p.t('V-01.row0Fav').click();
  await expect.poll(async () => (await store(p.page, 'hands')).filter((h) => h.fav === 1).length).toBe(1);
  await p.go('/settings#data');
  const before = await dump(p.page);
  expect(before.stores.hands.filter((h) => h.fav === 1)).toHaveLength(1);
  const [dl] = await Promise.all([p.page.waitForEvent('download'), p.t('S-02.export').click()]);
  expect(dl.suggestedFilename()).toMatch(/^checky-poker-export-\d{8}\.json$/);
  const text = readFileSync(await dl.path(), 'utf8');
  expect(JSON.parse(text).formatVersion).toBe(1);
  const secret = before.stores.device?.[0]?.secret?.bytes;
  for (const bad of [KEY, 'sk-TEST', 'cp.byok', ...(secret ? [secret, Buffer.from(secret, 'hex').toString('base64url')] : [])]) expect(text).not.toContain(bad);

  await p.t('S-02.wipe').click();
  await p.t('S-02.wipeConfirm').click();
  await expect(p.t('G-01.ctaAdult')).toBeVisible();
  const wiped = await dump(p.page);
  expect(JSON.stringify(wiped)).not.toContain(KEY);
  const { meta: _schema, ...userStores } = wiped.stores; // meta = the empty database's own version row
  expect(Object.values(userStores).flat()).toEqual([]);
  expect(Object.keys(wiped.local).filter((k) => k.startsWith('cp.'))).toEqual([]);

  await p.t('G-01.ctaAdult').click();
  await p.t('P-01.nickname').fill('Temp');
  await p.t('P-01.continue').click();
  await expect(p.t('H-01.practice')).toBeVisible();
  await p.go('/settings#data');
  expect((await importFile(p, text)).message).toMatch(/imported: 3\..*skipped: 0/);
  const after = await dump(p.page);
  expect(after.stores.hands).toEqual(before.stores.hands);
  expect((await importFile(p, text)).message).toMatch(/imported: 0\..*skipped: 3/);

  const mut = (f) => { const j = JSON.parse(text); f(j); return JSON.stringify(j); };
  const bad = {
    empty: '', notJson: 'not json {', cut: text.slice(0, text.length * 0.6 | 0),
    format: mut((j) => { j.format = 'other'; }), newer: mut((j) => { j.formatVersion = 2; }),
    lastCorrupt: mut((j) => { j.hands[2].actions = 'x'; }), extraField: mut((j) => { j.hands[0].extra = 1; }),
    proto: text.replace('"hands":[{', '"hands":[{"__proto__":{"polluted":1},'),
  };
  const stable = await dump(p.page);
  for (const [k, v] of Object.entries(bad)) {
    const r = await importFile(p, v);
    expect(r.unchanged, k).toBe(true);
    expect(r.message.length, k).toBeGreaterThan(10);
    expect(await dump(p.page), k).toEqual(stable);
  }
  expect(await p.page.evaluate(() => ({}).polluted)).toBeUndefined();
});
