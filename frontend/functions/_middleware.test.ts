// The dormant Korea block (story 5-1 AC-9, D31 P10, ADR-0013 SC5 exception ①): country KR / JP / none x switch on /
// off, the /api/turn path while off, and that off never reads the request. No real Cloudflare request: `cf` is a
// plain object here, as Cloudflare's edge would fill it. This file must not export onRequest*: Pages would turn it
// into a route.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KR_BLOCK, KR_NOTICE, handleRegion, onRequest } from './_middleware';
// Vite's '?raw' imports (vitest runs this file through Vite); the functions tsconfig carries no vite/client types.
// @ts-expect-error -- module '?raw' has no type declaration here
import readme from '../../README.md?raw';
// @ts-expect-error -- module '?raw' has no type declaration here
import readmeJa from '../../README.ja.md?raw';
// @ts-expect-error -- module '?raw' has no type declaration here
import routesJson from '../public/_routes.json?raw';

const ORIGIN = 'https://checkypoker.pages.dev';

/** A context whose next() answers with a marker response, counting calls. */
function context(path: string, country: unknown, method = 'GET') {
  const request = new Request(`${ORIGIN}${path}`, { method }) as Request & { cf?: { country?: unknown } };
  if (country !== undefined) Object.defineProperty(request, 'cf', { value: { country } });
  const passed = new Response('from next', { status: 200 });
  const next = vi.fn(() => Promise.resolve(passed));
  return { ctx: { request, next }, next, passed };
}

let log: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  log = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
});
afterEach(() => vi.restoreAllMocks());

// Lead R4-L6 ① (Thomas 5-1 m-1): every expectation here follows KR_BLOCK, so turning the block on changes that one line
// of _middleware.ts (plus _routes.json, which the first test pairs it with) and no line of this file.
describe('the shipped switch (expectations follow KR_BLOCK)', () => {
  it('agrees with _routes.json: on = every path runs Functions, off = /api/* only (a half-on build is refused)', () => {
    const routes = JSON.parse(routesJson as string) as { include: string[] };
    const want = KR_BLOCK ? ['/*'] : ['/api/*'];
    expect(routes.include, `KR_BLOCK is ${String(KR_BLOCK)}: frontend/public/_routes.json include must be ${JSON.stringify(want)}`).toEqual(want);
  });

  it.each([
    ['KR', 'KR'],
    ['JP', 'JP'],
    ['no country (local run)', undefined],
  ])('onRequest = handleRegion with the switch, for %s', async (_name, country) => {
    const { ctx, next, passed } = context('/', country);
    const res = await onRequest(ctx);
    if (KR_BLOCK && country === 'KR') {
      expect(res.status).toBe(451);
      expect(next).not.toHaveBeenCalled();
    } else {
      expect(res).toBe(passed); // next() once, its own response, nothing added
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('a POST /api/turn from KR: off = goes on to the TURN function (same invocation); on = the 451 page, TURN never runs', async () => {
    const { ctx, next, passed } = context('/api/turn', 'KR', 'POST');
    const res = await onRequest(ctx);
    if (KR_BLOCK) expect([res.status, next.mock.calls.length]).toEqual([451, 0]);
    else expect([res, next.mock.calls.length]).toEqual([passed, 1]);
  });

  it('off never reads the request (so it cannot misjudge or be bypassed), and logs nothing; onRequest reads it only when on', async () => {
    const next = vi.fn(() => Promise.resolve(new Response('ok')));
    const ctx = {
      get request(): Request {
        throw new Error('the request was read');
      },
      next,
    };
    await expect(handleRegion(ctx, false)).resolves.toBeInstanceOf(Response);
    if (KR_BLOCK) expect(() => onRequest(ctx)).toThrowError('the request was read');
    else await expect(onRequest(ctx)).resolves.toBeInstanceOf(Response);
    expect(next).toHaveBeenCalledTimes(KR_BLOCK ? 1 : 2);
    for (const spy of log) expect(spy).not.toHaveBeenCalled();
  });
});

describe('the block page text (design-pre §2)', () => {
  it("the Korean line is the README's D31 P4 sentence byte for byte (both READMEs)", () => {
    for (const text of [readme, readmeJa] as string[]) expect(text.split('\n')).toContain(`> ${KR_NOTICE}`);
  });
});

describe('switched on (local only — never deployed this way without the lead)', () => {
  it.each(['/', '/app', '/ja/', '/legal/privacy', '/api/turn'])('KR on %s -> the 451 page, next() not called', async (path) => {
    const { ctx, next } = context(path, 'KR', path === '/api/turn' ? 'POST' : 'GET');
    const res = await handleRegion(ctx, true);
    expect(res.status).toBe(451);
    const html = await res.text();
    expect(html).toContain(`<p>${KR_NOTICE}</p>`);
    expect(html).toContain('<p lang="en">Checky Poker is not available in the Republic of Korea.</p>');
    expect(html).toMatch(/^<!doctype html>\n<html lang="ko">/);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).not.toMatch(/<script|<style|<link|\bsrc=|\bhref=|https?:\/\/|\bstyle=/i); // nothing to load, nowhere to go
    expect(Object.fromEntries(res.headers)).toEqual({
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'", // R4-L6 ④: loads nothing, framed nowhere
      'x-robots-tag': 'noindex',
      'x-content-type-options': 'nosniff',
      'content-language': 'ko',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    ['JP', 'JP'],
    ['US', 'US'],
    ['no cf at all', undefined],
    ["Cloudflare's unknown 'XX'", 'XX'],
    ["Cloudflare's Tor 'T1'", 'T1'],
    ["lower-case 'kr' (Cloudflare sends upper case; nothing else is guessed)", 'kr'],
    ['a non-string country', 410],
    ['an empty string', ''],
  ])('%s -> next(), unchanged', async (_name, country) => {
    const { ctx, next, passed } = context('/app', country);
    expect(await handleRegion(ctx, true)).toBe(passed);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('a client-sent CF-IPCountry header is not the country: only request.cf counts', async () => {
    const request = new Request(`${ORIGIN}/`, { headers: { 'CF-IPCountry': 'KR' } });
    const next = vi.fn(() => Promise.resolve(new Response('ok')));
    expect((await handleRegion({ request, next }, true)).status).toBe(200);
    const spoofedJp = context('/', 'JP');
    spoofedJp.ctx.request.headers.set('CF-IPCountry', 'KR');
    expect(await handleRegion(spoofedJp.ctx, true)).toBe(spoofedJp.passed);
  });

  it('logs nothing, either way', async () => {
    await handleRegion(context('/', 'KR').ctx, true);
    await handleRegion(context('/', 'JP').ctx, true);
    for (const spy of log) expect(spy).not.toHaveBeenCalled();
  });
});
