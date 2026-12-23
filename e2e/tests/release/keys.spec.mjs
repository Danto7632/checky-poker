// Bring-your-own-key paths; the provider is answered inside the browser. US21, US22, US28, US30, US34; SC9, SC12.
import { test, expect } from '@playwright/test';
import { person, onboard, practice, records, dump, saveKey, mockOpenAI, coachText, fakeKey, shareLink } from '../../lib/app.mjs';

test('TC-KEY-1 connection test names one reason per failure', async ({ browser }) => {
  let next;
  const p = await person(browser);
  await onboard(p, 'Mina');
  await mockOpenAI(p, () => next);
  await p.go('/settings#keys');
  const seen = {};
  for (const [k, v] of Object.entries({ 401: { status: 401 }, 403: { status: 403 }, 429: { status: 429 }, 500: { status: 500 }, network: 'abort' })) {
    next = v;
    await p.go('/app');
    await p.page.evaluate(() => sessionStorage.clear());
    const status = await saveKey(p, 'openai', fakeKey());
    await expect(status, k).toContainText("Didn't connect");
    seen[k] = await p.t('K-01.resultOpenai').innerText();
  }
  expect(seen[401]).toContain('rejected');
  expect(seen[403]).toContain("can't use this model");
  expect(seen[429]).toContain('usage limit');
  expect(seen[500]).toContain('having problems');
  expect(seen.network).toContain("Couldn't reach");
});

test('TC-KEY-2 the key goes only into the provider header; not kept by default; delete removes it', async ({ browser }) => {
  const KEY = fakeKey();
  const p = await person(browser);
  await onboard(p, 'Mina');
  const asked = await mockOpenAI(p);
  await expect(await saveKey(p, 'openai', KEY)).toContainText('Connected');
  await expect(p.t('K-01.last4Openai')).toContainText(KEY.slice(-4));
  expect(await p.page.content()).not.toContain(KEY);
  await practice(p, { hands: 2, ai: true });
  const recs = await records(p.page);
  const link = await shareLink(p, recs[0].id);
  expect(asked.filter((a) => a.kind === 'bot').length).toBeGreaterThan(0);
  for (const a of asked) {
    expect(Object.entries(a.headers).filter(([, v]) => v.includes(KEY)).map(([k]) => k)).toEqual(['authorization']);
    expect(a.url + a.body).not.toContain(KEY);
  }
  const elsewhere = p.log.requests.filter((r) => !r.url.startsWith('https://api.openai.com/') && JSON.stringify(r).includes(KEY));
  expect(elsewhere).toEqual([]);
  expect(p.foreign().filter((r) => !r.includes('https://api.openai.com/'))).toEqual([]);
  expect(JSON.stringify(recs) + link + JSON.stringify(p.log.console)).not.toContain(KEY);
  const d = await dump(p.page);
  expect(JSON.stringify([d.stores, d.local])).not.toContain(KEY);
  // A new tab of the same browser = the tab was closed and opened again: no key (DV26 off)
  const tab = await p.context.newPage();
  await tab.goto(`${p.base}/settings#keys`);
  await expect(tab.locator('[data-testid="K-01.keyOpenai"]')).toBeVisible();
  // delete
  await p.go('/settings#keys');
  await p.t('K-01.deleteOpenai').click();
  await p.page.getByRole('button', { name: 'Delete key', exact: true }).click();
  await expect(p.t('K-01.keyOpenai')).toBeVisible();
  expect(JSON.stringify(await dump(p.page))).not.toContain(KEY);
});

test('TC-BOT-1 AI bots in practice: thoughts and cards only after the hand; failures fall back to house rules', async ({ browser }) => {
  const p = await person(browser);
  await onboard(p, 'Mina');
  const asked = await mockOpenAI(p, (kind, n) => (kind !== 'bot' ? null : n % 3 === 0 ? 'this is not json' : n % 3 === 1 ? { status: 500 } : JSON.stringify({ action: 'call', amount: null, reason: 'Mock thought.', confidence: 0.6, chat: 'look at http://bad.example/x and www.bad.example' })));
  await expect(await saveKey(p, 'openai', fakeKey())).toContainText('Connected');
  await practice(p, { hands: 2, ai: true, style: 'passive' });
  const recs = await records(p.page);
  const decisions = recs.flatMap((r) => r.botReveals).flatMap((b) => b.decisions);
  expect(asked.filter((a) => a.kind === 'bot').length).toBeGreaterThan(1);
  expect(decisions.some((d) => d.fallback)).toBe(true);
  const chat = recs.flatMap((r) => r.botChat).map((c) => c.text);
  expect(chat.length).toBeGreaterThan(0);
  expect(chat.join()).not.toContain('bad.example');
  expect(recs.every((r) => r.botReveals.length === 2)).toBe(true);
  // what the bots were asked during a hand never holds my cards of that hand
  const prompts = asked.filter((a) => a.kind === 'bot');
  let compared = 0;
  for (const r of recs) {
    const t1 = Date.parse(r.playedAt), t0 = Math.max(0, ...recs.map((x) => Date.parse(x.playedAt)).filter((t) => t < t1));
    for (const a of prompts.filter((x) => x.at > t0 && x.at <= t1)) {
      compared += 1;
      const seen = new Set(a.body.match(/(?<![A-Za-z0-9])[2-9TJQKA][shdc](?![A-Za-z0-9])/g) ?? []);
      expect(seen.size).toBeGreaterThanOrEqual(2);
      const board = new Set(r.board);
      for (const c of r.me.holeCards) expect(board.has(c) || !seen.has(c), `${c} in a bot prompt`).toBe(true);
    }
  }
  expect(compared).toBe(prompts.length);
  expect(p.log.errors).toEqual([]);
});

test('TC-COACH-1 explanation: wrong numbers are removed, a failure keeps the numbers, a second look asks nothing', async ({ browser }) => {
  let mode = 'fail';
  const p = await person(browser);
  await onboard(p, 'Mina');
  const asked = await mockOpenAI(p, (kind, n, body) => (kind !== 'coach' ? null : mode === 'fail' ? { status: 500 } : coachText(body, 'You had a 93.7% chance here. This was a sensible choice with these cards. Keep the price in mind next time.')));
  await expect(await saveKey(p, 'openai', fakeKey())).toContainText('Connected');
  await practice(p, { hands: 2 });
  const r = (await records(p.page)).find((x) => x.actions.some((a) => a.seat === x.me.seat && !a.type.startsWith('post')));
  const open = `/history#h=${encodeURIComponent(r.id)}`;
  await p.go(open);
  await p.t('V-02.coachCta').click();
  await expect(p.t('V-02.coachFail')).toBeVisible({ timeout: 50_000 });
  await expect(p.t('V-02.calcGrid')).toContainText('%');
  mode = 'ok';
  await p.t('V-02.coachRetry').click();
  await expect(p.t('V-02.coachItems')).toBeVisible();
  await expect(p.t('V-02.coachItems')).toContainText('sensible choice');
  await expect(p.t('V-02.coachItems')).not.toContainText('93.7');
  await expect(p.t('V-02.coachFiltered')).toBeVisible();
  const sent = asked.filter((a) => a.kind === 'coach');
  expect(sent.every((a) => !a.body.includes('Mina'))).toBe(true);
  await p.go('/app');
  await p.go(open);
  await expect(p.t('V-02.coachItems')).toBeVisible();
  expect(asked.filter((a) => a.kind === 'coach')).toHaveLength(sent.length);
});
