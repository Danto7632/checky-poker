// On-device NFRs, release build with its CSP: N10 numbers, N11/E20 share links, N12 long history, import, coaching (R4-L20).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { person, onboard, practice, records, store, saveKey, mockOpenAI, fakeKey } from '../../lib/app.mjs';
import { stats, save } from '../../lib/stats.mjs';

/** Clicks `from` and resolves with the ms until `to` (a CSS selector, or [selector, attribute-less value regex]) is there. */
const timed = (page, from, to, value) => page.evaluate(([f, t, v]) => new Promise((done, fail) => {
  const hit = () => { const e = document.querySelector(t); return e && (!v || new RegExp(v).test(e.value ?? e.textContent)); };
  const el = document.querySelector(f);
  if (!el) return fail(new Error(`no ${f}`));
  const t0 = performance.now();
  const id = setInterval(check, 1);
  const o = new MutationObserver(check);
  function check() { if (hit()) { o.disconnect(); clearInterval(id); done(performance.now() - t0); } }
  o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  setTimeout(() => { o.disconnect(); clearInterval(id); fail(new Error(`timeout ${t}`)); }, 30_000);
  el.click();
  check();
}), [from, to, value]);
const T = (id) => `[data-testid="${id}"]`;
/** Adds rows straight to the hands store (same shape the app writes). */
const addRows = (page, rows) => page.evaluate(async (list) => {
  const db = await new Promise((r) => { const q = indexedDB.open('checky'); q.onsuccess = () => r(q.result); });
  const tx = db.transaction('hands', 'readwrite');
  for (const x of list) tx.objectStore('hands').put(x);
  await new Promise((r, j) => { tx.oncomplete = r; tx.onerror = () => j(tx.error); });
  db.close();
}, rows);

test('N10 N11 E20 numbers and share link on real hands', async ({ browser }) => {
  test.setTimeout(180_000);
  const p = await person(browser);
  await onboard(p, 'Mina');
  await practice(p, { hands: 3, bots: 4 });
  const grid = [], share = [], len = [];
  for (const r of await records(p.page)) {
    const mine = r.actions.filter((a) => a.seat === r.me.seat && !a.type.startsWith('post'));
    for (let k = 0; k < 6; k++) {
      await p.go('/app');
      await p.go(`/history#h=${encodeURIComponent(r.id)}`);
      await expect(p.t('V-02.share')).toBeVisible();
      if (mine.length) {
        // open -> numbers, from the page's own navigation start (cold metrics worker every time)
        await expect(p.t('V-02.calcGridWin')).toBeVisible();
      }
      if (k < 3 && mine.length > 1) for (const a of mine) {
        // another decision -> its numbers (worker warm)
        const row = p.t(`V-02.row${a.i}`);
        if (await row.count()) grid.push(await p.page.evaluate(([sel, g]) => new Promise((done) => {
          const read = () => (document.querySelector(g) && !document.querySelector(`${g.slice(0, -2)}Loading"]`) ? document.querySelector(g).textContent : null);
          const row = document.querySelector(sel);
          const target = row.matches('button,a') ? row : row.querySelector('button,a') ?? row;
          const before = read();
          const t0 = performance.now();
          let last = t0;
          const o = new MutationObserver(() => { if (read() !== null && read() !== before) { last = performance.now(); } });
          o.observe(document.body, { subtree: true, childList: true, characterData: true });
          target.click();
          setTimeout(() => { o.disconnect(); done(last === t0 ? null : last - t0); }, 900);
        }), [T(`V-02.row${a.i}`), T('V-02.calcGrid')]));
      }
      share.push(await timed(p.page, T('V-02.share'), T('SH-01.link'), '^http'));
      len.push((await p.t('SH-01.link').inputValue()).length);
    }
  }
  const g = grid.filter((x) => x !== null);
  save('N10-N11-review', { 'N10 pick a decision -> numbers changed (ms)': stats(g), 'picks where nothing changed (same decision)': grid.length - g.length, 'E20 Share click -> link ready (ms)': stats(share), 'N11 link length (chars)': stats(len) });
  expect(stats(share).p95).toBeLessThanOrEqual(200);
  expect(stats(g).p95).toBeLessThanOrEqual(500);
  expect(Math.max(...len)).toBeLessThanOrEqual(2000);
});

test('N12 10,000 hands: history opens; import of 2,000', async ({ browser }) => {
  test.setTimeout(180_000);
  const p = await person(browser);
  await onboard(p, 'Mina');
  await practice(p, { hands: 2 });
  const rows = await store(p.page, 'hands');
  const [dl] = await Promise.all([p.page.waitForEvent('download'), p.go('/settings#data').then(() => p.t('S-02.export').click())]);
  const file = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  for (let b = 0; b < 5; b++) await addRows(p.page, Array.from({ length: 2000 }, (_, i) => { const n = b * 2000 + i; const x = structuredClone(rows[n % rows.length]); const at = new Date(Date.parse(x.playedAt) - n * 60_000).toISOString(); return { ...x, id: `${x.id}-${n}`, playedAt: at, body: { ...x.body, id: `${x.id}-${n}`, handId: `${x.id}-${n}`, playedAt: at } }; }));
  const list = [];
  await p.go('/app');
  for (let i = 0; i < 20; i++) {
    await expect(p.t('H-01.seeAll')).toBeVisible();
    list.push(await timed(p.page, T('H-01.seeAll'), T('V-01.row0')));
    await p.page.goBack();
  }
  const total = (await store(p.page, 'hands')).length;

  const big = structuredClone(file);
  big.hands = Array.from({ length: 2000 }, (_, i) => { const h = structuredClone(file.hands[i % file.hands.length]); h.id = `${h.id}-c${i}`; h.handId = h.id; h.playedAt = new Date(Date.parse(h.playedAt) + i).toISOString(); return h; });
  const q = await person(browser);
  await onboard(q, 'Other');
  const imp = async (f) => {
    await q.go('/settings#data');
    const buffer = Buffer.from(JSON.stringify(f));
    const t0 = Date.now();
    await q.t('S-02.file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer });
    await expect(q.t('S-02.importResult')).toBeVisible({ timeout: 60_000 });
    const ms = Date.now() - t0;
    await expect(q.t('S-02.importMessage')).toContainText(`imported: ${f.hands.length === 2000 ? '2,000' : f.hands.length}.`);
    return ms;
  };
  const small = await imp(file);
  const large = await imp(big);
  save('N12-history', { 'rows in the store': total, 'N12 link click -> first row on screen (ms)': stats(list), 'import 2 hands (ms)': small, 'import 2,000 hands (ms)': large });
  expect(total).toBeGreaterThanOrEqual(10_000);
});

/** Six seats min-raising in turn until I have 45 decisions, then all-in: the record of coach.bench.test.ts (R4-L20). */
function sixWayWar() {
  const stack = 40_000;
  const actions = [{ i: 0, street: 'PREFLOP', seat: 1, type: 'post_sb', to: 50, added: 50 }, { i: 1, street: 'PREFLOP', seat: 2, type: 'post_bb', to: 100, added: 100 }];
  const bet = [0, 50, 100, 0, 0, 0];
  let to = 100, seat = 3, mine = 0;
  while (mine < 45) {
    to += 100;
    actions.push({ i: actions.length, street: 'PREFLOP', seat, type: 'raise', to, added: to - bet[seat] });
    bet[seat] = to;
    if (seat === 0) mine += 1;
    seat = (seat + 1) % 6;
  }
  for (let k = 0; k < 6; k++) { actions.push({ i: actions.length, street: 'PREFLOP', seat, type: 'allin', to: stack, added: stack - bet[seat] }); seat = (seat + 1) % 6; }
  const holes = [['Qc', 'Qh'], ['Ad', 'Kd'], ['9s', '9h'], ['Jc', 'Tc'], ['7d', '6d'], ['5s', '4s']];
  return {
    id: 'qa-coach-worst', handId: 'qa-coach-worst', mode: 'practice',
    table: { seatCount: 6, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 1, bbSeat: 2 },
    seats: holes.map((_, s) => (s === 0 ? { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: stack } : { seat: s, kind: 'bot', name: `House ${s}`, bot: { engine: 'rule', provider: null, model: null, label: `House ${s}`, style: 'aggressive' }, startStack: stack })),
    me: { seat: 0, holeCards: holes[0] }, actions, board: ['3h', '8c', 'Ts', '4d', '2s'],
    showdown: holes.map((cards, s) => ({ seat: s, cards, rank: s === 0 || s === 2 || s === 3 ? 'pair' : 'high_card' })),
    pots: [{ kind: 'main', amount: 6 * stack, eligible: [0, 1, 2, 3, 4, 5], winners: [0], shares: [6 * stack] }],
    returned: [], endStacks: holes.map((_, s) => ({ seat: s, stack: s === 0 ? 6 * stack : 0 })), botReveals: [], botChat: [], coaching: null, shared: null,
  };
}

test('R4-L20 coaching: longest main-thread task, usual hand and worst hand', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const asked = await mockOpenAI(p, (kind) => (kind === 'coach' ? { status: 500 } : null)); // failing keeps the button for the next run
  await expect(await saveKey(p, 'openai', fakeKey())).toContainText('Connected');
  await practice(p, { hands: 1 });
  const [row] = await store(p.page, 'hands');
  const war = { ...row.body, ...sixWayWar() };
  await addRows(p.page, [{ ...row, id: war.id, body: war }]);
  const cdp = await p.context.newCDPSession(p.page);
  const measure = async (id, runs, slow) => {
    const out = [];
    for (let i = 0; i < runs; i++) {
      await p.go('/app');
      await p.go(`/history#h=${encodeURIComponent(id)}`);
      await expect(p.t('V-02.calcGridWin')).toBeVisible();
      await p.page.waitForTimeout(500);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
      const n = asked.length;
      await p.page.evaluate(() => { window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] }); });
      await p.t('V-02.coachCta').click();
      await expect.poll(() => asked.length, { timeout: 60_000 }).toBeGreaterThan(n);
      await p.page.waitForTimeout(300);
      out.push(Math.max(0, ...(await p.page.evaluate(() => window.__long))));
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
    return stats(out);
  };
  const usual = await measure(row.id, 5, 1);
  const worst = await measure(war.id, 5, 1);
  const worstSlow = await measure(war.id, 2, 4);
  const sent = JSON.parse(JSON.parse(asked.at(-1).body).messages.at(-1).content).decisions.length;
  save('R4L20-coach', { 'usual practice hand: longest task (ms, 0 = none over 50)': usual, 'worst hand: longest task (ms)': worst, 'worst hand, CPU slowed 4x (ms)': worstSlow, 'decisions in the worst request': sent });
  expect(sent).toBe(40);
});
