// Practice and arena without a key or a network. US3, US18, US20, US31-33, US45, US47; SC3, SC5, SC11.
import { test, expect } from '@playwright/test';
import { person, onboard, practice, play, records, store, sleep, tid, shareLink, act } from '../../lib/app.mjs';

const total = (r) => [r.seats.reduce((a, s) => a + s.startStack, 0), r.endStacks.reduce((a, s) => a + s.stack, 0)];

test('TC-PRAC-1 no key, network cut after load: hands play, chips add up, history and numbers work', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  // two clicks from home with the defaults (US18 AC1)
  await p.t('H-01.practice').click();
  await expect(p.t('PR-01.dealIn')).toBeVisible();
  await p.t('PR-01.turnNone').click();
  await p.t('PR-01.dealIn').click();
  await expect(p.t('T-01.holeCards')).toBeVisible();
  await p.context.setOffline(true);
  const mark = p.log.requests.length;
  await play([p], async () => (await store(p.page, 'hands')).length >= 3);
  expect(p.log.requests.slice(mark).map((r) => r.url)).toEqual([]);
  // the numbers show on my turn only, and with no clock my turn waits (some hands end before it reaches me)
  await expect(p.t('T-01.liveOdds')).toHaveCount(1, { timeout: 60_000 });
  const recs = await records(p.page);
  for (const r of recs) {
    const [a, b] = total(r);
    expect(b).toBe(a);
    expect(r.mode).toBe('practice');
  }
  expect(new Set(recs.map((r) => r.me.holeCards.join())).size).toBe(recs.length);
  await p.context.setOffline(false);
  // History, then the numbers behind a decision, still without a key
  await p.go('/history');
  await expect(p.page.locator('[data-testid^="V-01.row"][data-hand-id]')).toHaveCount(recs.length);
  const mine = recs.find((r) => r.actions.some((x) => x.seat === r.me.seat && !x.type.startsWith('post')));
  await p.go(`/history#h=${encodeURIComponent(mine.id)}`);
  await expect(p.t('V-02.calcGridWin')).toBeVisible();
  await expect(p.t('V-02.calcGrid')).toContainText('%');
  await expect(p.t('V-02.coachNoKey')).toBeVisible();
  const words = await p.page.locator('body').innerText();
  expect(words).not.toMatch(/GTO|[$₩¥€£]\s?\d/);
  expect(p.foreign()).toEqual([]);
  expect(p.log.errors).toEqual([]);
  expect(await p.page.evaluate(() => window.__csp)).toEqual([]);
});

test('TC-PRAC-2 out of chips: refill is offered, free, and gives the starting stack', async ({ browser }) => {
  test.setTimeout(240_000);
  // Going broke takes luck and the release build has no seed, so four tables shove until one of them is out.
  const tables = await Promise.all([1, 2, 3, 4].map(async () => {
    const q = await person(browser);
    await onboard(q, 'Mina');
    await q.go('/practice');
    await q.t('PR-01.bots5').click();
    await q.t('PR-01.turnNone').click();
    await q.t('PR-01.dealIn').click();
    await expect(q.t('T-01.felt')).toBeVisible();
    return q;
  }));
  let p;
  await play(tables, async () => { for (const q of tables) if (await q.t('T-06.refill').isVisible()) p = q; return p; }, { style: 'shove', ms: 150_000 });
  await p.t('T-06.refill').click();
  await expect(p.t('T-06.done').or(p.t('T-01.holeCards')).first()).toBeVisible();
  await expect.poll(async () => { await act(p.page, 'fold'); const r = (await records(p.page)).sort((a, b) => b.no - a.no)[0]; return r.seats.find((s) => s.kind === 'me')?.startStack; }, { timeout: 60_000 }).toBe(10_000);
  expect(p.foreign()).toEqual([]);
});

test('TC-ARENA-1 bots only: every hand open, no seat or invite, nothing leaves, hand is shareable', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  await p.t('H-01.arena').click();
  await p.t('A-01.count3').click();
  await expect(p.t('A-01.start')).not.toHaveAttribute('aria-busy', 'true'); // still loading: the click would be swallowed
  await p.t('A-01.start').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  await expect(p.page.locator('[data-testid^="T-01.seatCards"] [role=img][aria-label*=" of "]')).toHaveCount(6);
  await expect(p.page.locator(`${tid('R-02.link')}, ${tid('R-02.code')}, [data-testid^="T-01.addSeat"], ${tid('T-01.fold')}, ${tid('T-01.check')}`)).toHaveCount(0);
  await expect(p.t('A-02.thoughtFeed')).toBeVisible();
  await expect.poll(async () => (await store(p.page, 'hands')).length, { timeout: 90_000 }).toBeGreaterThanOrEqual(1);
  const [r] = await records(p.page);
  expect(r.mode).toBe('arena');
  expect(r.seats.every((s) => s.kind === 'bot')).toBe(true);
  expect(r.botReveals).toHaveLength(3);
  const [a, b] = total(r);
  expect(b).toBe(a);
  expect((await shareLink(p, r.id)).length).toBeLessThanOrEqual(2000);
  expect(p.log.ws).toEqual([]);
  expect(p.foreign()).toEqual([]);
});

test('TC-ARENA-2 six bots: no win chance on the pot, the board or the result, none cut off (phone and desktop)', async ({ browser }) => {
  const sizes = [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 1366, height: 657 }];
  const watch = async (viewport) => {
    const p = await person(browser);
    await p.page.setViewportSize(viewport);
    await onboard(p, 'Mina');
    await p.t('H-01.arena').click();
    await p.t('A-01.count6').click();
    await expect(p.t('A-01.start')).not.toHaveAttribute('aria-busy', 'true');
    await p.t('A-01.start').click();
    await expect(p.t('T-01.felt')).toBeVisible();
    // Bets, folds and results come and go, so look at every animation frame of about two hands.
    await p.page.evaluate(() => {
      const w = (window.__odds = { seen: 0, results: 0, bad: [] });
      const all = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const look = () => {
        const column = all('[data-testid="T-01.scroll"]')[0];
        const others = all('[data-testid="T-01.pot"], [data-testid="T-01.win"] p, [data-testid="T-01.board"], [data-testid="T-02.result"]');
        w.results += document.querySelector('[data-testid="T-02.result"]') ? 1 : 0;
        for (const o of all('[data-testid^="A-02.odds"]:not([data-testid^="A-02.oddsValue"])')) {
          w.seen += 1;
          if (o.bottom > column.bottom + 1) w.bad.push(`cut off by ${Math.round(o.bottom - column.bottom)}`);
          for (const x of others) if (Math.min(o.right, x.right) - Math.max(o.left, x.left) >= 1 && Math.min(o.bottom, x.bottom) - Math.max(o.top, x.top) >= 1) w.bad.push('overlap');
        }
        requestAnimationFrame(look);
      };
      look();
    });
    await expect.poll(async () => (await store(p.page, 'hands')).length, { timeout: 90_000 }).toBeGreaterThanOrEqual(2);
    const seen = await p.page.evaluate(() => window.__odds);
    expect(seen.seen).toBeGreaterThan(0);
    expect(seen.results).toBeGreaterThan(0);
    expect([...new Set(seen.bad)], `${viewport.width}x${viewport.height}`).toEqual([]);
  };
  await Promise.all(sizes.map(watch));
});

test('TC-ARENA-3 two bots in a low window: the top seat keeps its marks in its plate, off the winner, and nothing is said about people', async ({ browser }) => {
  const p = await person(browser);
  await p.page.setViewportSize({ width: 1366, height: 657 });
  await onboard(p, 'Mina');
  await p.t('H-01.arena').click();
  await p.t('A-01.count2').click();
  await expect(p.t('A-01.start')).not.toHaveAttribute('aria-busy', 'true');
  await p.t('A-01.start').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  // Two house bots rarely get to a showdown, whose second line is what a hanging tag would touch, so the rule itself is
  // checked: no mark of the top seat, "+100" or "Folded", reaches below its block.
  await p.page.evaluate(() => {
    const w = (window.__top = { won: 0, open: 0, bad: [] });
    const box = (s) => document.querySelector(s)?.getBoundingClientRect() ?? null;
    const look = () => {
      const mark = document.querySelector('[data-testid="T-01.mark1"]');
      const seat = box('[data-testid="T-01.seat1"]');
      if (mark !== null) {
        if (mark.dataset.mark === 'won') w.won += 1;
        if (mark.getBoundingClientRect().bottom > seat.bottom + 1) w.bad.push(`${mark.dataset.mark} hangs under the plate`);
      }
      for (const x of document.querySelectorAll('[data-testid="T-01.win"] p')) if (x.getBoundingClientRect().top < seat.bottom) w.bad.push('the winner touches the top seat');
      const result = document.querySelector('[data-testid="T-02.result"]')?.textContent ?? null;
      if (result !== null && !document.querySelector('[data-testid="T-01.win"] p + p')) w.open += 1; // won without a showdown
      if (/people/i.test(result ?? '')) w.bad.push('people');
      requestAnimationFrame(look);
    };
    look();
  });
  await expect.poll(() => p.page.evaluate(() => window.__top.won > 0 && window.__top.open > 0), { timeout: 100_000 }).toBe(true);
  expect([...new Set(await p.page.evaluate(() => window.__top.bad))]).toEqual([]);
});

test('TC-SCOPE-1 no sign-up, store, purchase or ranking entry on any screen', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  for (const r of ['/app', '/practice', '/arena', '/history', '/settings', '/help/connect']) {
    await p.go(r);
    await sleep(500);
    const t = await p.page.locator('body').innerText();
    expect(t, r).not.toMatch(/sign up|log ?in|\bstore\b|buy chips|leaderboard|tournament|\bPRO\b|GTO|[$₩¥€£]\s?\d/i);
  }
  expect(p.foreign()).toEqual([]);
});

test('TC-PREF-1 sound asks for a file only after a gesture and never while muted; BB, mute and volume survive a reload', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const asked = () => p.log.requests.filter((r) => r.url.includes('/sound/')).length;
  // The speaker opens the three controls; its own name says when the sound is off.
  const speaker = p.page.getByRole('button', { name: /^Sound/ });
  const mute = p.page.getByRole('switch', { name: 'Mute sound' });
  const music = p.page.getByRole('slider', { name: 'Music volume' });
  const deal = async () => {
    await p.t('PR-01.turnNone').click();
    await p.t('PR-01.dealIn').click();
    await expect(p.t('T-01.holeCards')).toBeVisible();
  };
  await p.go('/practice');
  await expect(speaker).toHaveAccessibleName('Sound');
  let mark = asked();
  await sleep(700);
  expect(asked()).toBe(mark);
  await p.t('PR-01.bots5').click();
  await expect.poll(asked).toBeGreaterThan(mark);
  await speaker.click();
  await mute.click();
  await expect(mute).toBeChecked();
  await music.focus();
  await p.page.keyboard.press('Home');
  await expect(music).toHaveValue('0');
  await p.page.keyboard.press('Escape');
  await expect(mute).toHaveCount(0);
  await expect(speaker).toHaveAccessibleName('Sound, muted');
  await deal();
  await p.t('T-01.unit').click();
  await expect(p.t('T-01.pot')).toContainText('BB');
  await expect(p.page.locator('[data-testid^="T-01.seatStack"]').first()).toContainText('BB');
  // The choices are written after they show; a reload reads what was written.
  await expect.poll(async () => { const v = (await store(p.page, 'settings'))[0]?.values; return [v?.muted, v?.chipUnit, v?.musicVolume, v?.effectsVolume > 0]; }).toEqual([true, 'bb', 0, true]);
  await p.go('/practice');
  await expect(speaker).toHaveAccessibleName('Sound, muted');
  mark = asked();
  await deal();
  await expect(p.t('T-01.pot')).toContainText('BB');
  await sleep(1500); // the deal has landed: with sound on, every effect file would have been asked for by now
  expect(asked()).toBe(mark);
  expect(p.foreign()).toEqual([]);
  expect(p.log.errors).toEqual([]);
  expect(await p.page.evaluate(() => window.__csp)).toEqual([]);
});

test('TC-PREF-2 folded bot thoughts and a changed shortcut key work at the table and survive a reload', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const deal = async () => {
    await p.go('/practice');
    await p.t('PR-01.turnNone').click();
    await p.t('PR-01.dealIn').click();
    await expect(p.t('T-01.actionBar')).toBeVisible({ timeout: 30_000 });
  };
  await p.go('/settings#shortcuts');
  await p.t('S-01.keyFold').click();
  await p.page.keyboard.press('c'); // taken by check/call: the two swap
  await expect(p.t('S-01.keyFold')).toContainText('C');
  await expect(p.t('S-01.keyCall')).toContainText('F');
  await expect.poll(async () => { const k = (await store(p.page, 'settings'))[0]?.values?.shortcutKeys; return [k?.fold, k?.call]; }).toEqual(['c', 'f']);
  await deal();
  await p.page.keyboard.press('t');
  await expect(p.t('T-02.fold')).toHaveAccessibleName('Show bot thoughts');
  await expect.poll(async () => (await store(p.page, 'settings'))[0]?.values?.thoughtsOpen).toBe(false);
  await deal();
  await expect(p.t('T-02.fold')).toHaveAccessibleName('Show bot thoughts');
  // The new fold key folds, and the end of the hand leaves the panel folded with a mark on it.
  await expect(p.t('T-01.fold')).toContainText('C');
  await p.page.keyboard.press('c');
  await expect(p.t('T-02.railBadge')).toBeVisible({ timeout: 45_000 });
  await expect(p.t('T-02.fold')).toHaveAccessibleName('Show bot thoughts');
  await p.t('T-02.rail').click();
  await expect(p.t('T-02.fold')).toHaveAccessibleName('Hide bot thoughts');
  await expect(p.page.getByText('Bots show their cards').first()).toBeVisible();
  expect(p.foreign()).toEqual([]);
  expect(p.log.errors).toEqual([]);
});
