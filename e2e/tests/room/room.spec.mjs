// Friend rooms over real WebRTC data channels: E2E build, signalling through the loopback relay only.
// US4-US17, US24-US27; SC1, SC2, SC5, SC9, SC13.
import { test, expect } from '@playwright/test';
import { person, onboard, openRoom, join, sit, watchRoom, clickThrough, addBot, start, play, records, store, tap, views, cardsIn, act, sleep, HOOKS, E2E, tid, shareLink, decodeLink } from '../../lib/app.mjs';

const people = async (browser, names, hooks = HOOKS) => Promise.all(names.map(async (n) => { const p = await person(browser, { base: E2E, hooks }); await onboard(p, n); p.name = n; return p; }));
const hands = (p) => store(p.page, 'hands').then((h) => h.length);
const sum = (l) => l.reduce((a, s) => a + s.stack, 0);

test('TC-ROOM-1 host + 2 guests + AI bot + house bot: 3 hands, and no device ever gets a hidden card', async ({ browser }) => {
  test.setTimeout(240_000);
  const THOUGHT = 'Mock thought: the price is fine.';
  const [h, g1, g2] = await people(browser, ['Mina', 'Kenji', 'Ryo'], { ...HOOKS, llm: { chat: 'gl hf', thought: THOUGHT } });
  // the mock decider answers for the AI bot; a stored key only opens the menu entry
  await h.context.route('https://api.openai.com/**', (r) => r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { choices: [{ message: { content: 'ok' } }] } }));
  await h.go('/settings#keys');
  await h.t('K-01.keyOpenai').fill('sk-TEST-0123456789abcdef');
  await h.t('K-01.saveTestOpenai').click();
  await expect(h.t('K-01.statusOpenai')).toContainText('Connected');

  const { code, link } = await openRoom(h);
  expect(code.replace('-', '')).toMatch(/^[2-9A-HJKMNP-Z]{10}$/);
  await expect(h.t('R-02.start')).toBeDisabled();
  await join(g1, link);
  await g2.t('H-01.code').fill(code.toLowerCase());
  await g2.t('H-01.codeJoin').click();
  await clickThrough(g2);
  await sit(g2);
  await addBot(h, 'ai');
  await addBot(h, 'house');
  for (const g of [g1, g2]) await expect(g.page.locator(`${tid('R-02.start')}, [data-testid^="T-01.addSeat"], ${tid('T-01.pauseButton')}`)).toHaveCount(0);
  await start(h);
  const all = [h, g1, g2];
  // Mid-hand DOM of every device: only its own two cards and the board are face up.
  let domChecks = 0;
  const faceUp = (p) => p.page.evaluate(() => {
    const q = (s) => document.querySelectorAll(s);
    if (document.querySelector('[data-testid="T-02.result"]')) return null;
    return [...q('[data-testid^="T-01.seatCards"] [role=img][aria-label*=" of "]')].length;
  });
  await play(all, async () => {
    for (const p of all) { const n = await faceUp(p); if (n !== null) { domChecks += 1; if (n > 0 && (await faceUp(p)) !== null) { const v = views(await tap(p)).at(-1).view; expect(v.result !== null || ['SHOWDOWN', 'RUNOUT', 'COMPLETE'].includes(v.hand?.street), 'cards face up on a seat mid-hand').toBe(true); } } }
    return (await hands(h)) >= 3 && (await hands(g1)) >= 3 && (await hands(g2)) >= 3;
  }, { ms: 150_000, style: (p) => (p === g1 ? 'fold' : 'passive') }); // Kenji folds to any bet, so some cards stay hidden for good
  expect(domChecks).toBeGreaterThan(20);

  const recs = Object.fromEntries(await Promise.all(all.map(async (p) => [p.name, await records(p.page)])));
  const secrets = (viewer, handId) => { // people's cards nobody showed, as seen by `viewer`
    const out = [];
    for (const [n, rs] of Object.entries(recs)) {
      const r = rs.find((x) => x.handId === handId);
      if (n === viewer || !r?.me.holeCards || r.showdown.some((s) => s.seat === r.me.seat)) continue;
      out.push(...r.me.holeCards);
    }
    return out;
  };
  const stats = { views: 0, midHand: 0, hiddenChecked: 0 };
  for (const p of all) {
    const clients = await tap(p);
    for (const c of clients) expect(c.dropped).toBe(0);
    for (const { view: v } of views(clients)) {
      stats.views += 1;
      if (!v.hand) continue;
      const got = cardsIn(v);
      const own = new Set([...(v.me.holeCards ?? []), ...v.hand.board]);
      if (v.result === null && !['SHOWDOWN', 'RUNOUT', 'COMPLETE'].includes(v.hand.street)) {
        stats.midHand += 1;
        expect([...got].filter((x) => !own.has(x)), `${p.name} mid-hand`).toEqual([]);
        expect(JSON.stringify(v)).not.toContain(THOUGHT);
        expect(v.arena).toBeNull();
      }
      const hidden = secrets(p.name, v.hand.handId);
      stats.hiddenChecked += hidden.length;
      expect([...got].filter((x) => hidden.includes(x)), `${p.name} hidden`).toEqual([]);
    }
    // stored records and share links hold no hidden card either
    for (const r of recs[p.name]) {
      expect([...cardsIn(r)].filter((x) => secrets(p.name, r.handId).includes(x))).toEqual([]);
      expect(r.endStacks.reduce((a, s) => a + s.stack, 0)).toBe(r.seats.reduce((a, s) => a + s.startStack, 0));
      expect(r.botReveals).toHaveLength(2);
    }
  }
  expect(stats.midHand).toBeGreaterThan(50);
  expect(stats.hiddenChecked).toBeGreaterThan(0);
  // control: the same check does see a card that should not be there
  const some = recs.Kenji.find((r) => secrets('Mina', r.handId).length > 0);
  const planted = secrets('Mina', some.handId)[0];
  expect([...cardsIn({ seats: [{ occupant: { inHand: { cards: [planted, null] } } }] })]).toEqual([planted]);
  // same result on every device
  for (const r of recs.Mina) for (const n of ['Kenji', 'Ryo']) { const o = recs[n].find((x) => x.handId === r.handId); if (o) { expect(o.endStacks).toEqual(r.endStacks); expect(o.botReveals).toEqual(r.botReveals); } }
  // what the AI bot was given
  const inputs = await h.page.evaluate(() => window.__CHECKY_E2E_CAPTURE__?.botInputs ?? []);
  expect(inputs.length).toBeGreaterThan(0);
  for (const i of inputs) {
    const own = new Set([...i.view.me.holeCards, ...i.view.hand.board]);
    expect([...cardsIn(i)].filter((x) => !own.has(x))).toEqual([]);
    expect(JSON.stringify(i)).not.toMatch(/Mina|Kenji|Ryo/);
  }
  const chatted = recs.Mina.flatMap((r) => r.botChat);
  expect(chatted.length).toBeGreaterThan(0);
  // share link made by a guest names nobody
  const url = await (async () => { const tab = { ...g1, page: await g1.context.newPage() }; tab.t = (id) => tab.page.locator(tid(id)); tab.go = (x) => tab.page.goto(E2E + x); return shareLink(tab, recs.Kenji[0].id); })();
  expect(url.length).toBeLessThanOrEqual(2000);
  expect(JSON.stringify(decodeLink(url))).not.toMatch(/Mina|Kenji|Ryo/);
  for (const p of all) {
    expect(new Set(p.log.ws)).toEqual(new Set(['ws://127.0.0.1:7447/']));
    expect(p.foreign().filter((r) => !r.includes('https://api.openai.com/'))).toEqual([]);
    expect(p.log.errors).toEqual([]);
  }
  test.info().annotations.push({ type: 'measured', description: JSON.stringify({ ...stats, domChecks, botInputs: inputs.length, hands: recs.Mina.length }) });
});

test('TC-ROOM-2 six browsers fill the table and finish a hand; the seventh comes in and watches', async ({ browser }) => {
  test.setTimeout(240_000);
  const all = await people(browser, ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  const late = all.pop();
  const [h, ...guests] = all;
  const { link } = await openRoom(h);
  await Promise.all(guests.map((g) => join(g, link)));
  await watchRoom(late, link);
  await expect(late.page.locator('[data-testid^="T-01.sit"]').and(late.page.locator('button'))).toHaveCount(0); // nothing to sit on
  for (const p of all) await expect(p.t('T-01.watchers')).toBeVisible();
  await start(h);
  await play(all, async () => (await Promise.all(all.map(hands))).every((n) => n >= 1), { ms: 120_000 });
  const ends = await Promise.all(all.map(async (p) => (await records(p.page))[0]));
  for (const r of ends) expect(r.endStacks).toEqual(ends[0].endStacks);
  expect(sum(ends[0].endStacks)).toBe(60_000);
  // default of a normal game: cards for watchers only after the hand
  for (const { view } of views(await tap(late))) {
    expect(view.me.role).toBe('spectator');
    expect(view.me.holeCards).toBeNull();
    if (view.hand && view.result === null && !['SHOWDOWN', 'RUNOUT', 'COMPLETE'].includes(view.hand.street)) expect([...cardsIn(view)].filter((c) => !view.hand.board.includes(c))).toEqual([]);
  }
  expect(await hands(late)).toBe(0);
});

test('TC-ROOM-3 lock, remove, chat as plain text, rate limit, duplicate names', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g1, g2] = await people(browser, ['Mina', 'Kim', 'Kim']);
  const { link } = await openRoom(h);
  await join(g1, link);
  await join(g2, link);
  await expect.poll(async () => (await h.page.locator('[data-testid^="T-01.seatName"]').allTextContents()).sort()).toEqual(['Kim', 'Kim (2)', expect.stringMatching(/^Mina/)]);
  const XSS = '<img src=x onerror="window.__pwned=1"> https://example.com';
  await g1.t('T-03.input').fill(XSS);
  await g1.t('T-03.send').click();
  for (const p of [h, g1, g2]) {
    await expect(p.t('T-03.log')).toContainText(XSS);
    expect(await p.page.evaluate(() => window.__pwned)).toBeUndefined();
    await expect(p.t('T-03.log').locator('a, img[src="x"]')).toHaveCount(0);
  }
  await expect(g1.t('T-03.input')).toHaveValue('');
  await sleep(1100);
  await g1.t('T-03.input').fill('one');
  await g1.t('T-03.send').click();
  await expect(g1.t('T-03.input')).toHaveValue('');
  await g1.t('T-03.input').fill('two');
  await g1.t('T-03.send').click();
  await expect(g1.t('T-03.error')).toContainText('Wait a moment');
  await expect(h.t('T-03.log')).not.toContainText('two');
  // remove Kim (2)
  const names = await h.page.locator('[data-testid^="T-01.seatName"]').evaluateAll((l) => l.map((e) => [e.textContent, e.dataset.testid.slice('T-01.seatName'.length)]));
  const seat = names.find(([n]) => n === 'Kim (2)')[1];
  await h.t(`T-01.seatButton${seat}`).click();
  await h.t(`T-01.kick${seat}`).click();
  await h.page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(g2.t('R-05.kicked')).toBeVisible();
  await g2.go('/app');
  await g2.go(link);
  await g2.page.locator(`${tid('P-01.takeSeat')}, ${tid('R-05.kicked')}`).first().click();
  await expect(g2.t('R-05.kicked')).toBeVisible({ timeout: 25_000 });
  // lock: a new person is refused, a seated one may come back
  await h.t('T-01.menu').click();
  await h.t('T-05.lock').click();
  const [late] = await people(browser, ['Late']);
  await late.go(link);
  await late.t('P-01.takeSeat').click();
  await expect(late.t('R-05.locked')).toBeVisible({ timeout: 25_000 });
  await g1.page.reload();
  await clickThrough(g1);
  await expect(g1.t('T-01.watching')).toHaveCount(0); // the seat is still theirs
});

test('TC-REJOIN-1 a guest reloads mid-hand and gets the same seat, chips and cards; late joiner waits', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g, late] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { turn: 60 });
  await join(g, link);
  await start(h);
  await expect(g.t('T-01.holeCards')).toBeVisible();
  const last = async () => views(await tap(g)).at(-1).view;
  const pick = (v) => ({ hand: v.hand.handId, cards: v.me.holeCards, seat: v.seats.find((s) => s.occupant?.isMe).seat, stack: v.seats.find((s) => s.occupant?.isMe).occupant.stack, toAct: v.hand.toAct });
  const before = pick(await last());
  await watchRoom(late, link);
  await sit(late);
  await expect(late.t('T-01.waitingNext')).toBeVisible();
  const lateViews = views(await tap(late));
  expect(lateViews.length).toBeGreaterThan(0);
  for (const { view } of lateViews) { expect(view.me.holeCards).toBeNull(); expect([...cardsIn(view)].filter((c) => !view.hand.board.includes(c))).toEqual([]); }
  const t0 = Date.now();
  await g.page.reload();
  await expect(g.t('T-01.holeCards')).toBeVisible({ timeout: 20_000 });
  const ms = Date.now() - t0;
  expect(pick(await last())).toEqual(before);
  expect(ms).toBeLessThan(10_000);
  test.info().annotations.push({ type: 'measured', description: `reload to own cards ${ms} ms` });
});

test('TC-HOST-1 the host vanishes mid-hand: notice, 30 s wait, chips go back, nothing is recorded', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g1, g2] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { turn: 60 });
  await join(g1, link);
  await join(g2, link);
  await start(h);
  await expect(g1.t('T-01.holeCards')).toBeVisible();
  // Put chips in the pot first, so giving them back means something; stop at the flop, well before the hand can end.
  const latest = async () => views(await tap(g1)).at(-1).view;
  for (let i = 0; i < 60 && (await latest()).hand?.street === 'PREFLOP'; i++) { for (const p of [h, g1, g2]) await act(p.page); await sleep(150); }
  const v = await latest();
  expect(v.hand.street).toBe('FLOP');
  expect(v.result).toBeNull();
  const starts = v.hand.startStacks.map((s) => s.stack).sort();
  const t0 = Date.now();
  await h.close(); // no goodbye beyond what the browser sends for a closed tab
  await Promise.all([g1, g2].map((g) => expect(g.t('R-06.card').or(g.t('R-07.screen')).first()).toBeVisible({ timeout: 10_000 })));
  const shown = Date.now() - t0;
  const immediate = await g1.t('R-07.screen').isVisible();
  for (const g of [g1, g2]) {
    await expect(g.t('R-07.screen')).toBeVisible({ timeout: 45_000 });
    await expect(g.t('R-07.voided')).toBeVisible();
    const chips = (await g.t('R-07.table').locator('tbody tr').evaluateAll((rows) => rows.map((r) => Number(r.lastElementChild.textContent.replace(/[^0-9]/g, ''))))).sort();
    expect(chips).toEqual(starts);
    expect(await hands(g)).toBe(0);
    await expect(g.t('R-07.screen')).not.toContainText(/\bowes?\b|settle/i);
  }
  const ended = Date.now() - t0;
  await g1.t('R-07.newRoom').click();
  await expect(g1.t('R-01.open')).toBeVisible();
  expect(shown).toBeLessThan(5_000);
  test.info().annotations.push({ type: 'measured', description: JSON.stringify({ shown, ended, immediate }) });
});

test('TC-FAIL-1 no room, no relay: the right message in time, no jargon', async ({ browser }) => {
  const [a] = await people(browser, ['Mina']);
  let t0 = Date.now();
  await a.go('/join#K7M2Q9XRT4');
  await a.t('P-01.takeSeat').click();
  await expect(a.t('R-03.steps')).toBeVisible();
  await expect(a.t('R-04.room')).toBeVisible({ timeout: 25_000 });
  const noRoom = Date.now() - t0;
  await expect(a.t('R-04.retry')).toBeVisible();
  await expect(a.t('R-04.practice')).toBeVisible();
  const [b] = await people(browser, ['Kenji'], { ...HOOKS, relays: { nostr: ['ws://127.0.0.1:9'], mqtt: [] } });
  t0 = Date.now();
  await b.go('/join#K7M2Q9XRT4');
  await b.t('P-01.takeSeat').click();
  await expect(b.t('R-04.relay')).toBeVisible({ timeout: 20_000 });
  const noRelay = Date.now() - t0;
  for (const p of [a, b]) expect(await p.page.locator('h1, h2, p').allInnerTexts().then((x) => x.join(' '))).not.toMatch(/\bICE\b|SDP|TURN\b|STUN|WebRTC/);
  test.info().annotations.push({ type: 'measured', description: JSON.stringify({ noRoom, noRelay }) });
  expect(noRoom).toBeLessThan(22_000);
  expect(noRelay).toBeLessThan(12_000);
});

test('TC-TAB-1 the same room in a second tab takes the seat; the first tab says so', async ({ browser }) => {
  const [h, g] = await people(browser, ['Mina', 'Kenji']);
  const { link } = await openRoom(h);
  await join(g, link);
  const tab = await g.context.newPage();
  await tab.goto(E2E + link);
  const g2 = { page: tab, t: (id) => tab.locator(tid(id)) };
  const card = g2.t('R-05.otherTab');
  await expect(g2.t('T-01.felt').or(card).or(g2.t('P-01.takeSeat')).first()).toBeVisible({ timeout: 20_000 });
  if (!(await card.isVisible())) await clickThrough(g2).catch(() => {});
  if (await card.isVisible()) await g2.page.getByRole('button', { name: 'Use this tab' }).click();
  await expect(g2.t('T-01.felt')).toBeVisible({ timeout: 25_000 });
  await expect(g.t('R-05.otherTab')).toBeVisible();
  await expect(h.page.locator('[data-testid^="T-01.seatName"]')).toHaveCount(2);
});

test('TC-ROOM-4 clock runs out = check or fold only; pause; blinds from the next hand; leaving warning', async ({ browser }) => {
  test.setTimeout(150_000);
  const [h, g] = await people(browser, ['Mina', 'Kenji']);
  const { link } = await openRoom(h, { turn: 15 });
  await join(g, link);
  await start(h);
  // nobody acts: the first hand ends on timeouts alone
  await expect.poll(() => hands(g), { timeout: 100_000 }).toBeGreaterThanOrEqual(1);
  const [r] = await records(g.page);
  const played = r.actions.filter((a) => !a.type.startsWith('post'));
  expect(played.length).toBeGreaterThan(0);
  for (const a of played) { expect(a.auto).toBe('timeout'); expect(['check', 'fold']).toContain(a.type); }
  await h.t('T-01.menu').click();
  await h.t('T-05.blinds200').click();
  await expect(g.t('T-01.roomChip')).toContainText('100/200', { timeout: 60_000 });
  await h.t('T-05.pause').click();
  await expect(g.t('T-01.pausedPill')).toBeVisible({ timeout: 40_000 }); // this hand is played out first
  const n = await hands(g);
  await sleep(7000); // longer than the 5 s between hands
  expect(await hands(g)).toBe(n);
  await expect(g.t('T-01.pausedPill')).toBeVisible();
  const warned = new Promise((done) => h.page.once('dialog', (d) => done(d.type())));
  await h.page.mouse.click(5, 5);
  h.page.close({ runBeforeUnload: true }).catch(() => {});
  expect(await Promise.race([warned, sleep(5000).then(() => 'none')])).toBe('beforeunload');
  await expect(g.t('R-07.screen')).toBeVisible({ timeout: 45_000 });
});
