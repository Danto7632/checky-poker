// A-NET-ICE (contract 1.0.4-p5, ADR-0006 rev. U-R1-7, lead R1-L23): getIceServers() = STUN + the TURN entries POST
// /api/turn issues, or STUN only on anything else: a bad body, a URL outside the RFC 7065 shape, or a list this
// browser's RTCPeerConnection constructor rejects. Fake fetch, fake RTCPeerConnection, fake timers; nothing leaves
// the process. The build guards (E2E, DEV, the flag) are tested by re-importing the module under stubbed env values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getIceServers, STUN_SERVERS, turnState } from './ice';

const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const TURN = { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u-1', credential: 'c-1' };

/** A Response-like object: status, and a json() spy yielding `body` (so tests can tell whether the body was read). */
function answer(status: number, body: unknown = { iceServers: [TURN] }) {
  const json = vi.fn(() => Promise.resolve(body));
  return { res: { status, ok: status >= 200 && status < 300, json } as unknown as Response, json };
}

function fakeFetch(res: Response | (() => Promise<Response>)) {
  return vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => (typeof res === 'function' ? res() : Promise.resolve(res)));
}

const on = (f: ReturnType<typeof fakeFetch>) => getIceServers({ fetch: f as unknown as typeof fetch, enabled: true });

/**
 * Stands in for the browser's RTCPeerConnection (happy-dom has none): records each probe. Only the constructor and
 * close() exist, so a probe that started gathering (createDataChannel, createOffer...) would throw and fail the test.
 */
const probes: { iceServers: RTCIceServer[] | undefined; closed: boolean }[] = [];
let rejectProbe = false;
class FakePeerConnection {
  private readonly probe: { iceServers: RTCIceServer[] | undefined; closed: boolean };
  constructor(config?: RTCConfiguration) {
    if (rejectProbe) throw new DOMException('Failed to construct RTCPeerConnection: ICE server parsing failed', 'SyntaxError');
    this.probe = { iceServers: config?.iceServers, closed: false };
    probes.push(this.probe);
  }
  close(): void {
    this.probe.closed = true;
  }
}

beforeEach(() => {
  probes.length = 0;
  rejectProbe = false;
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('A-NET-ICE getIceServers', () => {
  it('disabled: no fetch, the two STUN servers, and the returned array is a copy', async () => {
    const f = fakeFetch(answer(200).res);
    const s = await getIceServers({ fetch: f as unknown as typeof fetch, enabled: false });
    expect(f).not.toHaveBeenCalled();
    expect(s).toEqual(STUN);
    s.push({ urls: 'turn:x' });
    (s[0] as { urls: string }).urls = 'stun:changed';
    expect(STUN_SERVERS).toEqual(STUN);
    expect(turnState()).toBe('off');
    expect(probes).toHaveLength(0);
  });

  it('the product default in this (vite dev / test) build makes no request', async () => {
    const f = fakeFetch(answer(200).res);
    vi.stubGlobal('fetch', f);
    expect(await getIceServers()).toEqual(STUN);
    expect(f).not.toHaveBeenCalled();
  });

  it('200 + a valid body: STUN then the TURN entry (urls, username, credential only); turnState on', async () => {
    const f = fakeFetch(answer(200, { iceServers: [{ ...TURN, credentialType: 'password', extra: 1 }] }).res);
    expect(await on(f)).toEqual([...STUN, TURN]);
    expect(turnState()).toBe('on');
  });

  it("request: '/api/turn' with exactly {method POST, credentials omit, cache no-store, redirect error, signal}", async () => {
    const f = fakeFetch(answer(200).res);
    await on(f);
    expect(f).toHaveBeenCalledTimes(1);
    const [input, init] = f.mock.calls[0] ?? [];
    expect(input).toBe('/api/turn');
    expect(Object.keys(init ?? {}).sort()).toEqual(['cache', 'credentials', 'method', 'redirect', 'signal']);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([403, 404, 405, 500, 503, 201])('HTTP %i: STUN only, turnState off, the body is not read, no probe', async (status) => {
    const a = answer(status);
    expect(await on(fakeFetch(a.res))).toEqual(STUN);
    expect(turnState()).toBe('off');
    expect(a.json).not.toHaveBeenCalled();
    expect(probes).toHaveLength(0);
  });

  it('probe: one throwaway RTCPeerConnection gets exactly STUN + TURN and is closed at once', async () => {
    expect(await on(fakeFetch(answer(200).res))).toEqual([...STUN, TURN]);
    expect(probes).toEqual([{ iceServers: [...STUN, TURN], closed: true }]);
  });

  it('probe throws (the browser rejects the list): STUN only, turnState off, no throw', async () => {
    rejectProbe = true;
    await expect(on(fakeFetch(answer(200).res))).resolves.toEqual(STUN);
    expect(turnState()).toBe('off');
  });

  it('no RTCPeerConnection at all (WebRTC disabled): STUN only, turnState off', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined);
    expect(await on(fakeFetch(answer(200).res))).toEqual(STUN);
    expect(turnState()).toBe('off');
  });

  it('a probe failure leaves nothing in the console (no credential ever logged)', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    rejectProbe = true;
    await on(fakeFetch(answer(200).res));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  // RFC 7065 shape (TR-02): each URL alone would make Chrome's constructor throw (or is port 53); with a good URL next
  // to it, only the good one stays. The same table runs against the function (turn.test.ts).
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
    const s = await on(fakeFetch(answer(200, { iceServers: [{ ...TURN, urls: [url, 'turn:ok.example:3478'] }] }).res));
    expect(s).toEqual([...STUN, { ...TURN, urls: ['turn:ok.example:3478'] }]);
  });

  it.each(['turn:', 'xturn:a', 'stun:turn:a', 'turn:a:99999', 'turn:a?transport=sctp', 'turn:a/x'])(
    'an entry whose only URL is %j: STUN only, no probe',
    async (url) => {
      expect(await on(fakeFetch(answer(200, { iceServers: [{ ...TURN, urls: [url] }] }).res))).toEqual(STUN);
      expect(turnState()).toBe('off');
      expect(probes).toHaveLength(0);
    },
  );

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
    expect(await on(fakeFetch(answer(200, { iceServers: [{ ...TURN, urls }] }).res))).toEqual([...STUN, { ...TURN, urls }]);
  });

  it('fetch rejects (TypeError, e.g. a redirect under redirect: error): STUN only, no rejection', async () => {
    await expect(on(fakeFetch(() => Promise.reject(new TypeError('Failed to fetch'))))).resolves.toEqual(STUN);
  });

  it('fetch throws synchronously: STUN only, no throw', async () => {
    const f = vi.fn(() => {
      throw new TypeError('boom');
    });
    await expect(getIceServers({ fetch: f as unknown as typeof fetch, enabled: true })).resolves.toEqual(STUN);
  });

  it('no answer within 2,500 ms: aborted, STUN only', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const f = vi.fn((_i: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    });
    const p = getIceServers({ fetch: f as unknown as typeof fetch, enabled: true });
    await vi.advanceTimersByTimeAsync(2_499);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(await p).toEqual(STUN);
    expect(turnState()).toBe('off');
  });

  it('headers arrive but the body stalls: the same 2,500 ms abort covers the body read', async () => {
    vi.useFakeTimers();
    const f = vi.fn((_i: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal;
      const res = {
        status: 200,
        ok: true,
        // Like a real body stream: the read fails once the request's signal aborts.
        json: () => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
      } as unknown as Response;
      return Promise.resolve(res);
    });
    const p = getIceServers({ fetch: f as unknown as typeof fetch, enabled: true });
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await p).toEqual(STUN);
  });

  it('the timer is cleared after an answer (no abort left pending)', async () => {
    vi.useFakeTimers();
    await on(fakeFetch(answer(200).res));
    expect(vi.getTimerCount()).toBe(0);
  });

  const malformed: [string, unknown][] = [
    ['not an object', 'turn:x'],
    ['null', null],
    ['iceServers missing', {}],
    ['iceServers not an array', { iceServers: TURN }],
    ['iceServers empty', { iceServers: [] }],
    ['5 entries (max 4)', { iceServers: [TURN, TURN, TURN, TURN, TURN] }],
    ['urls a number', { iceServers: [{ ...TURN, urls: 3478 }] }],
    ['stun: only', { iceServers: [{ ...TURN, urls: ['stun:stun.cloudflare.com:3478'] }] }],
    ['an http URL', { iceServers: [{ ...TURN, urls: ['https://turn.example.net'] }] }],
    ['port 53 only', { iceServers: [{ ...TURN, urls: ['turn:turn.cloudflare.com:53?transport=udp'] }] }],
    ['username empty', { iceServers: [{ ...TURN, username: '' }] }],
    ['username missing', { iceServers: [{ urls: TURN.urls, credential: 'c' }] }],
    ['credential 513 chars', { iceServers: [{ ...TURN, credential: 'c'.repeat(513) }] }],
    ['credential a number', { iceServers: [{ ...TURN, credential: 7 }] }],
    ['entry is a string', { iceServers: ['turn:turn.cloudflare.com:3478'] }],
  ];
  it.each(malformed)('malformed 200 body (%s): STUN only', async (_name, body) => {
    expect(await on(fakeFetch(answer(200, body).res))).toEqual(STUN);
    expect(turnState()).toBe('off');
  });

  it('a 200 body that is not JSON: STUN only', async () => {
    const res = { status: 200, ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token <')) } as unknown as Response;
    expect(await on(fakeFetch(res))).toEqual(STUN);
  });

  it('boundaries kept: 4 entries, a 512-char credential, TURNS: in upper case, urls as one string', async () => {
    const long = { ...TURN, credential: 'c'.repeat(512) };
    const upper = { urls: 'TURNS:turn.example.net:443?transport=tcp', username: 'u', credential: 'c' };
    const s = await on(fakeFetch(answer(200, { iceServers: [TURN, long, upper, TURN] }).res));
    expect(s).toEqual([...STUN, TURN, long, { ...upper, urls: [upper.urls] }, TURN]);
  });

  it('a port-53 URL is dropped and the rest of that entry stays (:5349 is not port 53)', async () => {
    const urls = ['turn:t.example:53?transport=udp', 'turn:t.example:53', 'turns:t.example:5349?transport=tcp', 'turn:t.example:3478'];
    const s = await on(fakeFetch(answer(200, { iceServers: [{ ...TURN, urls }] }).res));
    expect(s.slice(2)).toEqual([{ ...TURN, urls: ['turns:t.example:5349?transport=tcp', 'turn:t.example:3478'] }]);
  });

  it('one bad entry among good ones is skipped, the good ones stay', async () => {
    const s = await on(fakeFetch(answer(200, { iceServers: [{ ...TURN, username: '' }, TURN] }).res));
    expect(s).toEqual([...STUN, TURN]);
    expect(turnState()).toBe('on');
  });

  it('turnState is decided per call: on, then a failing call -> off', async () => {
    await on(fakeFetch(answer(200).res));
    expect(turnState()).toBe('on');
    await on(fakeFetch(answer(503).res));
    expect(turnState()).toBe('off');
    await on(fakeFetch(answer(200).res));
    await getIceServers({ enabled: false });
    expect(turnState()).toBe('off');
  });

  it('a superseded call that succeeds late does not turn the state on for the newer STUN-only attempt', async () => {
    let releaseOld!: () => void;
    const old = fakeFetch(() => new Promise<Response>((resolve) => (releaseOld = () => resolve(answer(200).res))));
    const first = on(old);
    await on(fakeFetch(answer(503).res)); // the newer attempt (Try again) gets STUN only
    releaseOld();
    expect(await first).toEqual([...STUN, TURN]); // the old caller still gets its own result
    expect(turnState()).toBe('off');
  });
});

// BUILD_ENABLED = FEATURE_TURN && !E2E && !DEV, fixed when the module loads: each case stubs the env, re-imports
// ice.ts (and config) and makes the product call, getIceServers() with no argument.
describe('A-NET-ICE build guards (the default call)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function fetchesOfDefaultCall(env: { DEV: boolean; VITE_E2E?: string; VITE_FEATURE_TURN?: string }): Promise<number> {
    vi.stubEnv('DEV', env.DEV);
    if (env.VITE_E2E !== undefined) vi.stubEnv('VITE_E2E', env.VITE_E2E);
    if (env.VITE_FEATURE_TURN !== undefined) vi.stubEnv('VITE_FEATURE_TURN', env.VITE_FEATURE_TURN);
    vi.resetModules();
    const ice = await import('./ice');
    const f = fakeFetch(answer(200).res);
    vi.stubGlobal('fetch', f);
    await ice.getIceServers();
    return f.mock.calls.length;
  }

  it('release build (not DEV, not E2E, flag on by default): 1 fetch — the control for the cases below', async () => {
    expect(await fetchesOfDefaultCall({ DEV: false })).toBe(1);
  });

  it("E2E build with VITE_FEATURE_TURN='true': 0 fetches (E2E has no Pages Functions)", async () => {
    expect(await fetchesOfDefaultCall({ DEV: false, VITE_E2E: 'true', VITE_FEATURE_TURN: 'true' })).toBe(0);
  });

  it('vite dev server (DEV) with the flag on by default: 0 fetches', async () => {
    expect(await fetchesOfDefaultCall({ DEV: true })).toBe(0);
  });

  it("VITE_FEATURE_TURN='false' (rollback build): 0 fetches", async () => {
    expect(await fetchesOfDefaultCall({ DEV: false, VITE_FEATURE_TURN: 'false' })).toBe(0);
  });
});
