// Friend rooms, the ways to use them added on 2026-12-27: watching and seats, tournaments, big screen, show cards,
// reactions, handing the room over. Same ground rules as room.spec.mjs (E2E build, loopback relay only).
import { test, expect } from '@playwright/test';
import { person, onboard, openRoom, join, sit, watchRoom, start, play, store, tap, views, cardsIn, act, sleep, HOOKS, E2E, tid } from '../../lib/app.mjs';

const people = async (browser, names) => Promise.all(names.map(async (n) => { const p = await person(browser, { base: E2E, hooks: HOOKS }); await onboard(p, n); p.name = n; return p; }));
const hands = (p) => store(p.page, 'hands').then((h) => h.length);
const last = async (p) => views(await tap(p)).at(-1).view;
const secret = (v) => v.hand && v.result === null && !['SHOWDOWN', 'RUNOUT', 'COMPLETE'].includes(v.hand.street);
const clean = (list) => { for (const p of list) expect(p.log.errors, p.name).toEqual([]); };

test('TC-SEAT-1 come in watching, choose a seat, wait for the big blind, stand up again', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g, w] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { seats: 4, turn: 60 });
  await watchRoom(g, link);
  expect((await last(g)).me).toMatchObject({ role: 'spectator', seat: null });
  await sit(g, { seat: 2 }); // before the game: no question, that very seat
  expect((await last(g)).me.seat).toBe(2);
  await start(h);
  await watchRoom(w, link);
  await w.t('T-01.sit1').click();
  await w.t('T-08.nextBb').click();
  await expect(w.t('T-01.waitingBb')).toBeVisible();
  // dealt in exactly when the big blind reaches seat 1
  await play([h, g, w], async () => (await last(w)).me.status === 'ACTIVE', { ms: 90_000 });
  const first = views(await tap(w)).map((x) => x.view).find((v) => v.me.holeCards !== null);
  expect(first.hand.bbSeat).toBe(1);
  // stand up: a watcher again, the seat is free
  await w.t('T-01.menu').click();
  await w.t('T-05.standUp').click();
  if (await w.t('T-05.standUpConfirm').isVisible({ timeout: 1_000 }).catch(() => false)) await w.t('T-05.standUpConfirm').click();
  await expect(w.t('T-01.watching')).toBeVisible();
  expect((await last(w)).me.seat).toBeNull();
  clean([h, g, w]);
});

test('TC-WATCH-1 live cards reach the people watching and nobody who plays', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g, w] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { more: ['watchLive'] });
  await join(g, link);
  await watchRoom(w, link);
  for (const p of [h, g, w]) await expect(p.t('T-01.watchCards')).toBeVisible();
  await start(h);
  await play([h, g], async () => (await hands(h)) >= 2, { ms: 90_000 });
  const mid = views(await tap(w)).map((x) => x.view).filter(secret);
  expect(mid.length).toBeGreaterThan(5);
  for (const v of mid) for (const s of v.seats) if (s.occupant?.inHand) expect(s.occupant.inHand.cards).toHaveLength(2);
  for (const p of [h, g]) for (const { view: v } of views(await tap(p))) {
    if (!secret(v)) continue;
    const own = new Set([...(v.me.holeCards ?? []), ...v.hand.board]);
    expect([...cardsIn(v)].filter((c) => !own.has(c)), p.name).toEqual([]);
  }
  clean([h, g, w]);
});

test('TC-SHOW-1 deal now, show my cards after a win without a showdown, reactions', async ({ browser }) => {
  test.setTimeout(150_000);
  const [h, g] = await people(browser, ['Mina', 'Kenji']);
  const { link } = await openRoom(h, { turn: 60 });
  await join(g, link);
  await start(h);
  await play([h, g], async () => (await last(h)).result !== null, { style: 'fold', ms: 30_000 });
  const v = await last(h);
  const winner = v.result.pots[0].winners[0] === v.me.seat ? h : g;
  const other = winner === h ? g : h;
  if (v.result.showdown.length === 0) {
    const cards = (await last(winner)).me.holeCards;
    const seat = (await last(winner)).me.seat;
    expect((await last(other)).seats[seat].occupant.inHand.cards).toBeNull();
    await winner.t('T-01.showCards').click();
    await expect.poll(async () => (await last(other)).seats[seat].occupant.inHand?.cards ?? null).toEqual(cards);
  }
  await g.t('T-01.react').click();
  await g.t('T-01.react-fire').click();
  await expect(h.t(`T-01.reaction${(await last(g)).me.seat}`)).toBeVisible();
  const no = (await last(h)).hand.no;
  const deal = h.t('T-01.dealNow');
  if (await deal.isVisible().catch(() => false)) {
    const t0 = Date.now();
    await deal.click();
    await expect.poll(async () => (await last(h)).hand.no).toBe(no + 1);
    expect(Date.now() - t0).toBeLessThan(2_500);
  }
  await expect(g.t('T-01.dealNow')).toHaveCount(0); // guests do not run the room
  clean([h, g]);
});

test('TC-TOUR-1 a tournament: no new chips, who is out watches, the last one is first', async ({ browser }) => {
  test.setTimeout(240_000);
  const [h, g, k] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { more: ['gameTournament', 'level3'] });
  await join(g, link);
  await join(k, link);
  await start(h);
  for (const p of [h, g, k]) await expect(p.t('T-10.strip')).toBeVisible();
  await play([h, g, k], async () => (await last(h)).room.tournament.finished, { style: 'shove', ms: 200_000 });
  const t = (await last(h)).room.tournament;
  expect(t.entrants).toBe(3);
  expect(t.places.map((p) => p.place)).toEqual([1, 2, 3]);
  expect(new Set(t.places.map((p) => p.name)).size).toBe(3);
  for (const p of [h, g, k]) {
    await expect(p.t('T-10.ranking')).toBeVisible();
    for (const { view } of views(await tap(p))) expect(view.me.canRefill).toBe(false);
  }
  // Play again: everybody has their seat back and is dealt in.
  await h.t('T-10.again').click();
  await expect.poll(async () => (await last(h)).room.tournament.running).toBe(true);
  for (const p of [h, g, k]) await expect.poll(async () => (await last(p)).me.holeCards?.length ?? 0).toBe(2);
  clean([h, g, k]);
});

test('TC-TV-1 a big screen opens the room, shows no hole card, two phones play', async ({ browser }) => {
  test.setTimeout(150_000);
  const [tv, a, b] = await people(browser, ['Screen', 'Kenji', 'Ryo']);
  const { link } = await openRoom(tv, { more: ['watchLive', 'bigScreen'] });
  await expect(tv.t('T-09.screen')).toBeVisible();
  await expect(tv.t('T-09.code')).toBeVisible();
  expect((await last(tv)).room.hostSeat).toBeNull();
  await join(a, link);
  await join(b, link);
  await start(tv);
  await play([a, b], async () => {
    const v = await last(tv);
    if (secret(v)) expect(await tv.page.locator('[data-testid^="T-01.seatCards"] [role=img][aria-label*=" of "]').count()).toBe(0);
    return (await hands(a)) >= 1 && (await hands(b)) >= 1;
  }, { ms: 90_000 });
  clean([tv, a, b]);
});

test('TC-TV-2 a tournament run from the big screen: level, final ranking, play again', async ({ browser }) => {
  test.setTimeout(180_000);
  const [tv, a, b] = await people(browser, ['Screen', 'Kenji', 'Ryo']);
  const { link } = await openRoom(tv, { more: ['gameTournament', 'level3', 'bigScreen'] });
  await join(a, link);
  await join(b, link);
  await start(tv);
  await expect(tv.t('T-10.strip')).toBeVisible();
  await play([a, b], async () => (await last(tv)).room.tournament.finished, { style: 'shove', ms: 120_000 });
  await expect(tv.t('T-10.ranking')).toBeVisible();
  await tv.t('T-10.again').click();
  for (const p of [a, b]) await expect.poll(async () => (await last(p)).me.holeCards?.length ?? 0).toBe(2);
  clean([tv, a, b]);
});

test('TC-HANDOVER-1 the host hands the room over: same code, seats and chips; the next hand is dealt', async ({ browser }) => {
  test.setTimeout(180_000);
  const [h, g, k] = await people(browser, ['Mina', 'Kenji', 'Ryo']);
  const { link } = await openRoom(h, { turn: 60 });
  await join(g, link);
  await join(k, link);
  await start(h);
  await play([h, g, k], async () => (await last(h)).result !== null, { ms: 60_000 });
  const stacks = (v) => Object.fromEntries(v.seats.filter((s) => s.occupant).map((s) => [s.occupant.name, s.occupant.stack]));
  let before = stacks(await last(h));
  const seat = (await last(g)).me.seat;
  await h.t('T-01.pauseButton').click().catch(() => {});
  await h.t('T-01.menu').click();
  await h.t('T-05.handover').click();
  await h.t(`T-11.guest${seat}`).click();
  await h.t('T-11.stay').click();
  await h.t('T-11.confirm').click();
  // A hand may be running again by now: it is played out first, with the sheet out of the way.
  await play([h, g, k], async () => {
    const v = await last(g);
    if (v.me.role === 'host') return true;
    if (v.result !== null) before = stacks(v); // the last hand end the old host dealt
    return false;
  }, { ms: 60_000 });
  await expect.poll(async () => (await last(g)).seats.filter((s) => s.occupant?.connected).length, { timeout: 40_000 }).toBe(3);
  await expect.poll(async () => (await last(h)).me.role, { timeout: 40_000 }).toBe('player');
  expect((await last(g)).seats.filter((s) => s.occupant).map((s) => s.occupant.name).sort()).toEqual(['Kenji', 'Mina', 'Ryo']);
  expect((await last(g)).room.phase).not.toBe('IN_HAND'); // the new host starts it
  expect(stacks(await last(g))).toEqual(before);
  const go = g.page.locator(`${tid('T-01.resume')}, ${tid('R-02.start')}, ${tid('T-01.dealNow')}`).first();
  if (await go.isVisible({ timeout: 2_000 }).catch(() => false)) await go.click();
  const n = await hands(k);
  await play([h, g, k], async () => (await hands(k)) > n, { ms: 90_000 });
  clean([h, g, k]);
});
