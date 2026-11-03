// A-NET-ICE: the ICE servers every RTCPeerConnection of one transport uses (ADR-0006 rev. U-R1-7, contract
// 1.0.4-p5). Always the two STUN servers. When the same-origin Pages Function POST /api/turn issues credentials,
// its Cloudflare TURN entries are appended. The RTCConfiguration stays {iceServers} with the default
// iceTransportPolicy 'all' (trystero.ts). Relay candidates carry type preference 0, against host 126 and srflx 100
// (RFC 8445 5.1.2.2). So a direct pair wins whenever one works, and only a connection whose direct pairs all fail is
// relayed. There is no "retry with TURN" step and no extra wait.
//
// Anything but a valid 200 means STUN only (the pre-TURN behaviour): no error or notice code, no debugLog, no UI.
// A valid 200 has 1-4 entries whose URLs have the RFC 7065 turn:/turns: shape. The kept list is then handed once to
// this browser's own ICE-server parser: a throwaway RTCPeerConnection is constructed and closed at once (no
// candidate gathering, so no TURN allocation). If the constructor throws, or there is no RTCPeerConnection, the
// result is STUN only too: Trystero creates its peers outside a try, so a list the browser rejects would otherwise
// fail every connection, direct ones included. The one trace is turnState() in the diagnostics copy. Never throws or
// rejects, and never logs anything (credentials included).
// One call per transport = one credential set (12 h TTL), reused by in-session recovery; a new session (refresh,
// Try again, new room) creates a new transport and so calls again.
// The same two STUN servers back diagnose()'s NAT check.
import { flags } from '@/config';

export const STUN_SERVERS: readonly RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

const TURN_ENDPOINT = '/api/turn';
// Spent before the transport exists, so it comes out of the join's relay budget (DV19, 10 s), not the ICE one.
const TIMEOUT_MS = 2_500;
const MAX_ENTRIES = 4;
const MAX_SECRET_CHARS = 512;
// RFC 7065 turnURI without transport-ext: "turn" / "turns" ":" host [":" port] ["?transport=" ("udp" / "tcp")]. host =
// a DNS name or IPv4 address, or an IPv6 literal in brackets; no userinfo, path or other query. Same check as the
// function's (frontend/functions/api/turn.ts, which may not import this file). Matched after lower-casing the scheme
// (RFC 3986: schemes are case-insensitive); the parameter stays lower case as WebRTC compares it.
const TURN_URI = /^turns?:(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?::([1-9][0-9]{0,4}))?(?:\?transport=(?:udp|tcp))?$/;
// The vite dev server and E2E builds have no Pages Functions: no fetch there, STUN only. VITE_FEATURE_TURN=false
// builds turn it off too (rollback, or a console-clean local `vite preview`, which answers the POST with 404).
const BUILD_ENABLED = flags.FEATURE_TURN && !flags.E2E && !import.meta.env.DEV;

let state: 'on' | 'off' = 'off';
let latestCall = 0;

/** Whether this tab's most recent getIceServers() returned TURN entries (A-NET-DIAG `turn`). */
export function turnState(): 'on' | 'off' {
  return state;
}

/** `fetch`, `timeoutMs` and `enabled` are test seams; production calls it with no argument. */
export async function getIceServers(opts: { fetch?: typeof fetch; timeoutMs?: number; enabled?: boolean } = {}): Promise<RTCIceServer[]> {
  // Only the latest call sets the state: a superseded call (Try again while the old fetch is still in flight) must
  // not report 'on' for an attempt that got STUN only.
  const call = ++latestCall;
  state = 'off';
  const stun = STUN_SERVERS.map((s) => ({ ...s }));
  if (!(opts.enabled ?? BUILD_ENABLED)) return stun;
  const turn = await fetchTurn(opts.fetch ?? fetch, opts.timeoutMs ?? TIMEOUT_MS);
  if (turn.length === 0) return stun;
  const servers = [...stun, ...turn];
  if (!browserAccepts(servers)) return stun;
  if (call === latestCall) state = 'on';
  return servers;
}

/** Whether this browser's RTCPeerConnection takes `iceServers` (see the header). Constructing does not gather. */
function browserAccepts(iceServers: RTCIceServer[]): boolean {
  if (typeof RTCPeerConnection === 'undefined') return false;
  try {
    new RTCPeerConnection({ iceServers }).close();
    return true;
  } catch {
    return false; // e.g. SyntaxError "ICE server parsing failed"
  }
}

async function fetchTurn(doFetch: typeof fetch, timeoutMs: number): Promise<RTCIceServer[]> {
  // The abort covers the headers and the body read alike.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // mode stays the default 'cors': then a same-origin POST carries the real Origin even under the page's
    // Referrer-Policy no-referrer (Fetch "append a request Origin header"). 'same-origin' would send Origin null
    // and the function would answer 403. No headers or body: nothing for the function to read.
    const res = await doFetch(TURN_ENDPOINT, { method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: ctrl.signal });
    if (res.status !== 200) return []; // 403 / 404 (no Functions) / 405 / 503: the body is not read
    const body: unknown = await res.json();
    return turnEntries(body);
  } catch {
    return []; // network error, abort (timeout), body not JSON
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The response's TURN entries, rebuilt with {urls, username, credential} only. The body must be {iceServers: 1-4
 * entries}. Per entry, URLs that fail turnUrl (RFC 7065 shape, not port 53) are dropped, and the entry is skipped
 * unless username and credential are 1-512 char strings and one URL is left.
 * Example: {iceServers: [{urls: ['turn:t.example:3478', 'turn:t.example:53'], username: 'u', credential: 'c', x: 1}]}
 * -> [{urls: ['turn:t.example:3478'], username: 'u', credential: 'c'}]; {iceServers: []} -> [].
 */
function turnEntries(body: unknown): RTCIceServer[] {
  const list = isRecord(body) ? body.iceServers : undefined;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ENTRIES) return [];
  const out: RTCIceServer[] = [];
  for (const entry of list as unknown[]) {
    if (!isRecord(entry)) continue;
    const { urls, username, credential } = entry;
    if (!secret(username) || !secret(credential)) continue;
    const kept = (Array.isArray(urls) ? (urls as unknown[]) : [urls]).filter(
      (u): u is string => typeof u === 'string' && turnUrl(u),
    );
    if (kept.length > 0) out.push({ urls: kept, username, credential });
  }
  return out;
}

/**
 * A TURN_URI with a port in 1-65535 other than 53. Browsers block port 53, so such a URL only adds a dead allocation
 * attempt (Cloudflare Generate Credentials note).
 * Example: 'turn:t.example:3478?transport=udp' -> true; 'turn:t.example:53' / 'turn:t.example:99999' /
 * 'turn:t.example/x' / 'stun:turn:t.example' -> false.
 */
function turnUrl(url: string): boolean {
  const match = TURN_URI.exec(url.replace(/^turns?:/i, (scheme) => scheme.toLowerCase()));
  if (match === null) return false;
  const port = match[1] === undefined ? 3478 : Number(match[1]);
  return port <= 65_535 && port !== 53;
}

function secret(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_SECRET_CHARS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
