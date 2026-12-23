// NFR N1-N8 over real WebRTC on this machine, loopback relay (a lower bound for signalling; public relays are not used).
import { test, expect, chromium } from '@playwright/test';
import { person, onboard, openRoom, join, addBot, start, records, store, tap, views, act, sleep, HOOKS, E2E, tid } from '../../lib/app.mjs';
import { stats, save } from '../../lib/stats.mjs';

const make = async (browser, name, hooks = HOOKS) => { const p = await person(browser, { base: E2E, hooks }); await onboard(p, name); return p; };
// The same clock for every page of this machine.
const NOW = '(performance.timeOrigin + performance.now())';

test('N1 open the link -> seated, first visit (notice and nickname answered at once)', async ({ browser }) => {
  const ms = [];
  for (let r = 0; r < 4; r++) {
    const h = await make(browser, 'Mina');
    const { link } = await openRoom(h);
    for (let i = 0; i < 5; i++) {
      const g = await person(browser, { base: E2E, hooks: HOOKS });
      const t0 = Date.now();
      await onboard(g, `G${i}`, link);
      await g.t('P-01.continue').click();
      await expect(g.t('T-01.felt').or(g.t('P-01.takeSeat')).first()).toBeVisible({ timeout: 20_000 });
      if (await g.t('P-01.takeSeat').isVisible()) await g.t('P-01.takeSeat').click();
      await expect(g.t('T-01.felt')).toBeVisible({ timeout: 20_000 });
      ms.push(Date.now() - t0);
    }
    for (const c of browser.contexts()) await c.close();
  }
  const s = stats(ms);
  save('N1-seat', { 'open link -> table (ms)': s });
  expect(s.p50).toBeLessThanOrEqual(10_000);
});

test('N2 N3 action -> every screen; hand end -> bot reveal', async ({ browser }) => {
  test.setTimeout(150_000);
  const [h, g1, g2] = await Promise.all(['Mina', 'Kenji', 'Ryo'].map((n) => make(browser, n)));
  const { link } = await openRoom(h);
  await join(g1, link);
  await join(g2, link);
  await addBot(h, 'house');
  const all = [h, g1, g2];
  for (const p of all) await p.page.evaluate((now) => {
    const T = () => eval(now);
    const w = (window.__m = { clicks: [], seats: [], reveal: [] });
    let key = '', shown = false;
    const tick = () => {
      const k = [...document.querySelectorAll('[data-testid^="T-01.seat"]')].filter((e) => /T-01\.seat\d/.test(e.dataset.testid)).map((e) => e.textContent).join('|');
      if (k !== key) { key = k; requestAnimationFrame(() => w.seats.push(T())); } // the frame that paints the change
      const r = !!document.querySelector('[data-testid="T-02.revealPanel"]');
      if (r && !shown) requestAnimationFrame(() => w.reveal.push(T()));
      shown = r;
    };
    new MutationObserver(tick).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-testid]'); if (/T-01\.(fold|check|call)$/.test(b?.dataset.testid ?? '')) w.clicks.push(T()); }, true);
  }, NOW);
  await start(h);
  const end = Date.now() + 100_000;
  while (Date.now() < end) {
    for (const p of all) if (await act(p.page)) await sleep(350); // one action at a time, screens quiet in between
    if ((await store(h.page, 'hands')).length >= 5) break;
    await sleep(50);
  }
  const m = await Promise.all(all.map((p) => p.page.evaluate(() => window.__m)));
  const clicks = m.flatMap((x, who) => x.clicks.map((t) => ({ t, who })));
  const next = clicks.map((c) => m.map((x) => x.seats.find((t) => t >= c.t) - c.t));
  const usable = next.filter((r) => r.every((d) => Number.isFinite(d)));
  // hand end = the first view carrying a result reached this device
  const reveal = [];
  for (const [i, p] of all.entries()) {
    const seen = new Set();
    for (const { atMs, view } of views(await tap(p))) if (view.result && !seen.has(view.result.handId)) { seen.add(view.result.handId); const r = m[i].reveal.find((t) => t >= atMs - 5); if (r && r - atMs < 7000) reveal.push(r - atMs); }
  }
  const s2 = stats(usable.map((r) => Math.max(...r)));
  const s3 = stats(reveal);
  save('N2-N3-table', { 'click -> slowest of 3 screens (ms)': s2, 'click -> own screen (ms)': stats(usable.map((r, i) => r[clicks[i].who])), 'clicks without a change on some screen': next.length - usable.length, 'result received -> reveal panel painted (ms)': s3 });
  expect(usable.length).toBeGreaterThan(20);
  expect(s2.max).toBeLessThanOrEqual(1000);
  expect(s3.max).toBeLessThanOrEqual(2000);
});

test('N4 N5 host frozen or killed -> notice; guest reload -> own cards back', async ({ browser }) => {
  test.setTimeout(150_000);
  const args = test.info().project.use.launchOptions.args;
  const frozen = [], resumed = [], killed = [], reload = [];
  for (let r = 0; r < 3; r++) {
    const own = await chromium.launch({ channel: 'chromium', args }); // the host in its own browser process
    const h = await make(own, 'Mina');
    const g = await make(browser, 'Kenji');
    const { link } = await openRoom(h, { turn: 60 });
    await join(g, link);
    await start(h);
    await expect(g.t('T-01.holeCards')).toBeVisible();
    const cards = async () => views(await tap(g)).at(-1).view.me.holeCards.join();
    const before = await cards();
    for (let k = 0; k < 2; k++) {
      const t = Date.now();
      await g.page.reload();
      await expect(g.t('T-01.holeCards')).toBeVisible({ timeout: 20_000 });
      reload.push(Date.now() - t);
      expect(await cards()).toBe(before);
    }
    // frozen: the host's page stops answering for 8 s, then goes on (US15 AC1, AC2)
    const t0 = Date.now();
    const thaw = h.page.evaluate(() => { const e = Date.now() + 8000; while (Date.now() < e); });
    await expect(g.t('R-06.card')).toBeVisible({ timeout: 10_000 });
    frozen.push(Date.now() - t0);
    await thaw;
    const t1 = Date.now();
    await expect(g.t('R-06.card')).toHaveCount(0, { timeout: 15_000 });
    resumed.push(Date.now() - t1);
    expect(await cards()).toBe(before);
    // killed: the whole host browser process is gone
    const pid = (await (await own.newBrowserCDPSession()).send('SystemInfo.getProcessInfo')).processInfo.find((x) => x.type === 'browser').id;
    const t2 = Date.now();
    process.kill(pid, 'SIGKILL');
    await expect(g.t('R-06.card')).toBeVisible({ timeout: 10_000 });
    killed.push(Date.now() - t2);
    await g.close();
  }
  const out = { 'N4 host frozen -> notice (ms)': stats(frozen), 'host back -> notice gone (ms)': stats(resumed), 'N4 host killed -> notice (ms)': stats(killed), 'N5 reload -> own cards (ms)': stats(reload) };
  save('N4-N5-recovery', out);
  expect(Math.max(...frozen, ...killed)).toBeLessThanOrEqual(5000);
  expect(Math.max(...reload)).toBeLessThanOrEqual(10_000);
});

test('N7 N8 house bot pace; a silent AI bot is replaced after 10 s', async ({ browser }) => {
  test.setTimeout(150_000);
  const p = await make(browser, 'Mina');
  const turns = async (q) => { // how long each bot turn stayed on screen, from this device's views
    const out = [];
    let open = null;
    for (const { atMs, view: v } of views(await tap(q))) {
      if (!v.hand) continue;
      const bot = v.hand.toAct !== null && v.seats[v.hand.toAct].occupant?.kind === 'bot' ? `${v.hand.handId}:${v.hand.turnSeq}` : null;
      if (open && open.key !== bot) { out.push(atMs - open.at); open = null; }
      if (bot && !open) open = { key: bot, at: atMs };
    }
    return out;
  };
  await p.go('/practice');
  await p.t('PR-01.bots5').click();
  await p.t('PR-01.turnNone').click();
  await p.t('PR-01.dealIn').click();
  const end = Date.now() + 45_000;
  while (Date.now() < end) { await act(p.page, 'fold'); await sleep(100); }
  const house = stats(await turns(p));

  const q = await make(browser, 'Mina', { ...HOOKS, llm: { delayMs: 60_000 } });
  await q.page.evaluate(() => sessionStorage.length);
  await q.context.route('https://api.openai.com/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { choices: [{ message: { content: 'ok' } }] } }));
  await q.go('/settings#keys');
  await q.t('K-01.keyOpenai').fill('sk-TEST-0123456789abcdef');
  await q.t('K-01.saveTestOpenai').click();
  await expect(q.t('K-01.statusOpenai')).toContainText('Connected');
  await q.go('/practice');
  await q.t('PR-01.kindAi').click();
  await q.t('PR-01.bots1').click();
  await q.t('PR-01.turnNone').click();
  await q.t('PR-01.dealIn').click();
  const stop = Date.now() + 35_000;
  while (Date.now() < stop && (await store(q.page, 'hands')).length < 1) { await act(q.page); await sleep(100); }
  const slow = (await turns(q));
  save('N7-N8-bots', { 'N7 house bot turn on screen (ms)': house, 'N8 silent AI bot turn (ms)': stats(slow) });
  const recs = await records(q.page);
  for (const d of recs.flatMap((r) => r.botReveals).flatMap((b) => b.decisions)) expect(d.fallback).toBe(true);
  expect(slow.length).toBeGreaterThan(0);
  expect(Math.max(...slow)).toBeLessThanOrEqual(11_600); // 10 s deadline + at most 1.5 s of shown thinking
  expect(house.n).toBeGreaterThan(10);
});
