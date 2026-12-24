// C10 — the CSP contract (build-plan section 3, ADR-0014), the hosting rewrites (ADR-0013) and the Functions routes
// (ADR-0006), read from the files Cloudflare Pages serves: frontend/public/_headers, _redirects and _routes.json (Vite
// copies public/ to dist/ as is).
//
// connect-src must be exactly: 'self' + Cloudflare analytics + the relay origins (session relayOrigins(), Phillip) +
// the BYOK provider hosts (ai PROVIDER_HOSTS, Stephen) — compared by origin, path ignored (PH-10) — and nothing else,
// except that PROVIDER_HOSTS' local-model loopback sources stay out while release builds have the local model off
// (lead R2-L9, SEC-R2-09: vite.config.ts RELEASE_DEFAULTS). Turning it back on puts them back here (LOCAL_MODEL_OFF)
// and in _headers in the same commit; scan-dist S10 fails a build whose flag and connect-src disagree.
// When the relays change (5-1) or a provider is added, this fails until _headers changes in the same commit. Every
// other directive and header is ADR-0014's text, kept here because the product cannot read .agent-team/ (D18).
// X-Robots-Tag: noindex is the pre-launch rule (ADR-0013 D30): the lead deletes that line after R4 and the assertion
// marked below in the same commit.
// TURN (U-R1-7, ADR-0006) needs no CSP change: the credential fetch is same-origin POST /api/turn ('self'), and the
// TURN servers themselves are ICE servers of an RTCPeerConnection, which connect-src does not govern.
// _routes.json (third block) keeps Pages Functions on /api/* only (routes.v1 functions.routes_json), or on every path
// while 5-1's dormant Korea block is on (routes_json_kr_on — the expectation follows its KR_BLOCK switch, lead R4-L6 ②,
// so turning the block on changes the switch and _routes.json, and no line here).
import { describe, expect, it } from 'vitest';
import { PROVIDER_HOSTS } from '@/ai';
import { relayOrigins } from '@/session';
import { KR_BLOCK } from '../../../functions/_middleware';
import { readRepoFile } from '../testing/node-fs';

/** `_headers` -> path -> header lines (name + value), comments and blank lines dropped. */
function parseHeaders(text: string): Map<string, [string, string][]> {
  const blocks = new Map<string, [string, string][]>();
  let current: [string, string][] | null = null;
  for (const raw of text.split('\n')) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = [];
      blocks.set(raw.trim(), current);
      continue;
    }
    const at = raw.indexOf(':');
    if (current === null || at < 0) throw new Error(`malformed _headers line: ${raw}`);
    current.push([raw.slice(0, at).trim(), raw.slice(at + 1).trim()]);
  }
  return blocks;
}

/** CSP -> its directives in order, as [name, tokens]. */
function cspDirectives(value: string): [string, string[]][] {
  return value
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .filter((parts) => parts[0] !== '')
    .map(([name, ...tokens]): [string, string[]] => [name!, tokens]);
}

/** Directive names written more than once (case-insensitive, as browsers compare them). */
function repeated(directives: [string, string[]][]): string[] {
  const names = directives.map(([name]) => name.toLowerCase());
  return [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
}

/**
 * name -> tokens as a browser enforces it: the FIRST of a repeated directive wins and the rest are ignored (CSP3 "parse
 * a serialized CSP"). A plain Map would keep the last, i.e. check a policy no browser enforces — e.g. `connect-src 'self'
 * https://evil.example; connect-src <the real list>` (review m-7). The repeat itself fails its own test below.
 */
function enforced(directives: [string, string[]][]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [name, tokens] of directives) if (!map.has(name.toLowerCase())) map.set(name.toLowerCase(), tokens);
  return map;
}

/** Origin of a source token; wildcard-port loopback tokens (`http://localhost:*`) are compared as written. */
function origin(token: string): string {
  if (token.startsWith("'") || token.endsWith(':*')) return token.toLowerCase();
  return new URL(token).origin;
}

const headers = parseHeaders(readRepoFile('frontend/public/_headers'));
const site = headers.get('/*') ?? [];
const header = (name: string) => site.filter(([n]) => n.toLowerCase() === name.toLowerCase()).map(([, v]) => v);
const directives = cspDirectives(header('Content-Security-Policy')[0] ?? '');
const csp = enforced(directives);

/** R2-L9: release builds have VITE_FEATURE_LOCAL_LLM off, so _headers carries no loopback source. */
const LOCAL_MODEL_OFF = true;
const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\*$/;
const providerHosts = PROVIDER_HOSTS.filter((h) => !(LOCAL_MODEL_OFF && LOOPBACK.test(h)));

// ADR-0014's directives other than connect-src, verbatim.
const ADR_DIRECTIVES: Record<string, string> = {
  'default-src': "'self'",
  'script-src': "'self' https://static.cloudflareinsights.com",
  'style-src': "'self' 'unsafe-inline'",
  'img-src': "'self' data: blob:",
  'font-src': "'self'",
  'media-src': "'self'",
  'worker-src': "'self'",
  'manifest-src': "'self'",
  'object-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
  'frame-ancestors': "'none'",
};

describe('C10 _headers: CSP connect-src = relays + providers + analytics + self (ADR-0014)', () => {
  it('the /* block has exactly one Content-Security-Policy', () => {
    expect(header('Content-Security-Policy')).toHaveLength(1);
  });

  it('each directive once, in lower case (browsers ignore a repeat, so a second connect-src would be dead text)', () => {
    expect(repeated(directives)).toEqual([]);
    for (const [name] of directives) expect(name).toBe(name.toLowerCase());
    // The check itself: a repeat in another case is found, and the first one is what the other tests read.
    const dup = cspDirectives("default-src 'self'; connect-src 'self' https://evil.example; Connect-Src 'self' wss://nos.lol");
    expect(repeated(dup)).toEqual(['connect-src']);
    expect(enforced(dup).get('connect-src')).toEqual(["'self'", 'https://evil.example']);
  });

  it('connect-src is that set and nothing else (origins, path ignored)', () => {
    const expected = new Set(["'self'", 'https://cloudflareinsights.com', ...relayOrigins(), ...providerHosts].map(origin));
    const actual = (csp.get('connect-src') ?? []).map(origin);
    expect(new Set(actual)).toEqual(expected);
    expect(actual).toHaveLength(expected.size); // no duplicates either
    expect(relayOrigins()).toHaveLength(8); // 5 Nostr + 3 MQTT (I-13)
  });

  it('R2-L9: no loopback source while the local model is off in release builds (failed: three loopback sources)', () => {
    // The three PROVIDER_HOSTS loopback entries are what was removed — a regex that matched nothing would pass vacuously.
    expect(PROVIDER_HOSTS.filter((h) => LOOPBACK.test(h))).toEqual(['http://localhost:*', 'http://127.0.0.1:*', 'http://[::1]:*']);
    expect((csp.get('connect-src') ?? []).filter((t) => /localhost|127\.0\.0\.1|\[::1\]/i.test(t))).toEqual([]);
  });

  it('every other directive is ADR-0014 verbatim, and there are no others', () => {
    const rest = Object.fromEntries([...csp].filter(([name]) => name !== 'connect-src').map(([name, tokens]) => [name, tokens.join(' ')]));
    expect(rest).toEqual(ADR_DIRECTIVES);
  });

  it('no upgrade-insecure-requests, no scheme wildcards, no inline script', () => {
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
    for (const [name, tokens] of csp) for (const t of tokens) expect(`${name} ${t}`).not.toMatch(/ (?:wss?:|https?:|\*)$/);
    expect(csp.get('script-src')).not.toContain("'unsafe-inline'");
  });

  it('the four other security headers (ADR-0014)', () => {
    expect(header('Referrer-Policy')).toEqual(['no-referrer']);
    expect(header('X-Content-Type-Options')).toEqual(['nosniff']);
    expect(header('Permissions-Policy')).toEqual(['camera=(), microphone=(), geolocation=(), payment=(), usb=()']);
    expect(header('Cross-Origin-Opener-Policy')).toEqual(['same-origin']);
  });

  // Pre-launch only (ADR-0013 D30): delete this assertion together with the _headers line after R4.
  it('pre-launch: one X-Robots-Tag: noindex on every path', () => {
    expect(header('X-Robots-Tag')).toEqual(['noindex']);
  });

  // Cloudflare Pages _headers limits (ADR-0014; story 5-3 AC-8): at most 100 rules, a line at most 2,000 characters
  // (the CSP line is the long one — it grows with every relay or provider).
  it('within the Pages limits: <= 100 rules, every line <= 2,000 characters', () => {
    const text = readRepoFile('frontend/public/_headers');
    expect(headers.size).toBeLessThanOrEqual(100);
    for (const line of text.split('\n')) expect(line.length, line.slice(0, 60)).toBeLessThanOrEqual(2000);
  });

  it('hashed assets are cached for a year, immutable', () => {
    expect(headers.get('/assets/*')).toEqual([['Cache-Control', 'public, max-age=31536000, immutable']]);
    expect([...headers.keys()]).toEqual(['/*', '/assets/*', '/sound/*']);
  });

  it('sound files (no hash in the name) are cached for a week, and media may load from this origin only', () => {
    expect(headers.get('/sound/*')).toEqual([['Cache-Control', 'public, max-age=604800']]);
    expect(header('Content-Security-Policy')[0]).toContain("media-src 'self';");
  });
});

describe('_redirects: the app routes rewrite to the app shell (ADR-0013)', () => {
  it('exactly the 8 app paths, each "/app 200"', () => {
    const lines = readRepoFile('frontend/public/_redirects')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'))
      .map((l) => l.split(/\s+/));
    expect(lines.every((parts) => parts.length === 3 && parts[1] === '/app' && parts[2] === '200')).toBe(true);
    expect(new Set(lines.map((parts) => parts[0]))).toEqual(new Set(['/host', '/join', '/practice', '/arena', '/replay', '/history', '/settings', '/help/connect']));
    expect(lines).toHaveLength(8);
  });
});

// Without this file wrangler generates one from functions/ (and a root _middleware, 5-1, would make that "/*"), and a
// wider include turns every static request into a Functions invocation: ADR-0013's "flag off = 0 invocations" breaks
// and the Workers Free 100,000/day budget is spent on pages. scan-dist S10 checks the built copy in dist with the
// same KR_BLOCK rule. The Korea block, when a Korean authority asks for it (D31 O4), is the one build that pays that
// price on purpose: it must see every request, so its include is "/*".
describe('_routes.json: Pages Functions run on /api/* only (routes.v1 functions.routes_json, ADR-0006)', () => {
  it('is the contract line for the shipped KR_BLOCK, byte for byte (off: routes_json, on: routes_json_kr_on)', () => {
    const line = KR_BLOCK ? '{"version": 1, "include": ["/*"], "exclude": []}\n' : '{"version": 1, "include": ["/api/*"], "exclude": []}\n';
    expect(readRepoFile('frontend/public/_routes.json')).toBe(line);
  });
});
