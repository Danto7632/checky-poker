// POST /api/turn (routes.v1 functions.api_turn, ADR-0006 rev. U-R1-7, lead R1-L21 / R1-L23). Every Cloudflare call is
// a fake: no test (or agent) calls the real APIs, and no real key exists. Covers the check order (405, 403,
// not_configured, usage_unknown, cap_reached, upstream_error, 200), the account-wide GraphQL query and the issue
// request shapes, the usage cache (secret-derived key, timestamped values, 15 s 'unknown' marker), the in-isolate
// single-flight, the RFC 7065 TURN URL filter, the response headers, the single 503 log line and that no secret or
// client IP leaks anywhere. Then the revoke sweep (ladder step 1.5, 1.0.4-p8 revoke_sweep.tests): when it starts, the
// top-users query, the targets, the username check, the revoke calls and their shared deadline, the subrequest budget,
// that no failure reaches the response, waitUntil and its log line. This file must not export onRequest*: Pages would
// turn it into a route.
//
// The fake GraphQL answers by operation name (revoke_sweep.tests last row): TurnEgress (the usage query) goes to
// `usage`, TurnTopUsers (the sweep) to `top`, whose default is an empty list — no revoke, no log line — so the tests
// written before the sweep keep their meaning; "GraphQL N times" there counts TurnEgress calls only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleTurn, onRequest, type Env, type TurnDeps } from './turn';

const ORIGIN = 'https://r1.checkypoker.pages.dev';
const ENDPOINT = `${ORIGIN}/api/turn`;
const GRAPHQL = 'https://api.cloudflare.com/client/v4/graphql';
const ISSUE_PREFIX = 'https://rtc.live.cloudflare.com/';
// Planted secrets: none of these may appear in a response, a log line or (the IP) an upstream request.
const ENV = {
  TURN_KEY_ID: 'turnKey_SECRET_1a2b3c',
  TURN_KEY_API_TOKEN: 'turnToken-SECRET-zz9',
  CF_ANALYTICS_TOKEN: 'analyticsToken-SECRET-q7',
  CF_ACCOUNT_ID: 'acct_SECRET_30fd',
} as const satisfies Required<Env>;
const SECRETS = Object.values(ENV);
const ISSUE_URL = `https://rtc.live.cloudflare.com/v1/turn/keys/${ENV.TURN_KEY_ID}/credentials/generate-ice-servers`;
const revokeUrl = (username: string): string => `https://rtc.live.cloudflare.com/v1/turn/keys/${ENV.TURN_KEY_ID}/credentials/${username}/revoke`;
const CLIENT_IP = '203.0.113.9';
const CRED = { username: 'cred-user-SECRET', credential: 'cred-pass-SECRET' };
const NOW = Date.UTC(2026, 10, 3, 12, 0, 0); // 2026-11-03T12:00:00Z
const CAP = 500_000_000_000;

// The 201 example from Cloudflare "Generate Credentials" (2026-09-25), plus the port-53 URL its note warns about.
const DOC_TURN_URLS = [
  'turn:turn.cloudflare.com:3478?transport=udp',
  'turn:turn.cloudflare.com:443?transport=udp',
  'turn:turn.cloudflare.com:3478?transport=tcp',
  'turn:turn.cloudflare.com:80?transport=tcp',
  'turns:turn.cloudflare.com:5349?transport=tcp',
  'turns:turn.cloudflare.com:443?transport=tcp',
];
const ISSUED = {
  iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: [...DOC_TURN_URLS, 'turn:turn.cloudflare.com:53?transport=udp'], ...CRED }],
};
// The account-wide query (R1-L21): no $keyId variable, no keyId filter, grouped by keyId, a page of 100 groups.
const ACCOUNT_QUERY =
  'query TurnEgress($accountTag: string, $dateFrom: Date, $dateTo: Date) { viewer { accounts(filter: {accountTag: $accountTag}) { callsTurnUsageAdaptiveGroups(limit: 100, filter: {date_geq: $dateFrom, date_leq: $dateTo}) { dimensions { keyId } sum { egressBytes } } } } }';
// First 16 hex chars of SHA-256('turnKey_SECRET_1a2b3c:acct_SECRET_30fd'), computed outside this code (node:crypto).
const TAG = '1af57a11077c5eda';
const KEY = `${ORIGIN}/api/turn/__usage/${TAG}/2026-11`;

/** A GraphQL answer with one group per value, each for its own TURN key (the query groups by keyId). */
function usageBody(...egress: unknown[]): unknown {
  return {
    data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: egress.map((e, i) => ({ dimensions: { keyId: `key-${i}` }, sum: { egressBytes: e } })) }] } },
    errors: null,
  };
}

/**
 * A fake GraphQL that reads the request the way Cloudflare would: one group per TURN key in `egress`, but only that
 * key's group when the query filters on keyId (`keyId: $var` or `keyId: "id"`) or the variables carry a keyId. So a
 * query that slips back to one key (Michael R5) fails on what it gets back, not only on the exact query string.
 * Example: groupsByKey({a: 1, b: 2}) answers [a, b] to the account-wide query, [b] to one with {keyId: $keyId}, keyId 'b'.
 */
function groupsByKey(egress: Record<string, unknown>): Upstream {
  return (init) => {
    const sent = JSON.parse(init.body as string) as { query: string; variables?: Record<string, unknown> };
    const variables = sent.variables ?? {};
    const filter = /keyId\s*:\s*(?:\$(\w+)|"([^"]*)")/.exec(sent.query);
    const narrowed = filter !== null || 'keyId' in variables;
    const only = filter === null ? variables.keyId : (filter[2] ?? variables[filter[1] ?? '']);
    const groups = Object.entries(egress)
      .filter(([keyId]) => !narrowed || keyId === only)
      .map(([keyId, egressBytes]) => ({ dimensions: { keyId }, sum: { egressBytes } }));
    return Promise.resolve(answer(200, { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: groups }] } }, errors: null }));
  };
}

/** A Response-like object whose json() yields `body` as is (so NaN and other non-JSON values can be planted). */
function answer(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) } as unknown as Response;
}

type Upstream = (init: RequestInit, url: string) => Promise<Response>;
interface Call {
  url: string;
  init: RequestInit;
}

/** The GraphQL operation name of a request body ('TurnEgress', 'TurnTopUsers'), or '' for anything else. */
const operation = (init: RequestInit): string => /^query (\w+)/.exec((JSON.parse(init.body as string) as { query: string }).query)?.[1] ?? '';

/** A TurnTopUsers answer: one row per [username, egressBytes] pair (one account). */
function topBody(...rows: [unknown, unknown][]): unknown {
  return { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: rows.map(([username, egressBytes]) => ({ dimensions: { username }, sum: { egressBytes } })) }] } }, errors: null };
}

/**
 * The fake world: upstream fetch routed by URL (GraphQL by operation name), an optional cache, a fixed clock, and the
 * waitUntil promises. Defaults: usage 0 bytes, an empty top list, issue 201 with ISSUED, revoke 204.
 */
function world(opts: { usage?: Upstream; top?: Upstream; issue?: Upstream; revoke?: Upstream; cache?: TurnDeps['cache']; now?: number } = {}) {
  const calls: Call[] = [];
  const pending: Promise<unknown>[] = [];
  const fetch = vi.fn((url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    if (url === GRAPHQL && operation(init) === 'TurnTopUsers') return (opts.top ?? (() => Promise.resolve(answer(200, topBody()))))(init, url);
    if (url === GRAPHQL) return (opts.usage ?? (() => Promise.resolve(answer(200, usageBody(0)))))(init, url);
    if (url.startsWith(ISSUE_PREFIX) && url.endsWith('/revoke')) return (opts.revoke ?? (() => Promise.resolve(answer(204, null))))(init, url);
    if (url.startsWith(ISSUE_PREFIX)) return (opts.issue ?? (() => Promise.resolve(answer(201, ISSUED))))(init, url);
    return Promise.reject(new Error(`unexpected upstream ${url}`));
  });
  const deps: TurnDeps = { fetch, cache: opts.cache ?? null, now: () => opts.now ?? NOW, waitUntil: (p) => void pending.push(p) };
  const usageCalls = () => calls.filter((c) => c.url === GRAPHQL && operation(c.init) === 'TurnEgress');
  const topCalls = () => calls.filter((c) => c.url === GRAPHQL && operation(c.init) === 'TurnTopUsers');
  const issueCalls = () => calls.filter((c) => c.url.startsWith(ISSUE_PREFIX) && c.url.endsWith('/generate-ice-servers'));
  const revokeCalls = () => calls.filter((c) => c.url.startsWith(ISSUE_PREFIX) && c.url.endsWith('/revoke'));
  return { deps, calls, pending, usageCalls, topCalls, issueCalls, revokeCalls };
}

/** An in-memory Cache with spies (keys are the URL strings handleTurn passes). */
function memoryCache() {
  const store = new Map<string, Response>();
  const match = vi.fn((key: RequestInfo | URL) => Promise.resolve(store.get(String(key))?.clone()));
  const put = vi.fn((key: RequestInfo | URL, res: Response) => {
    store.set(String(key), res);
    return Promise.resolve();
  });
  return { store, match, put };
}

function request(init: { method?: string; origin?: string | null; headers?: Record<string, string> } = {}): Request {
  const headers: Record<string, string> = { ...init.headers };
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin !== null) headers.Origin = origin;
  return new Request(ENDPOINT, { method: init.method ?? 'POST', headers });
}

async function run(w: ReturnType<typeof world>, req: Request = request(), env: Env = ENV) {
  const res = await handleTurn(req, env, w.deps);
  const text = await res.text();
  return { res, text, body: JSON.parse(text) as { iceServers: { urls: string[]; username: string; credential: string }[]; reason?: string } };
}

/**
 * A refused request whose lookup missed the cache: the credential was requested next to the usage query (one call, no
 * retry) and dropped. It must not be in the answer or in any log line.
 */
function expectDropped(w: ReturnType<typeof world>, text: string): void {
  expect(w.issueCalls()).toHaveLength(1);
  for (const secret of Object.values(CRED)) {
    expect(text).not.toContain(secret);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
  }
}

/** A fetch answer that never settles until its AbortSignal fires (like a real fetch), then rejects with the reason. */
const hang: Upstream = (init) =>
  new Promise((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('200: issue path', () => {
  it('returns only the TURN entry: stun and port-53 URLs dropped, the six doc URLs, username and credential kept', async () => {
    const w = world();
    const { res, body, text } = await run(w);
    expect(res.status).toBe(200);
    expect(body).toEqual({ iceServers: [{ urls: DOC_TURN_URLS, ...CRED }] });
    expect(text).not.toMatch(/stun:/i);
    expect(text).not.toMatch(/:53[?"]/); // port 53 only; :5349 stays
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.issueCalls()).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled(); // no log on 200
  });

  it('issue request: key ID in the path, Bearer TURN token, JSON body {ttl: 21600}, a timeout signal', async () => {
    const w = world();
    await run(w);
    const [call] = w.issueCalls();
    expect(call?.url).toBe(`https://rtc.live.cloudflare.com/v1/turn/keys/${ENV.TURN_KEY_ID}/credentials/generate-ice-servers`);
    expect(call?.init.method).toBe('POST');
    expect(call?.init.headers).toEqual({ Authorization: `Bearer ${ENV.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' });
    expect(JSON.parse(call?.init.body as string)).toEqual({ ttl: 21600 });
    expect(call?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('filter details: urls as one string, TURN:/TURNS: in any case, extra fields dropped, entries without a TURN URL skipped', async () => {
    const issued = {
      iceServers: [
        { urls: 'TURN:turn.example.net:3478', ...CRED, credentialType: 'password', note: 'x' },
        { urls: ['turns:turn.example.net:443?transport=tcp', 'turn:turn.example.net:53', 'stun:stun.example.net:3478'], username: 'u2', credential: 'c2' },
        { urls: ['stun:stun.example.net:3478'], username: 'u3', credential: 'c3' },
        { urls: [42, null, 'turn:turn.example.net:5349?transport=tcp'], username: 'u4', credential: 'c4' },
      ],
    };
    const { body } = await run(world({ issue: () => Promise.resolve(answer(201, issued)) }));
    expect(body.iceServers).toEqual([
      { urls: ['TURN:turn.example.net:3478'], ...CRED },
      { urls: ['turns:turn.example.net:443?transport=tcp'], username: 'u2', credential: 'c2' },
      { urls: ['turn:turn.example.net:5349?transport=tcp'], username: 'u4', credential: 'c4' },
    ]);
  });

  // RFC 7065 shape (TR-02): a URL the browser's ICE-server parser would throw on must never be issued.
  it.each([
    ['empty host', 'turn:'],
    ['other scheme ending in turn', 'xturn:a'],
    ['stun scheme with turn in the host', 'stun:turn:a'],
    ['port 99999', 'turn:a:99999'],
    ['port 65536', 'turn:a:65536'],
    ['port 0', 'turn:a:0'],
    ['port with a leading zero', 'turn:a:0478'],
    ['empty port', 'turn:a:'],
    ['port 53', 'turn:a:53'],
    ['transport sctp', 'turn:a?transport=sctp'],
    ['transport in upper case', 'turn:a?transport=UDP'],
    ['parameter name in upper case', 'turn:a?TRANSPORT=udp'],
    ['empty transport', 'turn:a?transport='],
    ['a second parameter', 'turn:a:3478?transport=udp&x=1'],
    ['a path', 'turn:a/x'],
    ['an authority', 'turn://a:3478'],
    ['userinfo', 'turn:u@a:3478'],
    ['a space', 'turn:a b'],
    ['an empty label', 'turn:a..b'],
    ['IPv6 without the closing bracket', 'turn:[2001:db8::1:3478'],
    ['IPv6 without brackets', 'turn:2001:db8::1'],
    ['a fragment', 'turn:a#x'],
  ])('URL dropped: %s (%s)', async (_name, url) => {
    const issued = { iceServers: [{ urls: [url, 'turn:ok.example:3478'], ...CRED }] };
    const { body } = await run(world({ issue: () => Promise.resolve(answer(201, issued)) }));
    expect(body.iceServers).toEqual([{ urls: ['turn:ok.example:3478'], ...CRED }]);
  });

  it('URLs kept: no port, port 1 and 65535, IPv4, IPv6 in brackets, upper-case scheme, turns + udp', async () => {
    const urls = [
      'turn:a',
      'turn:a:1',
      'turns:turn.example.net:65535?transport=tcp',
      'turn:198.51.100.7:3478?transport=udp',
      'turn:[2001:db8::1]:3478?transport=udp',
      'turns:[::ffff:198.51.100.7]',
      'Turn:Turn.Example.NET:3478',
      'turns:turn.example.net:443?transport=udp',
    ];
    const { body } = await run(world({ issue: () => Promise.resolve(answer(201, { iceServers: [{ urls, ...CRED }] })) }));
    expect(body.iceServers).toEqual([{ urls, ...CRED }]);
  });

  it('a 200 issue answer counts as 2xx too (docs say 201)', async () => {
    const { res } = await run(world({ issue: () => Promise.resolve(answer(200, ISSUED)) }));
    expect(res.status).toBe(200);
  });
});

describe('405 / 403: no upstream call', () => {
  it.each(['GET', 'PUT', 'OPTIONS', 'HEAD', 'DELETE'])('%s -> 405, Allow: POST, reason method', async (method) => {
    const w = world();
    const res = await handleTurn(request({ method }), ENV, w.deps);
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST');
    if (method !== 'HEAD') expect(await res.json()).toEqual({ iceServers: [], reason: 'method' });
    expect(w.calls).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['another site', 'https://evil.example'],
    ["the literal 'null' (opaque origin)", 'null'],
    ['same host, other scheme', 'http://r1.checkypoker.pages.dev'],
    ['same host, other port', 'https://r1.checkypoker.pages.dev:8443'],
    ['a sibling deployment', 'https://checkypoker.pages.dev'],
  ])('Origin %s -> 403 reason origin', async (_name, origin) => {
    const w = world();
    const { res, body } = await run(w, request({ origin }));
    expect(res.status).toBe(403);
    expect(body).toEqual({ iceServers: [], reason: 'origin' });
    expect(w.calls).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('method is checked before Origin (a GET without Origin is 405)', async () => {
    const res = await handleTurn(request({ method: 'GET', origin: null }), ENV, world().deps);
    expect(res.status).toBe(405);
  });
});

describe('503 not_configured: no upstream call', () => {
  const names = Object.keys(ENV) as (keyof typeof ENV)[];
  const without = (name: keyof typeof ENV): Env => Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== name));
  const cases: [string, Env][] = [
    ...names.map((n): [string, Env] => [`${n} missing`, without(n)]),
    ...names.map((n): [string, Env] => [`${n} empty`, { ...ENV, [n]: '' }]),
    ["TURN_KEY_ID with '/'", { ...ENV, TURN_KEY_ID: 'abc/../other' }],
    ["TURN_KEY_ID with '?'", { ...ENV, TURN_KEY_ID: 'abc?x=1' }],
    ['TURN_KEY_ID 65 chars', { ...ENV, TURN_KEY_ID: 'a'.repeat(65) }],
    ['CF_ACCOUNT_ID 65 chars', { ...ENV, CF_ACCOUNT_ID: 'a'.repeat(65) }],
    ['CF_ACCOUNT_ID with a space', { ...ENV, CF_ACCOUNT_ID: 'acct 1' }],
  ];
  it.each(cases)('%s -> 503', async (_name, env) => {
    const w = world();
    const { res, body } = await run(w, request(), env);
    expect(res.status).toBe(503);
    expect(body).toEqual({ iceServers: [], reason: 'not_configured' });
    expect(w.calls).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(warn.mock.calls[0]?.[0] as string)).toEqual({ turn: 'not_configured' });
  });

  it('64-char IDs with _ and - are accepted', async () => {
    const env = { ...ENV, TURN_KEY_ID: `${'a'.repeat(62)}_-`, CF_ACCOUNT_ID: `${'B'.repeat(62)}-_` };
    const { res } = await run(world(), request(), env);
    expect(res.status).toBe(200);
  });
});

describe('usage query: request shape', () => {
  it('POST to the GraphQL endpoint with the analytics token and the account-wide query (no keyId filter)', async () => {
    const w = world();
    await run(w);
    const [call] = w.usageCalls();
    expect(call?.init.method).toBe('POST');
    expect(call?.init.headers).toEqual({ Authorization: `Bearer ${ENV.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' });
    expect(call?.init.signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse(call?.init.body as string) as { query: string; variables: Record<string, string> };
    expect(sent.query).toBe(ACCOUNT_QUERY);
    for (const name of ['callsTurnUsageAdaptiveGroups', 'egressBytes', 'date_geq', 'date_leq', 'dimensions { keyId }', 'limit: 100']) expect(sent.query).toContain(name);
    expect(sent.query).not.toContain('$keyId');
    expect(sent.query).not.toMatch(/keyId\s*:/); // no filter on one key: a replaced or second key cannot reopen the cap
    expect(sent.variables).toEqual({ accountTag: ENV.CF_ACCOUNT_ID, dateFrom: '2026-11-01', dateTo: '2026-11-03' });
    expect(call?.init.body).not.toContain(ENV.TURN_KEY_ID);
  });

  it.each([
    ['last second of a month', '2026-11-30T23:59:59Z', '2026-11-01', '2026-11-30'],
    ['first second of the next month', '2026-12-01T00:00:00Z', '2026-12-01', '2026-12-01'],
    ['new year', '2027-01-01T00:00:00Z', '2027-01-01', '2027-01-01'],
  ])('UTC month window, %s', async (_name, at, from, to) => {
    const w = world({ now: Date.parse(at) });
    await run(w);
    const sent = JSON.parse(w.usageCalls()[0]?.init.body as string) as { variables: Record<string, string> };
    expect(sent.variables).toMatchObject({ dateFrom: from, dateTo: to });
  });
});

describe("503 usage_unknown: fail-closed, the early credential dropped, the 'unknown' marker cached for 15 s", () => {
  const bad: [string, () => Promise<Response>][] = [
    ['HTTP 500', () => Promise.resolve(answer(500, usageBody(0)))],
    ['HTTP 401 (token without Account Analytics)', () => Promise.resolve(answer(401, { errors: [{ message: 'unauthorized' }] }))],
    ['body is not JSON', () => Promise.resolve(new Response('<html>rate limited</html>', { status: 200 }))],
    ['errors not empty', () => Promise.resolve(answer(200, { data: null, errors: [{ message: 'limit exceeded' }] }))],
    ['errors not empty next to usable data (partial answer)', () => Promise.resolve(answer(200, { ...(usageBody(0) as object), errors: [{ message: 'partial' }] }))],
    ['errors is not an array', () => Promise.resolve(answer(200, { ...(usageBody(0) as object), errors: 'boom' }))],
    ['0 accounts', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [] } }, errors: null }))],
    ['2 accounts', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [] }, { callsTurnUsageAdaptiveGroups: [] }] } } }))],
    ['groups not an array', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: {} }] } } }))],
    ['groups missing', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [{}] } } }))],
    ['no data', () => Promise.resolve(answer(200, { errors: [] }))],
    ['body is an array', () => Promise.resolve(answer(200, [usageBody(0)]))],
    ['egressBytes negative', () => Promise.resolve(answer(200, usageBody(-1)))],
    ["egressBytes 'abc'", () => Promise.resolve(answer(200, usageBody('abc')))],
    ["egressBytes '1.5' (not all digits)", () => Promise.resolve(answer(200, usageBody('1.5')))],
    ["egressBytes ''", () => Promise.resolve(answer(200, usageBody('')))],
    ['egressBytes NaN', () => Promise.resolve(answer(200, usageBody(NaN)))],
    ['egressBytes Infinity', () => Promise.resolve(answer(200, usageBody(Infinity)))],
    ['egressBytes null', () => Promise.resolve(answer(200, usageBody(null)))],
    ['egressBytes missing', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ sum: {} }] }] } } }))],
    ['sum missing', () => Promise.resolve(answer(200, { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ dimensions: {} }] }] } } }))],
    ['one good group, one bad', () => Promise.resolve(answer(200, usageBody(5, 'x')))],
    ['a full page of 100 groups (may be cut short)', () => Promise.resolve(answer(200, usageBody(...Array<number>(100).fill(1))))],
    ['fetch rejects', () => Promise.reject(new TypeError('network'))],
  ];
  it.each(bad)('%s', async (_name, usage) => {
    const cache = memoryCache();
    const w = world({ usage, cache });
    const { res, body, text } = await run(w);
    expect(res.status).toBe(503);
    expect(body).toEqual({ iceServers: [], reason: 'usage_unknown' });
    expectDropped(w, text);
    // The marker, never a figure: the next 15 s answer without GraphQL (see "'unknown' marker" below).
    expect(w.pending).toHaveLength(2); // the shared lookup (R1-L29), then the marker put
    await Promise.all(w.pending);
    expect(cache.put).toHaveBeenCalledTimes(1);
    const [key, stored] = cache.put.mock.calls[0] as [string, Response];
    expect(key).toBe(KEY);
    expect(stored.headers.get('Cache-Control')).toBe('max-age=15');
    expect(await stored.clone().text()).toBe(`unknown:${NOW}`);
  });

  it('timeout: AbortSignal.timeout(2000) aborts a hanging query -> usage_unknown', async () => {
    const timers: { ms: number; ctrl: AbortController }[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const ctrl = new AbortController();
      timers.push({ ms, ctrl });
      return ctrl.signal;
    });
    const w = world({ usage: hang });
    const pending = handleTurn(request(), ENV, w.deps);
    await vi.waitFor(() => expect(timers).toHaveLength(2));
    expect(timers.map((t) => t.ms)).toEqual([2000, 1000]); // the usage query, and the issue call next to it
    timers[0]?.ctrl.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    const res = await pending;
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ iceServers: [], reason: 'usage_unknown' });
    expectDropped(w, text);
  });

  it('log line: status for a non-2xx answer; nothing else', async () => {
    await run(world({ usage: () => Promise.resolve(answer(500, {})) }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(warn.mock.calls[0]?.[0] as string)).toEqual({ turn: 'usage_unknown', status: 500 });
  });

  it('log line: the GraphQL message, secrets cut out, at most 200 chars', async () => {
    const message = `not authorized for account ${ENV.CF_ACCOUNT_ID} key ${ENV.TURN_KEY_ID} token ${ENV.CF_ANALYTICS_TOKEN} ${'x'.repeat(400)}`;
    await run(world({ usage: () => Promise.resolve(answer(200, { data: null, errors: [{ message }] })) }));
    const line = warn.mock.calls[0]?.[0] as string;
    const logged = JSON.parse(line) as { turn: string; status: number; gql: string };
    expect(logged.turn).toBe('usage_unknown');
    expect(logged.status).toBe(200);
    expect(logged.gql.startsWith('not authorized for account [redacted] key [redacted] token [redacted] x')).toBe(true);
    expect(logged.gql).toHaveLength(200);
    for (const s of SECRETS) expect(line).not.toContain(s);
  });
});

describe('cap: 500,000,000,000 bytes this UTC month, every TURN key on the account', () => {
  // groupsByKey answers a per-key query with that key's group only, so these two fail on a query that filters on
  // TURN_KEY_ID even if the exact-string check in "usage query: request shape" were loosened (R1-L31).
  it('two keys are summed: an old key at 300 GB and a new one at 200 GB close the cap together', async () => {
    const w = world({ usage: groupsByKey({ 'old-key': 300_000_000_000, [ENV.TURN_KEY_ID]: '200000000000' }) });
    const { body, text } = await run(w);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expectDropped(w, text);
  });

  it('R5: an old key at 900 GB and no group yet for the current key -> 503 cap_reached (a new key does not reopen the cap)', async () => {
    const w = world({ usage: groupsByKey({ 'old-key': 900_000_000_000 }) });
    const { body, text } = await run(w);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expectDropped(w, text);
    expect(JSON.parse(warn.mock.calls[0]?.[0] as string)).toEqual({ turn: 'cap_reached' });
  });

  it('the fake itself: a keyId filter (variable or literal) or a keyId variable narrows the answer to that key', async () => {
    const fake = groupsByKey({ a: 1, b: 2 });
    const keys = async (query: string, variables?: Record<string, unknown>): Promise<unknown> => {
      const body = (await (await fake({ body: JSON.stringify({ query, variables }) }, GRAPHQL)).json()) as {
        data: { viewer: { accounts: { callsTurnUsageAdaptiveGroups: { dimensions: { keyId: string } }[] }[] } };
      };
      return body.data.viewer.accounts[0]?.callsTurnUsageAdaptiveGroups.map((g) => g.dimensions.keyId);
    };
    expect(await keys(ACCOUNT_QUERY, {})).toEqual(['a', 'b']);
    expect(await keys(ACCOUNT_QUERY.replace('filter: {date_geq', 'filter: {keyId: $keyId, date_geq'), { keyId: 'b' })).toEqual(['b']);
    expect(await keys(ACCOUNT_QUERY.replace('filter: {date_geq', 'filter: {keyId: "a", date_geq'))).toEqual(['a']);
    expect(await keys(ACCOUNT_QUERY, { keyId: 'a' })).toEqual(['a']);
    expect(await keys(ACCOUNT_QUERY.replace('filter: {date_geq', 'filter: {keyId: $k, date_geq'), {})).toEqual([]); // unset = no key
  });

  it.each([
    ['499,999,999,999', [CAP - 1], 200],
    ['exactly 500e9', [CAP], 503],
    ['above', [CAP + 1], 503],
    ["the digit string '500000000000'", ['500000000000'], 503],
    ["the digit string '499999999999'", ['499999999999'], 200],
    ['two groups summing to 500e9', [250_000_000_000, 250_000_000_000], 503],
    ['empty group array = 0 bytes (no use yet this month)', [], 200],
    ['99 groups (one short of a full page) are summed', [...Array<number>(98).fill(1), CAP - 99], 200],
    ['99 groups reaching the cap', [...Array<number>(98).fill(1), CAP - 98], 503],
  ])('%s', async (_name, egress, status) => {
    const w = world({ usage: () => Promise.resolve(answer(200, usageBody(...egress))) });
    const { res, body, text } = await run(w);
    expect(res.status).toBe(status);
    if (status === 503) {
      expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
      expectDropped(w, text);
      expect(JSON.parse(warn.mock.calls[0]?.[0] as string)).toEqual({ turn: 'cap_reached' });
    } else {
      expect(w.issueCalls()).toHaveLength(1);
    }
  });
});

describe('usage cache (Cache API, 60 s, per data centre)', () => {
  const cachedValue = (text: string, key = KEY) => {
    const cache = memoryCache();
    cache.store.set(key, new Response(text));
    return cache;
  };

  it('miss: one GraphQL call, then a put through waitUntil (secret-derived key, max-age=60, "<bytes>:<writtenAt>")', async () => {
    const cache = memoryCache();
    const w = world({ cache, usage: () => Promise.resolve(answer(200, usageBody(123_456))) });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.pending).toHaveLength(3); // the shared lookup (R1-L29), the revoke sweep (a fresh figure, p8), then the put
    await Promise.all(w.pending);
    expect(cache.put).toHaveBeenCalledTimes(1);
    const [key, stored] = cache.put.mock.calls[0] as [string, Response];
    expect(key).toBe(KEY);
    expect(stored.headers.get('Cache-Control')).toBe('max-age=60');
    expect(await stored.clone().text()).toBe(`123456:${NOW}`);
  });

  it('the key never holds the raw IDs: /api/turn/__usage/<16 hex>/<YYYY-MM>, and other IDs give another tag', async () => {
    const cache = memoryCache();
    await run(world({ cache }));
    await run(world({ cache }), request(), { ...ENV, TURN_KEY_ID: 'turnKey_SECRET_rotated' });
    const keys = cache.match.mock.calls.map(([k]) => String(k));
    expect(keys[0]).toBe(KEY);
    expect(keys[1]).toMatch(/^https:\/\/r1\.checkypoker\.pages\.dev\/api\/turn\/__usage\/[0-9a-f]{16}\/2026-11$/);
    expect(keys[1]).not.toBe(KEY);
    for (const k of keys) for (const id of SECRETS) expect(k).not.toContain(id);
  });

  it('within the window GraphQL is called once for several requests', async () => {
    const cache = memoryCache();
    const w = world({ cache, usage: () => Promise.resolve(answer(200, usageBody(42))) });
    await run(w);
    await Promise.all(w.pending);
    await run(w);
    await run(w);
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.issueCalls()).toHaveLength(3);
  });

  it('hit: no GraphQL call, exactly one upstream call (the issue)', async () => {
    const cache = cachedValue(`1000:${NOW}`);
    const w = world({ cache });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    expect(w.calls).toHaveLength(1);
    expect(w.issueCalls()).toHaveLength(1);
    expect(w.pending).toHaveLength(1); // the shared lookup only (R1-L29): a hit is not written back
    await Promise.all(w.pending);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('a cached figure at the cap: 503 cap_reached with no upstream call at all', async () => {
    const w = world({ cache: cachedValue(`${CAP}:${NOW}`) });
    const { body } = await run(w);
    expect(body.reason).toBe('cap_reached');
    expect(w.calls).toHaveLength(0);
  });

  it.each([
    ['exactly 60 s old', `${CAP}:${NOW - 60_000}`],
    ['written this millisecond', `${CAP}:${NOW}`],
  ])('a figure %s is still believed', async (_name, text) => {
    const w = world({ cache: cachedValue(text) });
    expect((await run(w)).body.reason).toBe('cap_reached');
    expect(w.usageCalls()).toHaveLength(0);
  });

  // Each planted value would close the cap if believed; the real usage (0) must win instead.
  it.each([
    ['digits only (the old format)', String(CAP)],
    ['60,001 ms old (stale)', `${CAP}:${NOW - 60_001}`],
    ['1 ms in the future', `${CAP}:${NOW + 1}`],
    ['a year in the future (long max-age planted)', `${CAP}:${NOW + 31_536_000_000}`],
    ['not a number', `x:${NOW}`],
    ['empty', ''],
    ['negative', `-5:${NOW}`],
    ['exponent', `1e12:${NOW}`],
    ['decimal', `${CAP}.5:${NOW}`],
    ['trailing text', `${CAP}:${NOW}:x`],
    ['leading space', ` ${CAP}:${NOW}`],
    ['no timestamp', `${CAP}:`],
    ['timestamp not a number', `${CAP}:soon`],
  ])('a cached value (%s) is a miss -> GraphQL decides', async (_name, text) => {
    const w = world({ cache: cachedValue(text) });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    expect(w.usageCalls()).toHaveLength(1);
  });

  it('a digits-only value planted under the old guessable key (/api/turn/__usage/YYYY-MM) is never read', async () => {
    const cache = cachedValue('0', `${ORIGIN}/api/turn/__usage/2026-11`);
    const w = world({ cache, usage: () => Promise.resolve(answer(200, usageBody(950_000_000_000))) });
    const { body } = await run(w);
    expect(body.reason).toBe('cap_reached'); // the real 950 GB, not the planted 0
    expect(w.usageCalls()).toHaveLength(1);
    expect(cache.match).not.toHaveBeenCalledWith(`${ORIGIN}/api/turn/__usage/2026-11`);
  });

  it('the key follows the UTC month of now()', async () => {
    const cache = memoryCache();
    const w = world({ cache, now: Date.parse('2026-12-01T00:00:00Z') });
    await run(w);
    expect(cache.match).toHaveBeenCalledWith(`${ORIGIN}/api/turn/__usage/${TAG}/2026-12`);
  });

  it('match throws: proceed with GraphQL', async () => {
    const cache = memoryCache();
    cache.match.mockImplementation(() => Promise.reject(new Error('cache down')));
    const w = world({ cache });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    expect(w.usageCalls()).toHaveLength(1);
  });

  it('match throws synchronously: proceed with GraphQL', async () => {
    const cache = memoryCache();
    cache.match.mockImplementation(() => {
      throw new Error('cache down');
    });
    const { res } = await run(world({ cache }));
    expect(res.status).toBe(200);
  });

  it('put rejects: the response is still 200 and the waitUntil promise settles without an error', async () => {
    const cache = memoryCache();
    cache.put.mockImplementation(() => Promise.reject(new Error('quota')));
    const w = world({ cache });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    await expect(Promise.all(w.pending)).resolves.toBeDefined();
  });

  it('put throws synchronously: same', async () => {
    const cache = memoryCache();
    cache.put.mockImplementation(() => {
      throw new Error('quota');
    });
    const w = world({ cache });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    await expect(Promise.all(w.pending)).resolves.toBeDefined();
  });

  it('no cache (local / other runtime): GraphQL on every request, waitUntil gets the lookups and sweeps only (no put)', async () => {
    const w = world({ cache: null });
    await run(w);
    await run(w);
    expect(w.usageCalls()).toHaveLength(2);
    // Per request: its shared lookup (R1-L29), then the sweep of that fresh figure (p8); nothing to write.
    expect(w.pending).toHaveLength(4);
    await expect(Promise.all(w.pending)).resolves.toEqual([{ bytes: 0 }, undefined, { bytes: 0 }, undefined]);
  });
});

describe("the 'unknown' marker (15 s) and the in-isolate single-flight (F-3)", () => {
  const rateLimited = () => Promise.resolve(answer(429, { errors: [{ message: 'rate limited' }] }));

  it('after a 429: 0 GraphQL calls up to 15,000 ms later (503, log cached: true), a retry at 15,001 ms', async () => {
    const cache = memoryCache();
    const w = world({ cache, usage: rateLimited });
    expect((await run(w)).body.reason).toBe('usage_unknown');
    await Promise.all(w.pending);
    expect(w.usageCalls()).toHaveLength(1);
    warn.mockClear();

    for (const later of [0, 1, 7_500, 15_000]) {
      w.deps.now = () => NOW + later;
      const { res, body } = await run(w);
      expect(res.status, `+${later} ms`).toBe(503);
      expect(body).toEqual({ iceServers: [], reason: 'usage_unknown' });
    }
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.issueCalls()).toHaveLength(1); // the first request's dropped one; a marker hit asks for none
    expect(w.pending).toHaveLength(6); // 5 shared lookups (R1-L29, one per request) + the first request's marker put
    await Promise.all(w.pending);
    expect(cache.put).toHaveBeenCalledTimes(1); // a marker hit does not rewrite (and so extend) the marker
    expect(warn.mock.calls.map((args: unknown[]) => JSON.parse(args[0] as string) as unknown)).toEqual(Array(4).fill({ turn: 'usage_unknown', cached: true }));

    w.deps.now = () => NOW + 15_001;
    await run(w);
    expect(w.usageCalls()).toHaveLength(2);
  });

  it('a stale or future-dated marker is a miss', async () => {
    for (const text of [`unknown:${NOW - 15_001}`, `unknown:${NOW + 1}`, 'unknown', `UNKNOWN:${NOW}`]) {
      const cache = memoryCache();
      cache.store.set(KEY, new Response(text));
      const w = world({ cache });
      expect((await run(w)).res.status, text).toBe(200);
      expect(w.usageCalls(), text).toHaveLength(1);
    }
  });

  it('the marker clears once GraphQL answers again: the figure replaces it', async () => {
    const cache = memoryCache();
    let limited = true;
    const w = world({ cache, usage: () => (limited ? rateLimited() : Promise.resolve(answer(200, usageBody(42)))) });
    await run(w);
    await Promise.all(w.pending);
    limited = false;
    w.deps.now = () => NOW + 15_001;
    expect((await run(w)).res.status).toBe(200);
    await Promise.all(w.pending);
    expect(await cache.store.get(KEY)?.clone().text()).toBe(`42:${NOW + 15_001}`);
  });

  it.each([
    ['a cold cache', () => memoryCache()],
    ['no cache at all', () => null],
  ])('50 concurrent requests on %s make 1 GraphQL call and 50 issue calls', async (_name, makeCache) => {
    const w = world({ cache: makeCache() });
    const results = await Promise.all(Array.from({ length: 50 }, () => handleTurn(request(), ENV, w.deps)));
    expect(results.map((r) => r.status)).toEqual(Array(50).fill(200));
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.issueCalls()).toHaveLength(50); // every visitor still gets a credential of their own
  });

  it('50 concurrent requests while GraphQL is rate-limited: 1 call, 50 x 503, one marker written', async () => {
    const cache = memoryCache();
    const w = world({ cache, usage: rateLimited });
    const results = await Promise.all(Array.from({ length: 50 }, () => handleTurn(request(), ENV, w.deps)));
    expect(results.map((r) => r.status)).toEqual(Array(50).fill(503));
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.pending).toHaveLength(2); // the one shared lookup (R1-L29) + the one marker put
    await Promise.all(w.pending);
    expect(cache.put).toHaveBeenCalledTimes(1);
  });

  it('the shared lookup ends with its call: a later request (no cache) asks GraphQL again', async () => {
    const w = world({ cache: null });
    await Promise.all([run(w), run(w), run(w)]);
    expect(w.usageCalls()).toHaveLength(1);
    await run(w);
    expect(w.usageCalls()).toHaveLength(2);
  });

  it('a lookup that throws (cache key cannot be derived) settles as usage_unknown and is not left in flight', async () => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(new Error('no digest'));
    const w = world({ cache: memoryCache() });
    const { body } = await run(w);
    expect(body).toEqual({ iceServers: [], reason: 'usage_unknown' });
    expect(w.calls).toHaveLength(0);
    await expect(w.pending[0]).resolves.toEqual({ bytes: null }); // waitUntil never gets a rejection
    expect((await run(w)).res.status).toBe(200);
  });

  it('R1-L29: 3 concurrent requests -> exactly 1 waitUntil call, made by the starter, with the in-flight lookup', async () => {
    let answerGraphql: (res: Response) => void = () => undefined;
    const w = world({ cache: null, usage: () => new Promise<Response>((resolve) => (answerGraphql = resolve)) });
    const requests = [1, 2, 3].map(() => handleTurn(request(), ENV, w.deps));
    // Handed over before the starter's first await; the two that joined hand over nothing.
    const handedOver = w.pending.length;
    const [flight] = w.pending;
    let settled = false;
    void flight?.then(() => (settled = true));
    await vi.waitFor(() => expect(w.usageCalls()).toHaveLength(1));
    const settledBeforeAnswer = settled;
    // Answered before any assertion, so a failure here cannot leave the lookup in the module-level map.
    answerGraphql(answer(200, usageBody(42)));
    const statuses = (await Promise.all(requests)).map((r) => r.status);
    expect(handedOver).toBe(1);
    expect(settledBeforeAnswer).toBe(false); // pending exactly as long as the shared GraphQL call
    await expect(flight).resolves.toEqual({ bytes: 42 }); // the lookup's own result, the value all three share
    expect(statuses).toEqual([200, 200, 200]);
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.pending).toHaveLength(2); // + the starter's one sweep, handed over once the figure came back (p8)
    expect(w.topCalls()).toHaveLength(1);
  });

  it('R1-L30: a lookup whose cache.match never settles ends as usage_unknown at 2,200 ms with its joiners; +2,300 ms looks up afresh', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const cache = memoryCache();
    cache.match.mockImplementationOnce(() => new Promise<undefined>(() => undefined)); // only the first read hangs
    const w = world({ cache });
    const ended: Response[] = [];
    void handleTurn(request(), ENV, w.deps).then((r) => ended.push(r));
    await vi.advanceTimersByTimeAsync(1_000);
    void handleTurn(request(), ENV, w.deps).then((r) => ended.push(r)); // joins the stuck lookup
    await vi.advanceTimersByTimeAsync(1_199); // 2,199 ms
    expect(ended).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1); // 2,200 ms = USAGE_TIMEOUT_MS + 200
    expect(ended.map((r) => r.status)).toEqual([503, 503]);
    expect(await Promise.all(ended.map((r) => r.json()))).toEqual(Array(2).fill({ iceServers: [], reason: 'usage_unknown' }));
    expect(warn.mock.calls.map((args: unknown[]) => JSON.parse(args[0] as string) as unknown)).toEqual(Array(2).fill({ turn: 'usage_unknown' }));
    expect(w.usageCalls()).toHaveLength(0); // it never got past the cache read
    expect(w.pending).toHaveLength(1);
    await expect(w.pending[0]).resolves.toEqual({ bytes: null }); // waitUntil holds the starter no longer than that

    await vi.advanceTimersByTimeAsync(100);
    w.deps.now = () => NOW + 2_300;
    const later = await run(w);
    expect(later.res.status).toBe(200);
    expect(w.usageCalls()).toHaveLength(1); // the fresh lookup's own call
    expect(cache.match).toHaveBeenCalledTimes(2);
    expect(w.issueCalls()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0); // a settled lookup clears its deadline timer
  });
});

describe('a cache miss requests the credential next to the usage query (2026-12-24)', () => {
  /** A usage query the test answers by hand. */
  function heldUsage() {
    const held: { answer: (res: Response) => void } = { answer: () => undefined };
    const usage: Upstream = () => new Promise<Response>((resolve) => (held.answer = resolve));
    return { held, usage };
  }

  it('the issue call starts while the usage query is still running, and its one credential is the answer', async () => {
    const { held, usage } = heldUsage();
    const w = world({ usage, cache: memoryCache() });
    const pending = run(w);
    await vi.waitFor(() => expect(w.issueCalls()).toHaveLength(1));
    const before = w.calls.map((c) => (c.url === GRAPHQL ? 'usage' : 'issue'));
    held.answer(answer(200, usageBody(42)));
    const { res, body } = await pending;
    expect(before).toEqual(['usage', 'issue']);
    expect(res.status).toBe(200);
    expect(body.iceServers).toEqual([{ urls: DOC_TURN_URLS, ...CRED }]);
    expect(w.issueCalls()).toHaveLength(1); // not asked for a second time
  });

  it('nothing is answered before the figure is known, however early the credential came', async () => {
    const { held, usage } = heldUsage();
    const w = world({ usage });
    let ended = false;
    const pending = run(w).then((r) => ((ended = true), r));
    await vi.waitFor(() => expect(w.issueCalls()).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const early = ended;
    held.answer(answer(200, usageBody(CAP)));
    const { body, text } = await pending;
    expect(early).toBe(false);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expectDropped(w, text);
  });

  it.each([
    ['cap_reached', () => Promise.resolve(answer(200, usageBody(CAP)))],
    ['usage_unknown', () => Promise.resolve(answer(500, {}))],
  ])('%s does not wait for an issue call that hangs', async (reason, usage) => {
    const w = world({ usage, issue: () => new Promise<Response>(() => undefined) });
    const { body } = await run(w);
    expect(body).toEqual({ iceServers: [], reason });
  });

  it('a refused request whose early issue call fails: the refusal is the answer and the only log line', async () => {
    const w = world({ usage: usageAt(CAP), issue: () => Promise.reject(new TypeError('network')) });
    const { body } = await runAll(w);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expect(warn.mock.calls.map((args: unknown[]) => JSON.parse(args[0] as string) as unknown)).toEqual([{ turn: 'cap_reached' }]);
  });

  it.each([
    ['a figure over the cap', `${CAP}:${NOW}`, 503, 0],
    ["the 'unknown' marker", `unknown:${NOW}`, 503, 0],
    ['a figure under the cap', `5:${NOW}`, 200, 1],
  ])('a cache hit asks for a credential only after the check: %s', async (_name, stored, status, issues) => {
    const cache = memoryCache();
    cache.store.set(KEY, new Response(stored));
    const w = world({ cache });
    const { res } = await run(w);
    expect(res.status).toBe(status);
    expect(w.calls).toHaveLength(issues);
    expect(w.issueCalls()).toHaveLength(issues);
  });

  it('requests that join a running lookup ask only once it has a figure, one credential each', async () => {
    const { held, usage } = heldUsage();
    const w = world({ usage });
    const requests = [1, 2, 3].map(() => handleTurn(request(), ENV, w.deps));
    await vi.waitFor(() => expect(w.issueCalls()).toHaveLength(1)); // the starter's
    await new Promise((resolve) => setTimeout(resolve, 5));
    const whileRunning = w.issueCalls().length;
    held.answer(answer(200, usageBody(42)));
    const statuses = (await Promise.all(requests)).map((r) => r.status);
    expect(whileRunning).toBe(1);
    expect(statuses).toEqual([200, 200, 200]);
    expect(w.issueCalls()).toHaveLength(3);
  });
});

describe('503 upstream_error: issuing failed or nothing usable', () => {
  const bad: [string, () => Promise<Response>, number | undefined][] = [
    ['HTTP 500', () => Promise.resolve(answer(500, ISSUED)), 500],
    ['HTTP 401 (bad TURN token)', () => Promise.resolve(answer(401, { error: 'unauthorized' })), 401],
    ['HTTP 404 (TURN key deleted: the manual kill switch)', () => Promise.resolve(answer(404, {})), 404],
    ['body is not JSON', () => Promise.resolve(new Response('not json', { status: 201 })), 201],
    ['stun only', () => Promise.resolve(answer(201, { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'], ...CRED }] })), 201],
    ['TURN only on port 53', () => Promise.resolve(answer(201, { iceServers: [{ urls: ['turn:turn.cloudflare.com:53?transport=udp', 'turn:turn.cloudflare.com:53'], ...CRED }] })), 201],
    ['empty username', () => Promise.resolve(answer(201, { iceServers: [{ urls: DOC_TURN_URLS, username: '', credential: 'c' }] })), 201],
    ['credential missing', () => Promise.resolve(answer(201, { iceServers: [{ urls: DOC_TURN_URLS, username: 'u' }] })), 201],
    ['credential not a string', () => Promise.resolve(answer(201, { iceServers: [{ urls: DOC_TURN_URLS, username: 'u', credential: 7 }] })), 201],
    ['iceServers missing', () => Promise.resolve(answer(201, {})), 201],
    ['iceServers not an array', () => Promise.resolve(answer(201, { iceServers: { urls: DOC_TURN_URLS, ...CRED } })), 201],
    ['urls a number', () => Promise.resolve(answer(201, { iceServers: [{ urls: 3478, ...CRED }] })), 201],
    ['fetch rejects', () => Promise.reject(new TypeError('network')), undefined],
  ];
  it.each(bad)('%s', async (_name, issue, status) => {
    const w = world({ issue });
    const { res, body } = await run(w);
    expect(res.status).toBe(503);
    expect(body).toEqual({ iceServers: [], reason: 'upstream_error' });
    expect(w.issueCalls()).toHaveLength(1); // no retry
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(warn.mock.calls[0]?.[0] as string)).toEqual(status === undefined ? { turn: 'upstream_error' } : { turn: 'upstream_error', status });
  });

  it('timeout: AbortSignal.timeout(1000) aborts a hanging issue call -> upstream_error, no retry', async () => {
    const timers: { ms: number; ctrl: AbortController }[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const ctrl = new AbortController();
      timers.push({ ms, ctrl });
      return ctrl.signal;
    });
    const w = world({ issue: hang });
    const pending = handleTurn(request(), ENV, w.deps);
    await vi.waitFor(() => expect(timers).toHaveLength(3)); // usage (2000), issue (1000), then the sweep's top query (2000)
    expect(timers.map((t) => t.ms)).toEqual([2000, 1000, 2000]);
    timers[1]?.ctrl.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    const res = await pending;
    expect(await res.json()).toEqual({ iceServers: [], reason: 'upstream_error' });
    expect(w.issueCalls()).toHaveLength(1);
  });
});

describe('every response: headers, and nothing secret anywhere', () => {
  /** One request per outcome; returns the responses and every upstream call. */
  async function everyOutcome(extraHeaders: Record<string, string> = {}) {
    const outcomes: { name: string; w: ReturnType<typeof world>; req: Request; env: Env }[] = [
      { name: '200', w: world(), req: request({ headers: extraHeaders }), env: ENV },
      { name: '403', w: world(), req: request({ origin: 'https://evil.example', headers: extraHeaders }), env: ENV },
      { name: '405', w: world(), req: request({ method: 'GET', headers: extraHeaders }), env: ENV },
      { name: '503 not_configured', w: world(), req: request({ headers: extraHeaders }), env: { ...ENV, CF_ACCOUNT_ID: '' } },
      { name: '503 usage_unknown', w: world({ usage: () => Promise.resolve(answer(200, { errors: [{ message: `bad ${ENV.CF_ANALYTICS_TOKEN}` }] })) }), req: request({ headers: extraHeaders }), env: ENV },
      { name: '503 cap_reached', w: world({ usage: () => Promise.resolve(answer(200, usageBody(CAP))) }), req: request({ headers: extraHeaders }), env: ENV },
      { name: '503 upstream_error', w: world({ issue: () => Promise.resolve(answer(403, { detail: `token ${ENV.TURN_KEY_API_TOKEN} rejected` })) }), req: request({ headers: extraHeaders }), env: ENV },
    ];
    const results = [];
    for (const o of outcomes) {
      const res = await handleTurn(o.req, o.env, o.w.deps);
      results.push({ name: o.name, res, text: await res.text(), calls: o.w.calls });
    }
    return results;
  }

  it('JSON + no-store + nosniff on every status; no CORS header', async () => {
    const results = await everyOutcome();
    expect(results.map((r) => r.res.status)).toEqual([200, 403, 405, 503, 503, 503, 503]);
    for (const { name, res } of results) {
      expect(res.headers.get('Content-Type'), name).toBe('application/json; charset=utf-8');
      expect(res.headers.get('Cache-Control'), name).toBe('no-store');
      expect(res.headers.get('X-Content-Type-Options'), name).toBe('nosniff');
      expect([...res.headers.keys()].filter((h) => h.startsWith('access-control-')), name).toEqual([]);
    }
  });

  it('no token, key ID or account ID in any body, header or log line; credentials only in their 200 fields', async () => {
    const results = await everyOutcome();
    for (const { name, res, text } of results) {
      const headers = JSON.stringify([...res.headers.entries()]);
      for (const s of SECRETS) {
        expect(text, name).not.toContain(s);
        expect(headers, name).not.toContain(s);
      }
      const parsed = JSON.parse(text) as { iceServers: Record<string, unknown>[] };
      const stripped = JSON.stringify({ ...parsed, iceServers: parsed.iceServers.map(({ urls }) => ({ urls })) });
      expect(stripped, name).not.toContain(CRED.username);
      expect(stripped, name).not.toContain(CRED.credential);
    }
    const lines = warn.mock.calls.map((args: unknown[]) => JSON.stringify(args));
    expect(lines).toHaveLength(4); // the four 503s, nothing for 200 / 403 / 405
    for (const line of lines) {
      for (const s of [...SECRETS, CRED.username, CRED.credential, ORIGIN]) expect(line).not.toContain(s);
    }
  });

  it('the client IP (CF-Connecting-IP, X-Forwarded-For, X-Real-IP) never reaches an upstream call, a body or a log', async () => {
    const results = await everyOutcome({ 'CF-Connecting-IP': CLIENT_IP, 'X-Forwarded-For': `${CLIENT_IP}, 10.0.0.1`, 'X-Real-IP': CLIENT_IP });
    const upstream = results.flatMap((r) => r.calls);
    expect(upstream.length).toBeGreaterThan(0);
    for (const call of upstream) expect(JSON.stringify(call)).not.toContain(CLIENT_IP);
    for (const { text } of results) expect(text).not.toContain(CLIENT_IP);
    for (const args of warn.mock.calls) expect(JSON.stringify(args)).not.toContain(CLIENT_IP);
  });
});

describe('onRequest (the Pages entry)', () => {
  /**
   * A fetch that, like workerd's, throws "Illegal invocation" unless called as a plain function. `seen` names a GraphQL
   * call by its operation (TurnEgress, TurnTopUsers — an empty top list) and any other call by its URL.
   */
  function workerdLikeFetch() {
    const seen: string[] = [];
    const impl = vi.fn(function (this: unknown, input: string, init: RequestInit): Promise<Response> {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      if (input !== GRAPHQL) {
        seen.push(input);
        return Promise.resolve(answer(201, ISSUED));
      }
      seen.push(operation(init));
      return Promise.resolve(answer(200, operation(init) === 'TurnTopUsers' ? topBody() : usageBody(7)));
    });
    return { impl, seen };
  }

  it('passes request, env and waitUntil through, wraps fetch as a plain call, uses caches.default', async () => {
    const f = workerdLikeFetch();
    vi.stubGlobal('fetch', f.impl);
    const cache = memoryCache();
    vi.stubGlobal('caches', { default: cache });
    const waits: Promise<unknown>[] = [];
    const waitUntil = vi.fn((p: Promise<unknown>) => void waits.push(p));
    const res = await onRequest({ request: request(), env: ENV, waitUntil });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ iceServers: [{ urls: DOC_TURN_URLS, ...CRED }] });
    // The sweep's top query starts as soon as the fresh figure is back, before the issue call (it is not awaited).
    expect(f.seen).toEqual(['TurnEgress', ISSUE_URL, 'TurnTopUsers']);
    expect(waitUntil).toHaveBeenCalledTimes(3); // the shared lookup (R1-L29), the sweep (p8), then the put
    await Promise.all(waits);
    expect(cache.put).toHaveBeenCalledTimes(1);
    // Second request in the same "data centre": the usage comes from caches.default, so no sweep either.
    await onRequest({ request: request(), env: ENV, waitUntil });
    expect(f.seen.filter((u) => u === 'TurnEgress')).toHaveLength(1);
    expect(f.seen.filter((u) => u === 'TurnTopUsers')).toHaveLength(1);
    expect(waitUntil).toHaveBeenCalledTimes(4); // its own lookup (a cache hit), no sweep, no put
  });

  it('without a global caches (node, other runtimes) it still issues', async () => {
    const f = workerdLikeFetch();
    vi.stubGlobal('fetch', f.impl);
    expect(typeof caches).toBe('undefined');
    const res = await onRequest({ request: request(), env: ENV, waitUntil: () => undefined });
    expect(res.status).toBe(200);
  });

  it('a non-POST is answered by the function itself (405), not left to static assets', async () => {
    const res = await onRequest({ request: request({ method: 'GET' }), env: ENV, waitUntil: () => undefined });
    expect(res.status).toBe(405);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Ladder step 1.5: the revoke sweep (contract routes.v1 functions.api_turn.revoke_sweep, 1.0.4-p8; story 5-1 AC-11).
// Every Cloudflare answer is a fake; the usernames below are made up. REAL_SHAPE has the shape of
// Cloudflare's own, as measured on 2026-12-23 (U-3): 82 chars of [A-Za-z0-9_-] with one '.' in between.
// ---------------------------------------------------------------------------------------------------------------
// The exact contract string (revoke_sweep.top_graphql = ADR-0006 ladder step 1.5).
const TOP_QUERY =
  'query TurnTopUsers($accountTag: string, $keyId: string, $dateFrom: Date, $dateTo: Date) { viewer { accounts(filter: {accountTag: $accountTag}) { callsTurnUsageAdaptiveGroups(limit: 40, filter: {keyId: $keyId, date_geq: $dateFrom, date_leq: $dateTo}, orderBy: [sum_egressBytes_DESC]) { dimensions { username } sum { egressBytes } } } } }';
const GB = 1_000_000_000;
const user = (i: number): string => `u${String(i).padStart(3, '0')}-SECRETUSER`;
const REAL_SHAPE = `${'aB3_'.repeat(10)}.${'x-9Z'.repeat(10)}q`;
const topAnswer = (...rows: [unknown, unknown][]): Upstream => () => Promise.resolve(answer(200, topBody(...rows)));
const usageAt = (bytes: number): Upstream => () => Promise.resolve(answer(200, usageBody(bytes)));
/** Runs one request and waits for everything it handed to waitUntil (lookup, sweep, cache put). */
async function runAll(w: ReturnType<typeof world>, req: Request = request(), env: Env = ENV) {
  const out = await run(w, req, env);
  await Promise.all(w.pending);
  return out;
}
const sweepLines = (): Record<string, unknown>[] =>
  warn.mock.calls.map((args: unknown[]) => JSON.parse(args[0] as string) as Record<string, unknown>).filter((l: Record<string, unknown>) => l.turn === 'revoke');
const revokedUsers = (w: ReturnType<typeof world>): string[] => w.revokeCalls().map((c) => /\/credentials\/([^/]+)\/revoke$/.exec(c.url)?.[1] ?? '?');

describe('revoke sweep: when it starts (AC-11 ①)', () => {
  const heavy = topAnswer([user(1), 5 * GB]);

  it('a fresh figure (cache miss) starts exactly one sweep: one top query', async () => {
    const w = world({ top: heavy });
    const { res } = await runAll(w);
    expect(res.status).toBe(200);
    expect(w.topCalls()).toHaveLength(1);
    expect(revokedUsers(w)).toEqual([user(1)]);
  });

  it.each([
    ['a cached figure', () => world({ top: heavy, cache: (() => { const c = memoryCache(); c.store.set(KEY, new Response(`5:${NOW}`)); return c; })() })],
    ["the cached 'unknown' marker", () => world({ top: heavy, cache: (() => { const c = memoryCache(); c.store.set(KEY, new Response(`unknown:${NOW}`)); return c; })() })],
    ['a failed usage query (usage_unknown)', () => world({ top: heavy, usage: () => Promise.resolve(answer(500, {})) })],
  ])('%s: no top query, no revoke, no sweep promise', async (_name, make) => {
    const w = make();
    await runAll(w);
    expect(w.topCalls()).toHaveLength(0);
    expect(w.revokeCalls()).toHaveLength(0);
    expect(w.pending.every((p) => p !== undefined)).toBe(true);
    expect(await Promise.all(w.pending)).not.toContain(undefined); // a sweep resolves to undefined; lookups and puts do not
  });

  it.each([
    ['not_configured', request(), { ...ENV, CF_ACCOUNT_ID: '' }],
    ['403', request({ origin: 'https://evil.example' }), ENV],
    ['405', request({ method: 'GET' }), ENV],
  ])('%s: no upstream call at all, so no sweep', async (_name, req, env) => {
    const w = world({ top: heavy });
    await handleTurn(req, env, w.deps);
    expect(w.calls).toHaveLength(0);
    expect(w.pending).toHaveLength(0);
  });

  it('5 concurrent misses in one isolate: 1 usage query, 1 top query; the 4 that joined start none', async () => {
    const w = world({ top: heavy });
    const results = await Promise.all(Array.from({ length: 5 }, () => handleTurn(request(), ENV, w.deps)));
    await Promise.all(w.pending);
    expect(results.map((r) => r.status)).toEqual(Array(5).fill(200));
    expect(w.usageCalls()).toHaveLength(1);
    expect(w.topCalls()).toHaveLength(1);
    expect(w.revokeCalls()).toHaveLength(1);
    expect(w.pending).toHaveLength(2); // the starter's lookup and its one sweep (no cache: no put)
  });
});

describe('revoke sweep: targets (AC-11 ② ③)', () => {
  it("'over' mode (under the cap): only egress above 1,000,000,000 is revoked; the response equals an empty-list run", async () => {
    const rows: [unknown, unknown][] = [[user(1), 5e9], [user(2), 1_000_000_001], [user(3), 1_000_000_000], [user(4), 120_000_000], [user(5), 0]];
    const w = world({ top: topAnswer(...rows) });
    const swept = await runAll(w);
    const quiet = await runAll(world());
    expect(revokedUsers(w)).toEqual([user(1), user(2)]);
    expect(swept.res.status).toBe(quiet.res.status);
    expect(swept.text).toBe(quiet.text);
    expect([...swept.res.headers.entries()]).toEqual([...quiet.res.headers.entries()]);
  });

  it("'over' mode: a digit string '1000000001' counts as bytes too", async () => {
    const w = world({ top: topAnswer([user(1), '1000000001'], [user(2), '1000000000']) });
    await runAll(w);
    expect(revokedUsers(w)).toEqual([user(1)]);
  });

  it("'all' mode (the fresh figure is at the cap): every row with egress > 0; the response stays 503 cap_reached with no credential", async () => {
    const top = topAnswer([user(1), 3e9], [user(2), 5e8], [user(3), 1], [user(4), 0]);
    const w = world({ usage: usageAt(CAP), top });
    const { body, text } = await runAll(w);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expectDropped(w, text);
    expect(revokedUsers(w)).toEqual([user(1), user(2), user(3)]);
  });

  it("the same top list one byte under the cap is 'over' mode: one revoke", async () => {
    const top = topAnswer([user(1), 3e9], [user(2), 5e8], [user(3), 1], [user(4), 0]);
    const w = world({ usage: usageAt(CAP - 1), top });
    await runAll(w);
    expect(revokedUsers(w)).toEqual([user(1)]);
    expect(w.issueCalls()).toHaveLength(1);
  });
});

describe('revoke sweep: the username check (AC-11 ④)', () => {
  it('a username that is not 1-256 of [A-Za-z0-9._-], or is a dot segment, is never put in a URL; it is skipped and counted, the valid rows are revoked', async () => {
    const bad: unknown[] = ['a/b', '.', '..', '../x', 'a./b', 'x?y', '%2F', 'a b', '', 'x'.repeat(257), null, 42, 'é', 'a#b', `${'a'}\n`];
    const good = ['z', 'Z'.repeat(256), `A_b-9`, 'a.b', '...', REAL_SHAPE];
    const w = world({ top: topAnswer(...bad.map((u): [unknown, unknown] => [u, 9 * GB]), ...good.map((u): [unknown, unknown] => [u, 9 * GB])) });
    await runAll(w);
    expect(w.revokeCalls().map((c) => c.url)).toEqual(good.map(revokeUrl));
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: good.length, ok: good.length, skipped: bad.length }]);
  });

  it("U-3 regression: a username of Cloudflare's real shape (82 chars with a '.') is revoked, not skipped, in both modes", async () => {
    expect(REAL_SHAPE).toHaveLength(82);
    for (const usage of [CAP - 1, CAP]) {
      warn.mockClear();
      const w = world({ usage: usageAt(usage), top: topAnswer([REAL_SHAPE, 9 * GB]) });
      await runAll(w);
      expect(w.revokeCalls().map((c) => c.url)).toEqual([revokeUrl(REAL_SHAPE)]);
      expect(sweepLines()).toEqual([{ turn: 'revoke', n: 1, ok: 1 }]);
    }
  });

  it('no accepted username changes the path once the URL is parsed (dot segments, separators)', async () => {
    const w = world({ top: topAnswer(...['.', '..', '...', 'a..b', '.a', 'a.', REAL_SHAPE].map((u): [unknown, unknown] => [u, 9 * GB])) });
    await runAll(w);
    expect(revokedUsers(w)).toEqual(['...', 'a..b', '.a', 'a.', REAL_SHAPE]);
    for (const c of w.revokeCalls()) expect(new URL(c.url).href).toBe(c.url);
  });

  it('a row with no dimensions, no username or not an object is skipped too', async () => {
    const odd = { data: { viewer: { accounts: [{ callsTurnUsageAdaptiveGroups: [{ sum: { egressBytes: 9e9 } }, { dimensions: {}, sum: { egressBytes: 9e9 } }, 'row', null] }] } } };
    const w = world({ top: () => Promise.resolve(answer(200, odd)) });
    await runAll(w);
    expect(w.revokeCalls()).toHaveLength(0);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 0, ok: 0, skipped: 4 }]);
  });
});

describe('revoke sweep: shape and budget (AC-11 ⑤)', () => {
  it('40 rows all over 1 GB under the cap: 43 fetches in all (usage 1, top 1, issue 1, revoke 40)', async () => {
    const w = world({ top: topAnswer(...Array.from({ length: 40 }, (_, i): [unknown, unknown] => [user(i), 2 * GB + i])) });
    const { res } = await runAll(w);
    expect(res.status).toBe(200);
    expect(w.calls).toHaveLength(43);
    expect([w.usageCalls().length, w.topCalls().length, w.issueCalls().length, w.revokeCalls().length]).toEqual([1, 1, 1, 40]);
    expect(new Set(revokedUsers(w)).size).toBe(40);
  });

  it('41 rows do not match the query: no revoke, one log line with the status', async () => {
    const w = world({ top: topAnswer(...Array.from({ length: 41 }, (_, i): [unknown, unknown] => [user(i), 2 * GB])) });
    await runAll(w);
    expect(w.revokeCalls()).toHaveLength(0);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 0, ok: 0, status: 200 }]);
  });

  const env = (groups: unknown) => ({ data: { viewer: { accounts: groups } }, errors: null });
  it.each([
    ['HTTP 500 (body not read)', () => Promise.resolve(answer(500, topBody([user(1), 9 * GB]))), { status: 500 }],
    ['HTTP 429', () => Promise.resolve(answer(429, {})), { status: 429 }],
    ['body is not JSON', () => Promise.resolve(new Response('<html>rate limited</html>', { status: 200 })), { status: 200 }],
    ['errors not empty', () => Promise.resolve(answer(200, { data: null, errors: [{ message: 'limit exceeded' }] })), { status: 200, gql: 'limit exceeded' }],
    ['errors next to usable rows', () => Promise.resolve(answer(200, { ...(topBody([user(1), 9 * GB]) as object), errors: [{ message: 'partial' }] })), { status: 200, gql: 'partial' }],
    ['0 accounts', () => Promise.resolve(answer(200, env([]))), { status: 200 }],
    ['2 accounts', () => Promise.resolve(answer(200, env([{ callsTurnUsageAdaptiveGroups: [] }, { callsTurnUsageAdaptiveGroups: [] }]))), { status: 200 }],
    ['groups not an array', () => Promise.resolve(answer(200, env([{ callsTurnUsageAdaptiveGroups: {} }]))), { status: 200 }],
    ['body is an array', () => Promise.resolve(answer(200, [topBody()])), { status: 200 }],
    ['fetch rejects', () => Promise.reject(new TypeError('network')), {}],
  ])('top answer %s: no revoke, one log line, the response unchanged', async (_name, top, detail) => {
    const w = world({ top: top as Upstream });
    const { res } = await runAll(w);
    expect(res.status).toBe(200);
    expect(w.revokeCalls()).toHaveLength(0);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 0, ok: 0, ...detail }]);
  });

  it("a row's egressBytes 'abc', -1, missing or NaN: only that row is skipped, the others are judged", async () => {
    const rows: [unknown, unknown][] = [[user(1), 'abc'], [user(2), -1], [user(3), undefined], [user(4), NaN], [user(5), 2 * GB], [user(6), 10]];
    const w = world({ top: topAnswer(...rows) });
    await runAll(w);
    expect(revokedUsers(w)).toEqual([user(5)]);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 1, ok: 1, skipped: 4 }]);
  });
});

describe('revoke sweep: request shapes', () => {
  it('top query: POST to GraphQL, the analytics token, exactly {accountTag, keyId, dateFrom, dateTo}, the contract query string', async () => {
    const w = world();
    await runAll(w);
    const [call] = w.topCalls();
    expect(call?.init.method).toBe('POST');
    expect(call?.init.headers).toEqual({ Authorization: `Bearer ${ENV.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' });
    expect(call?.init.signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse(call?.init.body as string) as { query: string; variables: Record<string, string> };
    expect(sent.query).toBe(TOP_QUERY);
    expect(sent.variables).toEqual({ accountTag: ENV.CF_ACCOUNT_ID, keyId: ENV.TURN_KEY_ID, dateFrom: '2026-11-02', dateTo: '2026-11-03' });
  });

  it.each([
    ['first second of a month', '2026-12-01T00:00:00Z', '2026-11-30', '2026-12-01'],
    ['new year', '2027-01-01T05:00:00Z', '2026-12-31', '2027-01-01'],
    ['last second of a day', '2026-12-22T23:59:59Z', '2026-12-21', '2026-12-22'],
    ['leap day', '2028-03-01T00:00:00Z', '2028-02-29', '2028-03-01'],
  ])('UTC yesterday..today, %s', async (_name, at, from, to) => {
    const w = world({ now: Date.parse(at) });
    await runAll(w);
    const sent = JSON.parse(w.topCalls()[0]?.init.body as string) as { variables: Record<string, string> };
    expect(sent.variables).toMatchObject({ dateFrom: from, dateTo: to });
    // The usage query keeps its own month window (the top list does not follow the month).
    const usage = JSON.parse(w.usageCalls()[0]?.init.body as string) as { variables: Record<string, string> };
    expect(usage.variables.dateTo).toBe(to);
  });

  it('revoke: POST, the TURN token only, no body, one shared signal for every call, each username once (no retry)', async () => {
    const w = world({ top: topAnswer([user(1), 9 * GB], [user(2), 8 * GB], [user(3), 7 * GB]), revoke: () => Promise.resolve(answer(500, {})) });
    await runAll(w);
    const calls = w.revokeCalls();
    expect(calls.map((c) => c.url)).toEqual([user(1), user(2), user(3)].map(revokeUrl));
    for (const c of calls) {
      expect(c.init.method).toBe('POST');
      expect(c.init.headers).toEqual({ Authorization: `Bearer ${ENV.TURN_KEY_API_TOKEN}` });
      expect(c.init.body).toBeUndefined();
      expect(c.init.signal).toBeInstanceOf(AbortSignal);
      expect(c.init.signal).toBe(calls[0]?.init.signal);
    }
  });

  it('a revoke answer body is never read, only cancelled', async () => {
    const cancel = vi.fn(() => Promise.reject(new Error('already closed')));
    const json = vi.fn();
    const res = { ok: false, status: 204, body: { cancel }, json, text: json } as unknown as Response;
    const w = world({ top: topAnswer([user(1), 9 * GB]), revoke: () => Promise.resolve(res) });
    await runAll(w);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(json).not.toHaveBeenCalled();
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 1, ok: 1 }]); // a rejecting cancel() is absorbed
  });
});

describe('revoke sweep: failures never reach the response (AC-11 ⑥)', () => {
  const rows: [unknown, unknown][] = [[user(1), 9 * GB], [user(2), 9 * GB], [user(3), 9 * GB], [user(4), 9 * GB], [user(5), 9 * GB], [user(6), 9 * GB]];

  it('revoke answers 204 · 200 · 404 · 500 · reject · never (aborted by the shared 10,000 ms deadline): same response, ok = the 204s', async () => {
    const timers: { ms: number; ctrl: AbortController }[] = [];
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      if (ms !== 10_000) return realTimeout(ms);
      const ctrl = new AbortController();
      timers.push({ ms, ctrl });
      return ctrl.signal;
    });
    const byUser: Record<string, Upstream> = {
      [user(1)]: () => Promise.resolve(answer(204, null)),
      [user(2)]: () => Promise.resolve(answer(200, {})),
      [user(3)]: () => Promise.resolve(answer(404, {})),
      [user(4)]: () => Promise.resolve(answer(500, {})),
      [user(5)]: () => Promise.reject(new TypeError('network')),
      [user(6)]: hang,
    };
    const w = world({ top: topAnswer(...rows), revoke: (init, url) => byUser[/credentials\/([^/]+)\/revoke/.exec(url)?.[1] ?? '']!(init, url) });
    const swept = await run(w);
    const quiet = await runAll(world());
    expect(swept.res.status).toBe(200);
    expect(swept.text.replace(/"username":"[^"]*","credential":"[^"]*"/, '')).toBe(quiet.text.replace(/"username":"[^"]*","credential":"[^"]*"/, ''));
    await vi.waitFor(() => expect(timers).toHaveLength(1));
    let settled = false;
    const all = Promise.all(w.pending).then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false); // the hung revoke holds the sweep until the shared deadline
    timers[0]?.ctrl.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    await all;
    expect(revokedUsers(w)).toEqual(rows.map(([u]) => u));
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 6, ok: 1 }]);
  });

  it.each([
    ['never answers (its own 2,000 ms deadline aborts it)', hang],
    ['rejects', () => Promise.reject(new TypeError('network'))],
  ])('the top query %s: the response is the same, no revoke', async (_name, top) => {
    const timers: { ms: number; ctrl: AbortController }[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const ctrl = new AbortController();
      timers.push({ ms, ctrl });
      return ctrl.signal;
    });
    const w = world({ top });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    for (const t of timers) t.ctrl.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    await Promise.all(w.pending);
    expect(timers.map((t) => t.ms)).toEqual([2000, 1000, 2000]); // usage, issue, top: the top query has the usage timeout
    expect(w.revokeCalls()).toHaveLength(0);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 0, ok: 0 }]);
  });

  it('a top query that never settles at all does not hold the response (the sweep is not awaited)', async () => {
    const w = world({ top: () => new Promise<Response>(() => undefined) });
    const { res, body } = await run(w);
    expect(res.status).toBe(200);
    expect(body.iceServers).toHaveLength(1);
    expect(w.pending).toHaveLength(2); // the lookup and the still-running sweep
  });

  it('cap_reached in all mode with every revoke failing: still 503 cap_reached, nothing else', async () => {
    const w = world({ usage: usageAt(CAP + 5), top: topAnswer(...rows), revoke: () => Promise.reject(new Error('down')) });
    const { body, text } = await runAll(w);
    expect(body).toEqual({ iceServers: [], reason: 'cap_reached' });
    expectDropped(w, text);
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 6, ok: 0 }]);
  });
});

describe('revoke sweep: waitUntil (AC-11 ⑧)', () => {
  it('each fresh read hands waitUntil one more promise, the sweep, which resolves (never rejects) in every failure case', async () => {
    const failing: Upstream[] = [
      () => Promise.reject(new TypeError('network')),
      () => Promise.resolve(new Response('not json', { status: 200 })),
      () => Promise.resolve(answer(503, {})),
      topAnswer([user(1), 9 * GB]),
    ];
    for (const top of failing) {
      const cache = memoryCache();
      const w = world({ cache, top, revoke: () => Promise.reject(new Error('down')) });
      await run(w);
      expect(w.pending).toHaveLength(3); // lookup, sweep, put
      await expect(w.pending[1]).resolves.toBeUndefined();
    }
  });

  it('even a throwing log call or a fetch that throws synchronously does not reject the sweep', async () => {
    warn.mockImplementation(() => {
      throw new Error('tail closed');
    });
    const w = world({ top: topAnswer([user(1), 9 * GB]) });
    const { res } = await run(w);
    expect(res.status).toBe(200);
    await expect(w.pending[1]).resolves.toBeUndefined();
    const sync = world({
      top: () => {
        throw new TypeError('Illegal invocation');
      },
    });
    expect((await run(sync)).res.status).toBe(200);
    await expect(sync.pending[1]).resolves.toBeUndefined();
  });

  it('a cache hit and a joined request hand over no sweep', async () => {
    const cache = memoryCache();
    cache.store.set(KEY, new Response(`5:${NOW}`));
    const hit = world({ cache, top: topAnswer([user(1), 9 * GB]) });
    await runAll(hit);
    expect(hit.pending).toHaveLength(1); // the lookup only
    const w = world({ top: topAnswer([user(1), 9 * GB]) });
    await Promise.all([1, 2, 3].map(() => handleTurn(request(), ENV, w.deps)));
    expect(w.pending).toHaveLength(2); // starter: lookup + sweep; the two joiners: nothing
  });
});

describe('revoke sweep: the log line (AC-11 ⑦)', () => {
  it('n > 0: one line {turn, n, ok}; with skipped rows, skipped too', async () => {
    await runAll(world({ top: topAnswer([user(1), 9 * GB], [user(2), 9 * GB]), revoke: (_i, url) => Promise.resolve(answer(url.includes(user(1)) ? 204 : 403, {})) }));
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 2, ok: 1 }]);
    warn.mockClear();
    await runAll(world({ top: topAnswer([user(1), 9 * GB], ['a/b', 9 * GB]) }));
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 1, ok: 1, skipped: 1 }]);
  });

  it('nothing to do (no target, no skipped row, the query worked): no line at all — and a 200 still logs nothing', async () => {
    await runAll(world({ top: topAnswer([user(1), GB], [user(2), 0]) }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('every row skipped: {turn, n: 0, ok: 0, skipped}', async () => {
    await runAll(world({ top: topAnswer(['a/b', 9 * GB], ['..', 9 * GB], ['', 1]) }));
    expect(sweepLines()).toEqual([{ turn: 'revoke', n: 0, ok: 0, skipped: 3 }]);
  });

  it('a failed top query: {turn, n: 0, ok: 0, status?, gql?} — the GraphQL message with the secrets cut out, at most 200 chars', async () => {
    const message = `bad token ${ENV.CF_ANALYTICS_TOKEN} for ${ENV.CF_ACCOUNT_ID} key ${ENV.TURN_KEY_ID} ${'x'.repeat(400)}`;
    await runAll(world({ top: () => Promise.resolve(answer(200, { data: null, errors: [{ message }] })) }));
    const [line] = sweepLines();
    expect(line).toMatchObject({ turn: 'revoke', n: 0, ok: 0, status: 200 });
    expect((line?.gql as string).startsWith('bad token [redacted] for [redacted] key [redacted] x')).toBe(true);
    expect(line?.gql).toHaveLength(200);
  });

  it('no username, token, key ID, account ID or revoke answer body in any log line or response body', async () => {
    const answerBody = 'REVOKE-BODY-SECRET-77';
    const usernames = [user(1), user(2), 'only-skip-SECRET/x'];
    const outcomes = [
      world({ top: topAnswer([usernames[0], 9 * GB], [usernames[1], 9 * GB], [usernames[2], 9 * GB]), revoke: () => Promise.resolve(answer(204, { detail: answerBody })) }),
      world({ usage: usageAt(CAP), top: topAnswer([usernames[0], 9 * GB]), revoke: () => Promise.resolve(answer(404, { detail: answerBody })) }),
      // The top query sends no username, so an error message can only echo what it was sent: the secrets, redacted.
      world({ top: () => Promise.resolve(answer(200, { errors: [{ message: `nope ${ENV.TURN_KEY_API_TOKEN} ${ENV.TURN_KEY_ID} ${ENV.CF_ACCOUNT_ID}` }] })) }),
    ];
    const texts: string[] = [];
    for (const w of outcomes) texts.push((await runAll(w)).text);
    expect(sweepLines().length).toBe(3);
    const lines = warn.mock.calls.map((args: unknown[]) => JSON.stringify(args));
    for (const line of lines) for (const s of [...SECRETS, ...usernames, 'SECRETUSER', answerBody]) expect(line).not.toContain(s);
    for (const text of texts) for (const s of [...SECRETS, ...usernames, 'SECRETUSER', answerBody]) expect(text).not.toContain(s);
  });
});
