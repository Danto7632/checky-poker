// Shared helpers: one "person" = one browser context (own storage) + one page, with everything it did on record.
import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

export const RELEASE = 'http://127.0.0.1:4831';
export const E2E = 'http://127.0.0.1:4821';
export const RELAY = 'ws://127.0.0.1:7447';
export const HOOKS = { relays: { nostr: [RELAY], mqtt: [] }, tap: {} };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A made-up key, new in every run. */
export const fakeKey = () => `sk-TEST-${randomBytes(18).toString('hex').slice(0, 24)}`;
export const tid = (id) => `[data-testid="${id}"]`;
let owner = '';
const open = [];
const STATIC = new Set(['document', 'script', 'stylesheet', 'image', 'font', 'manifest', 'other']);
const SOUNDS = new Set(['/sound/bgm.mp3', '/sound/card-place.m4a', '/sound/card-slide.m4a', '/sound/victory.mp3']);

export async function person(browser, { base = RELEASE, hooks = null, ...ctx } = {}) {
  const context = await browser.newContext(ctx);
  // One test's people are gone before the next test's first one arrives (nothing else closes them).
  const id = test.info().testId;
  if (id !== owner) { owner = id; await Promise.all(open.splice(0).map((c) => c.close().catch(() => {}))); }
  open.push(context);
  await context.addInitScript(() => {
    window.__csp = [];
    addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`), true);
  });
  if (hooks) await context.addInitScript((h) => { window.__CHECKY_E2E__ = h; }, hooks);
  const log = { requests: [], ws: [], errors: [], console: [] };
  context.on('request', (r) => { if (!/^(data|blob):/.test(r.url())) log.requests.push({ url: r.url(), type: r.resourceType(), method: r.method(), headers: r.headers(), body: r.postData() }); });
  const page = await context.newPage();
  const watch = (p) => {
    p.on('websocket', (w) => log.ws.push(w.url()));
    p.on('pageerror', (e) => log.errors.push(String(e)));
    p.on('console', (m) => log.console.push({ type: m.type(), text: m.text() }));
    p.on('dialog', (d) => d.accept().catch(() => {}));
  };
  watch(page);
  context.on('page', (p) => { if (p !== page) watch(p); });
  return {
    context, page, log, base,
    t: (id) => page.locator(tid(id)),
    go: (path) => page.goto(base + path),
    /** Requests that are not same-origin static files. The four sound files are named one by one: any other media request counts. */
    foreign: () => log.requests.filter((r) => !r.url.startsWith(base) || !STATIC.has(r.type) && !r.url.includes('/demo/') && !SOUNDS.has(r.url.slice(base.length))).map((r) => `${r.type} ${r.method} ${r.url}`),
    close: () => context.close(),
  };
}

/** Notice -> nickname, the way a first-time visitor does it. */
export async function onboard(p, nick, path = '/app') {
  await p.go(path);
  await p.t('G-01.ctaAdult').click();
  await p.t('P-01.nickname').fill(nick);
  if (path === '/app') {
    await p.t('P-01.continue').click();
    await expect(p.t('H-01.practice')).toBeVisible();
  }
}

/** Reads a whole IndexedDB store of the app. */
export const store = (page, name) => page.evaluate(async (n) => {
  const db = await new Promise((r, j) => { const q = indexedDB.open('checky'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  const rows = await new Promise((r) => { const q = db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => r(q.result); });
  db.close();
  return rows;
}, name);
export const records = async (page) => (await store(page, 'hands')).map((x) => x.body ?? x);

/** Everything this origin has stored, as one canonical value (binary as hex). */
export const dump = (page) => page.evaluate(async () => {
  const hex = (u) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('');
  const norm = (v) => {
    if (v instanceof Uint8Array) return { bytes: hex(v) };
    if (v instanceof ArrayBuffer) return { bytes: hex(new Uint8Array(v)) };
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
    return v;
  };
  const stores = {};
  if ((await indexedDB.databases()).some((d) => d.name === 'checky')) {
    const h = await new Promise((r) => { const q = indexedDB.open('checky'); q.onsuccess = () => r(q.result); });
    for (const name of [...h.objectStoreNames].sort()) stores[name] = norm(await new Promise((r) => { const q = h.transaction(name).objectStore(name).getAll(); q.onsuccess = () => r(q.result); }));
    h.close();
  }
  const area = (s) => Object.fromEntries(Object.keys(s).sort().map((k) => [k, s.getItem(k)]));
  return { stores, local: area(localStorage), session: area(sessionStorage) };
});

/** One step of play. style: 'passive' = check or small call, else fold; 'fold' = fold when facing a bet; 'shove' = all-in. */
export const act = (page, style = 'passive') => page.evaluate(async (s) => {
  const q = (id) => { const e = document.querySelector(`[data-testid="${id}"]`); return e && !e.disabled && e.getAttribute('aria-disabled') !== 'true' ? e : null; };
  const hit = (id) => { const e = q(id); if (!e) return null; e.click(); return id.slice(5); };
  if (s === 'shove') {
    const direct = hit('T-01.allIn');
    if (direct) return direct;
    if (!hit('T-01.raise') && !hit('T-01.bet')) return hit('T-01.call') ?? hit('T-01.check');
    const frame = () => new Promise((r) => setTimeout(r, 60));
    await frame(); hit('T-01.presetAllIn'); await frame();
    return hit('T-01.sizerConfirm');
  }
  const c = hit('T-01.check');
  if (c) return c;
  const call = Number((q('T-01.call')?.innerText ?? '').replace(/[^0-9]/g, ''));
  if (s === 'passive' && call > 0 && call <= 400) return hit('T-01.call');
  return hit('T-01.fold');
}, style).catch(() => null);

/** Plays until `done()` is true (polled); every page acts on its turn. */
export async function play(people, done, { ms = 90_000, style = 'passive' } = {}) {
  const end = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`play: not done after ${ms} ms`);
    for (const p of people) await act(p.page, typeof style === 'function' ? style(p) : style);
    await sleep(120);
  }
}

/** House-bot practice, no clock, default otherwise. Returns when `hands` hands are in this browser's history. */
export async function practice(p, { hands = 2, bots = 2, ai = false, style = 'passive' } = {}) {
  await p.go('/practice');
  if (ai) await p.t('PR-01.kindAi').click();
  await p.t(`PR-01.bots${bots}`).click();
  await p.t('PR-01.turnNone').click();
  await p.t('PR-01.dealIn').click();
  await expect(p.t('T-01.felt')).toBeVisible();
  const n0 = (await store(p.page, 'hands')).length;
  await play([p], async () => (await store(p.page, 'hands')).length >= n0 + hands, { style });
}

/** Saves a key on K-01; the connection test is answered by route handlers. */
export async function saveKey(p, provider, key) {
  const P = provider[0].toUpperCase() + provider.slice(1);
  await p.go('/settings#keys');
  await p.t(`K-01.key${P}`).fill(key);
  await p.t(`K-01.saveTest${P}`).click();
  return p.t(`K-01.status${P}`);
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
/**
 * Answers every OpenAI request inside the browser. `reply(kind, n, body)` returns the model's text, a {status} or 'abort';
 * kind = 'ping' | 'bot' | 'coach'. Returns the log of what was asked.
 */
export async function mockOpenAI(p, reply = () => null) {
  const asked = [];
  await p.context.route('https://api.openai.com/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = r.postData() ?? '';
    const kind = body.includes('"ping"') ? 'ping' : body.includes('friendly poker coach') ? 'coach' : 'bot';
    asked.push({ at: Date.now(), kind, url: r.url(), headers: r.headers(), body });
    const out = await reply(kind, asked.filter((a) => a.kind === kind).length, body);
    if (out === 'abort') return route.abort('connectionrefused');
    if (out?.status) return route.fulfill({ status: out.status, headers: CORS, json: { error: { message: 'mock' } } });
    const text = out ?? (kind === 'coach' ? coachText(body, 'A sensible choice with these cards.') : JSON.stringify({ action: 'call', amount: null, reason: 'Mock thought: the price is fine.', confidence: 0.6, chat: 'nice one' }));
    return route.fulfill({ status: 200, headers: CORS, json: { id: 'x', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } } });
  });
  return asked;
}
/** One coach item per decision the app asked about. */
export function coachText(body, text) {
  const asked = JSON.parse(JSON.parse(body).messages.at(-1).content).decisions.map((d) => d.actionIndex);
  return JSON.stringify({ items: asked.map((actionIndex) => ({ actionIndex, text })) });
}

/** Opens the review of one hand and returns its share link (the sheet stays open). */
export async function shareLink(p, id) {
  await p.go(`/history#h=${encodeURIComponent(id)}`);
  await p.t('V-02.share').click();
  await expect(p.t('SH-01.link')).toHaveValue(/^http/);
  return p.t('SH-01.link').inputValue();
}
/** The share payload, decoded without app code. */
export const decodeLink = (url) => JSON.parse(inflateRawSync(Buffer.from(url.slice(url.indexOf('#') + 3), 'base64url')).toString('utf8'));

/** A seat plate's chip text in en (10,000 and up is shortened to one decimal of a thousand). */
export const plate = (n) => (n < 10_000 ? n.toLocaleString('en') : `${Math.round(n / 100) / 10}k`);
/** Steps a replay (V-02 or SH-02) to its last frame and reads stacks by seat order plus every face-up card. */
export async function lastFrame(p, screen) {
  await expect(p.t('V-02.stage')).toBeVisible();
  return p.page.evaluate(async (s) => {
    const q = (id) => document.querySelector(`[data-testid="${id}"]`);
    for (let i = 0; i < 400; i++) { const n = q(`${s}.next`); if (!n || n.disabled) break; n.click(); await new Promise((r) => setTimeout(r, 15)); }
    await new Promise((r) => setTimeout(r, 200));
    const stage = q('V-02.stage');
    const seats = [...stage.querySelectorAll('[data-testid^="T-01.seatStack"]')].sort((a, b) => a.dataset.testid.localeCompare(b.dataset.testid));
    return { stacks: seats.map((e) => e.textContent), cards: [...stage.querySelectorAll('[role=img][aria-label*=" of "]')].map((e) => e.getAttribute('aria-label')).sort() };
  }, screen);
}

// ---- friend room (E2E build, local relay) -----------------------------------------------------------------------------
/** Opens a room from home and returns {code, link}. */
export async function openRoom(h, { seats, turn, more = [] } = {}) {
  await h.go('/app');
  await h.t('H-01.friends').click();
  for (const id of more) await h.t(`R-01.${id}`).click();
  if (seats) await h.t(`R-01.seats${seats}`).click();
  if (turn) await h.t(`R-01.turn${turn}`).click();
  await h.t('R-01.open').click();
  const shown = h.t(more.includes('bigScreen') ? 'T-09.code' : 'R-02.code');
  await expect(shown).toHaveText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/, { timeout: 20_000 });
  const code = (await shown.innerText()).trim();
  return { code, link: `/join#${code.replace('-', '')}` };
}
/** Opens the link with an existing profile and takes the first empty seat; resolves when the seat is mine. */
export async function join(g, link, { entry = 'now' } = {}) {
  await watchRoom(g, link);
  await sit(g, { entry });
}
/** Opens the link and stays watching, which is how everybody comes in. */
export async function watchRoom(g, link) {
  await g.go(link);
  await clickThrough(g);
  await expect(g.t('T-01.watching')).toBeVisible();
}
/** Takes an empty seat (the first one, or `seat`). Two people may aim at the same seat: the one who is late tries the next. */
export async function sit(g, { seat = null, entry = 'now' } = {}) {
  const mine = async () => views(await tap(g)).at(-1)?.view.me.seat ?? null;
  await expect(async () => {
    if ((await mine()) !== null) return;
    await (seat === null ? g.page.locator('[data-testid^="T-01.sit"]').and(g.page.locator('button')).first() : g.t(`T-01.sit${seat}`)).click({ timeout: 2_000 });
    const ask = g.t(entry === 'now' ? 'T-08.now' : 'T-08.nextBb');
    if (await ask.isVisible({ timeout: 300 }).catch(() => false)) await ask.click();
    await expect.poll(mine, { timeout: 2_500 }).not.toBeNull();
  }).toPass({ timeout: 25_000 });
}
export async function clickThrough(g) {
  const felt = g.t('T-01.felt');
  const sit = g.t('P-01.takeSeat');
  await expect(felt.or(sit).first()).toBeVisible({ timeout: 20_000 });
  if (!(await felt.isVisible())) await sit.click();
  await expect(felt).toBeVisible({ timeout: 25_000 });
}
export async function addBot(h, kind = 'house') {
  const n = await h.page.locator('[data-testid^="T-01.seatName"]').count();
  await h.page.locator('[data-testid^="T-01.addSeat"]').first().click();
  await h.t(`T-04.${kind}`).click();
  if (kind === 'ai') await h.t('T-04.seatBot').click();
  await expect(h.page.locator('[data-testid^="T-01.seatName"]')).toHaveCount(n + 1);
}
export const start = (h) => h.t('R-02.start').click();
/** All frames the page's table clients were handed (the E2E tap), newest client last. */
export const tap = (p) => p.page.evaluate(() => window.__CHECKY_E2E_TAP__?.clients ?? []);
export const views = (clients) => clients.flatMap((c) => c.frames).filter((f) => f.dropCode === null && f.decoded?.t === 'H.VIEW').map((f) => ({ atMs: f.atMs, view: f.decoded.b.view }));
export const cardsIn = (v) => new Set(JSON.stringify(v).match(/"[2-9TJQKA][shdc]"/g)?.map((x) => x.slice(1, 3)) ?? []);
