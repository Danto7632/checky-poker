// POST /api/turn: short-lived Cloudflare Realtime TURN credentials for the friend-room client (ADR-0006 rev.
// U-R1-7; contract api-contracts routes.v1 functions.api_turn, 1.0.4-p5). The client appends the returned entries to
// its own STUN servers. ICE then relays only the connections whose direct pairs all fail (relay type preference 0).
//
// Checks, in this order. Steps 1-3 make no upstream call. A cached usage = 1 upstream call (the issue), made only after
// 4 and 5 passed. When the usage must be read afresh, the credential is requested next to that query to save time, and
// dropped unused if 4 or 5 then refuses:
//   1 method is not POST                        -> 405 'method' + Allow: POST
//   2 Origin missing or not this origin ('null') -> 403 'origin'. A speed bump only: scripts can forge Origin. It
//                                                   stops other sites harvesting credentials through visitors.
//   3 a secret / variable missing or malformed   -> 503 'not_configured'
//   4 this UTC month's TURN egress unknown       -> 503 'usage_unknown'. Fail-closed: no figure, no credential.
//     (the whole account: every TURN key on it)
//   5 egress >= 500 GB                           -> 503 'cap_reached'
//   6 issuing failed, or no TURN URL left        -> 503 'upstream_error'
//   7 otherwise                                  -> 200 {iceServers: [{urls, username, credential}]}, TURN only
// Every body is {iceServers: [...], reason?}. Anything but 200 means "STUN only" to the client. `reason` is for the
// operator (curl, Pages real-time tail); it is not an E-* code and never reaches the UI or diagnostics.
//
// Stores nothing except the month's usage lookup in the Cache API: the egress figure for 60 s, or an 'unknown' marker
// for 15 s after a failed lookup (no GraphQL call while it lasts, so a rate-limited query is not retried per request).
// Concurrent lookups in one isolate share one GraphQL call; that shared lookup counts as unknown if it is still running
// after 2.2 s. A cached 'unknown' = no upstream call. Never reads or forwards the client IP. Logs one line on 503 only,
// with no request headers, tokens, IDs, credentials or upstream bodies. No @cloudflare/workers-types: the two Pages
// types this file needs are declared below.
//
// Revoke sweep (ADR-0006 ladder step 1.5, contract functions.api_turn.revoke_sweep, 1.0.4-p9): a credential already
// issued stays valid for its 6 h TTL, so the cap alone cannot stop an abuser who fetched credentials before it closed.
// Each time a request reads the usage afresh (a cache miss that got a figure), it also hands one sweep to waitUntil:
// this key's top 40 usernames by egress over yesterday and today (UTC), then a revoke for each one over 1 GB, or for
// every one with egress at all once the cap is reached. Nothing is stored, so the sweep cannot know what it revoked
// before; a revoked username can be picked again (harmless: Cloudflare answers 404, so ok < n in the log is normal
// after abuse). The sweep never changes the response, the cap decision, the issue or the usage cache, never rejects,
// and logs at most one line ({turn: 'revoke', n, ok}) only when it revoked, skipped a row or could not read the top
// list — never a username or a token. Its subrequests: top query 1 + revokes <= 40, so one invocation makes <= 43
// (usage 1 + top 1 + issue <= 1 + 40) of the 50 allowed.
// What a revoke does, measured 2026-12-23 (U-3): it cuts the credential's open relays after 2-4 min, but Cloudflare
// still accepted the same credential for new ones 30 min later (31 of 31 tries). So the sweep interrupts a heavy user
// and does not lock one out. The hard limits are the TTL (an expired credential is refused) and the cap.

/** Pages environment (dashboard, Preview and Production). Values only reach a deployment made after they are set. */
export interface Env {
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** API token with "Account Analytics: Read". */
  CF_ANALYTICS_TOKEN?: string;
  /** Plain variable, not a secret. */
  CF_ACCOUNT_ID?: string;
}

/** The part of the Pages Functions EventContext this handler uses. */
interface PagesContext {
  request: Request;
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
}

/** Test seam: everything handleTurn reaches outside itself. */
export interface TurnDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  cache: Pick<Cache, 'match' | 'put'> | null;
  now: () => number;
  waitUntil: (promise: Promise<unknown>) => void;
}

export interface TurnServer {
  urls: string[];
  username: string;
  credential: string;
}

type Unavailable = 'not_configured' | 'usage_unknown' | 'cap_reached' | 'upstream_error';
type Reason = 'method' | 'origin' | Unavailable;

/** Shown in the one 503 log line. Undefined fields drop out of JSON.stringify. */
interface Detail {
  status?: number | undefined;
  gql?: string | undefined;
  /** The 'unknown' marker answered: no GraphQL call was made (tells it apart from a timeout, which has no status). */
  cached?: true | undefined;
}

/** A usage lookup: this month's account-wide TURN egress in bytes, or null when it cannot be known. */
type Usage = Detail & { bytes: number | null };

// Free tier is 1,000 GB a month per account, shared with the SFU; Cloudflare has no spend cap. The figure is every
// TURN key on the account (USAGE_QUERY has no keyId filter), so replacing the key or giving Preview and Production
// keys of their own does not reopen the cap. The 500 GB of headroom covers the ~30 s analytics lag, the 60 s cache,
// honest sessions still relaying and one abusive allocation at full rate for a whole TTL (45 GB/h x 6 h = 270 GB). It
// does not bound many allocations on credentials issued before the cap closed (ADR-0006 abuse 3).
// ponytail: UTC calendar month + account-wide TURN only; switch the range to the billing period if the first invoice
// shows a non-calendar cycle, and lower the cap if the SFU is ever used on this account
const CAP_BYTES = 500_000_000_000;
// 6 h: one session (one transport) reuses its credential for every peer connection and in-session recovery, and an
// expired credential drops the relay about a minute later (measured 2026-12-23; TURN FAQ). 48 h is the maximum, but
// expiry is the one thing that ends an abuser's credential for good (see the header), so exposure grows with the TTL.
// ponytail: a relayed session longer than 6 h drops and must reopen the link (same seat), add a setConfiguration()
// refresh after the first such report.
const TTL_SECONDS = 21_600;
const ISSUE_TIMEOUT_MS = 1_000;
// Was 1.2 s: 2 of 14 cache misses ran into it on the preview (2026-12-24), and a player who needs the relay cannot join
// then. 2 s fits the client's 2.5 s because the issue call runs next to the usage query, not after it.
const USAGE_TIMEOUT_MS = 2_000;
const USAGE_CACHE_SECONDS = 60;
// Long enough to stop a request burst from re-asking a rate-limited GraphQL, short enough that a passing outage
// costs at most 15 s of STUN-only joins per data centre.
const UNKNOWN_CACHE_SECONDS = 15;
const GQL_MESSAGE_MAX = 200;

// The key ID is a path segment of the issue URL and the account ID a GraphQL variable: '/', '?' or '#' in either
// would retarget the call, so both must be plain identifiers.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
// RFC 7065 turnURI without transport-ext: "turn" / "turns" ":" host [":" port] ["?transport=" ("udp" / "tcp")]. host =
// a DNS name or IPv4 address, or an IPv6 literal in brackets; no userinfo, path or other query. Anything looser can
// make the browser's RTCPeerConnection constructor throw (Chrome: "ICE server parsing failed"), and Trystero builds
// its peers outside a try, so one bad URL would fail every connection, direct ones too. Matched after lower-casing
// the scheme (RFC 3986: schemes are case-insensitive); the parameter stays lower case as WebRTC compares it.
const TURN_URI = /^turns?:(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?::([1-9][0-9]{0,4}))?(?:\?transport=(?:udp|tcp))?$/;

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
// Names from Cloudflare TURN Analytics (updated 2026-06-03): dataset callsTurnUsageAdaptiveGroups, sum.egressBytes
// ("Total bytes sent from TURN servers to clients", the billed direction), filters date_geq / date_leq. Variable types
// string / Date: GraphQL Analytics "Querying basics". No keyId filter: the cap counts the whole account (R1-L21).
// Grouped by keyId, so the month comes back as one group per TURN key (none before first use) and parseUsage sums
// them. A full page (USAGE_GROUPS groups) may have cut groups off, so it counts as unknown.
const USAGE_GROUPS = 100;
const USAGE_QUERY = `query TurnEgress($accountTag: string, $dateFrom: Date, $dateTo: Date) { viewer { accounts(filter: {accountTag: $accountTag}) { callsTurnUsageAdaptiveGroups(limit: ${USAGE_GROUPS}, filter: {date_geq: $dateFrom, date_leq: $dateTo}) { dimensions { keyId } sum { egressBytes } } } } }`;

// The sweep's top list: this key only (a revoke works with this key's token alone), one row per username summed over
// yesterday and today (a 6 h credential's use fits in two UTC dates), biggest first. A full page of TOP_USERS rows is
// the normal answer here (cutting the list is the point); a longer one does not match the query and is refused.
const TOP_USERS = 40;
const TOP_QUERY = `query TurnTopUsers($accountTag: string, $keyId: string, $dateFrom: Date, $dateTo: Date) { viewer { accounts(filter: {accountTag: $accountTag}) { callsTurnUsageAdaptiveGroups(limit: ${TOP_USERS}, filter: {keyId: $keyId, date_geq: $dateFrom, date_leq: $dateTo}, orderBy: [sum_egressBytes_DESC]) { dimensions { username } sum { egressBytes } } } } }`;
// Over 1 GB in two dates: 16x what an honest relayed player uses in 6 h (4-10 MB/h), reached by one abusive allocation
// (50-100 Mbps) in about 80-160 s.
const OVER_BYTES = 1_000_000_000;
// A username goes into the revoke URL path as it is, so it must be one plain path segment: '/', '?', '#', '%', a space,
// or the whole name being '.' or '..' (dot segments, which URL parsing resolves away) would retarget the call (another
// path, another key). Cloudflare calls it an opaque string; the real ones are 82 chars with one '.' (2026-12-23, U-3).
const USERNAME = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,256}$/;
// One deadline shared by every revoke of a sweep, not one per call: workerd queues fetches beyond 6 open connections
// per invocation, and a per-call 1 s timeout would spend itself in that queue, so the last revokes of a big list (the
// abuse case) would never start. 40 revokes / 4 free connections (6 - issue - cache put) x 1 s = 10 s, and with the top
// query's 2 s the sweep ends within 12 s, well inside waitUntil's 30 s.
const REVOKE_DEADLINE_MS = 10_000;

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

/** Pages entry point. Takes every method, so a non-POST gets 405 instead of falling through to static assets. */
export function onRequest(context: PagesContext): Promise<Response> {
  // caches.default is Cloudflare's per-data-centre cache. Other runtimes (node tests) have no `caches`: no cache.
  const cache = typeof caches === 'undefined' ? null : ((caches as CacheStorage & { default?: Cache }).default ?? null);
  return handleTurn(context.request, context.env, {
    // Wrapped: Workers throw "Illegal invocation" when fetch is called as a method of another object (deps.fetch).
    fetch: (input, init) => fetch(input, init),
    cache,
    now: () => Date.now(),
    waitUntil: (promise) => context.waitUntil(promise),
  });
}

export async function handleTurn(request: Request, env: Env, deps: TurnDeps): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { iceServers: [], reason: 'method' }, { Allow: 'POST' });
  const origin = request.headers.get('Origin');
  if (origin === null || origin !== new URL(request.url).origin) return reply(403, { iceServers: [], reason: 'origin' });

  const config = readConfig(env);
  if (config === null) return unavailable('not_configured');

  // Set only when this request itself reads the usage afresh. Used only once the figure has passed both checks below.
  // A refusal does not wait for it and drops it: never sent, logged or stored. An unused credential costs nothing.
  const early: { issued?: Promise<Issued> } = {};
  const usage = await monthEgress(request, config, deps, () => {
    early.issued = issue(config, deps);
  });
  if (usage.bytes === null) return unavailable('usage_unknown', usage);
  if (usage.bytes >= CAP_BYTES) return unavailable('cap_reached');

  // Cache hits and requests that joined another one's lookup ask here.
  const issued = await (early.issued ?? issue(config, deps));
  if (issued.servers.length === 0) return unavailable('upstream_error', issued);
  return reply(200, { iceServers: issued.servers });
}

interface Config {
  keyId: string;
  turnToken: string;
  analyticsToken: string;
  accountId: string;
}

function readConfig(env: Env): Config | null {
  const { TURN_KEY_ID: keyId, TURN_KEY_API_TOKEN: turnToken, CF_ANALYTICS_TOKEN: analyticsToken, CF_ACCOUNT_ID: accountId } = env;
  const filled = (v: unknown): v is string => typeof v === 'string' && v !== '';
  if (!filled(turnToken) || !filled(analyticsToken) || !filled(keyId) || !filled(accountId)) return null;
  if (!ID.test(keyId) || !ID.test(accountId)) return null;
  return { keyId, turnToken, analyticsToken, accountId };
}

// Deadline for the whole shared lookup (digest, cache read, GraphQL). Only the GraphQL call has a timeout of its own,
// so without this a cache.match or digest that never settles would hold every later request in the isolate. 200 ms
// above the GraphQL timeout (digest and cache read take a few ms), so the answer still beats the client's 2.5 s.
const LOOKUP_DEADLINE_MS = USAGE_TIMEOUT_MS + 200;

// In-flight lookups by UTC month ('YYYY-MM'). One isolate serves one deployment, so one env: the month is the whole
// key. The entry goes as soon as its lookup settles or reaches LOOKUP_DEADLINE_MS, whichever comes first.
// ponytail: dedupes within one isolate only, and a lookup stuck until the deadline fails (503, STUN only) every request
// that joined it; put the lookup behind a shared lock (Durable Object) if the tail shows GraphQL rate-limit 503s under
// load, and give cache.match a short timeout of its own if status-less usage_unknown lines come in bursts
const inflight = new Map<string, Promise<Usage>>();

/**
 * This UTC month's account-wide TURN egress, in bytes, or null when it cannot be known. Concurrent callers in this
 * isolate share one lookup. Never rejects: anything unexpected is unknown (fail-closed), and so is a lookup still
 * running at LOOKUP_DEADLINE_MS (it may still finish and write the cache, but no request waits for it any more).
 * `onMiss` runs at most once, right after the GraphQL query went out, and only for the request that started the lookup.
 */
function monthEgress(request: Request, config: Config, deps: TurnDeps, onMiss: () => void): Promise<Usage> {
  const today = new Date(deps.now()).toISOString().slice(0, 10); // 'YYYY-MM-DD', UTC
  const month = today.slice(0, 7);
  const joined = inflight.get(month);
  if (joined !== undefined) return joined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Usage>((resolve) => {
    timer = setTimeout(() => resolve({ bytes: null }), LOOKUP_DEADLINE_MS);
  });
  const flight: Promise<Usage> = Promise.race([lookUpUsage(request, config, deps, today, onMiss), deadline])
    .catch((): Usage => ({ bytes: null }))
    .finally(() => {
      clearTimeout(timer);
      // Removes only this lookup's own entry. Nothing replaces an entry today (a lookup starts only when its month has
      // none), so this is a guard that keeps the delete safe if that ever changes.
      if (inflight.get(month) === flight) inflight.delete(month);
    });
  inflight.set(month, flight);
  // Workers may cancel async work that is neither awaited nor passed to waitUntil when the invocation that started it
  // ends. Without this, a starting client that disconnects could leave the requests that joined waiting on a lookup
  // that never finishes. The deadline above bounds how long this keeps the invocation alive (well under 30 s).
  deps.waitUntil(flight);
  return flight;
}

/** The cache first (figure or 'unknown' marker), else one GraphQL query whose outcome is cached either way. */
async function lookUpUsage(request: Request, config: Config, deps: TurnDeps, today: string, onMiss: () => void): Promise<Usage> {
  const key = new URL(`/api/turn/__usage/${await cacheTag(config)}/${today.slice(0, 7)}`, request.url).href;
  const hit = await readCache(deps, key);
  if (hit !== null) return hit;
  const asking = queryUsage(config, deps, today);
  onMiss();
  const usage = await asking;
  // Only here: a fresh figure, in the request that started the lookup (joiners and cache hits never get this far).
  // Handed to waitUntil and not awaited, so neither the shared lookup nor the response waits for the sweep.
  if (usage.bytes !== null) deps.waitUntil(sweep(config, deps, today, usage.bytes >= CAP_BYTES ? 'all' : 'over'));
  writeCache(deps, key, usage.bytes);
  return usage;
}

/**
 * First 16 hex chars of SHA-256(TURN_KEY_ID ':' CF_ACCOUNT_ID). Part of the cache key so that nothing that does not
 * know the secrets can name (and plant) the entry; the raw IDs never appear in it. A new key gives a new entry.
 */
async function cacheTag(config: Config): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${config.keyId}:${config.accountId}`));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function queryUsage(config: Config, deps: TurnDeps, today: string): Promise<Usage> {
  let status: number | undefined;
  try {
    const res = await deps.fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.analyticsToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: USAGE_QUERY, variables: { accountTag: config.accountId, dateFrom: `${today.slice(0, 7)}-01`, dateTo: today } }),
      signal: AbortSignal.timeout(USAGE_TIMEOUT_MS),
    });
    status = res.status;
    if (!res.ok) return { bytes: null, status };
    const parsed = parseUsage(await res.json());
    if (parsed.bytes === null) return { bytes: null, status, gql: parsed.gql === undefined ? undefined : redact(parsed.gql, config) };
    return { bytes: parsed.bytes };
  } catch {
    // Network error, timeout (AbortSignal), a body that is not JSON, or a header value fetch refuses.
    return { bytes: null, status };
  }
}

/**
 * Sum of sum.egressBytes over the groups (one per TURN key). Accepted: 2xx JSON with no errors, exactly one account,
 * a group array shorter than the page size. An empty array is 0 bytes (nothing used yet this month). Anything else,
 * including a full page that may have been cut short, is unknown (null).
 */
function parseUsage(body: unknown): { bytes: number | null; gql?: string } {
  const answer = groupsOf(body, (n) => n < USAGE_GROUPS);
  if (answer.groups === null) return answer.gql === undefined ? { bytes: null } : { bytes: null, gql: answer.gql };
  let total = 0;
  for (const group of answer.groups) {
    const bytes = isRecord(group) && isRecord(group.sum) ? byteCount(group.sum.egressBytes) : null;
    if (bytes === null) return { bytes: null };
    total += bytes;
  }
  return { bytes: Number.isFinite(total) ? total : null };
}

/**
 * The group array of a callsTurnUsageAdaptiveGroups answer: 2xx JSON with no errors (absent, null or []), exactly one
 * account, and a group array whose length `fits` (the usage query: shorter than a page; the top list: at most one).
 * Otherwise null, with the first GraphQL error message when there is one (for the log, redacted by the caller).
 */
function groupsOf(body: unknown, fits: (length: number) => boolean): { groups: unknown[]; gql?: undefined } | { groups: null; gql?: string } {
  if (!isRecord(body)) return { groups: null };
  const { errors } = body;
  if (errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0)) {
    const first: unknown = Array.isArray(errors) ? errors[0] : undefined;
    return isRecord(first) && typeof first.message === 'string' ? { groups: null, gql: first.message } : { groups: null };
  }
  const data = isRecord(body.data) ? body.data : null;
  const viewer = data !== null && isRecord(data.viewer) ? data.viewer : null;
  const accounts = viewer?.accounts;
  if (!Array.isArray(accounts) || accounts.length !== 1) return { groups: null };
  const account: unknown = accounts[0];
  const groups = isRecord(account) ? account.callsTurnUsageAdaptiveGroups : undefined;
  return Array.isArray(groups) && fits(groups.length) ? { groups: groups as unknown[] } : { groups: null };
}

/** A finite number >= 0, or a string of decimal digits (GraphQL may send big integers as strings); else null. */
function byteCount(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// A cache value is '<bytes>:<writtenAtMs>' or 'unknown:<writtenAtMs>', decimal digits only.
const CACHED = /^(\d+|unknown):(\d+)$/;

/**
 * The cached lookup, or null (a miss). A value is believed only within its own lifetime, counted from the time
 * written into it: a figure 0-60 s old, the marker 0-15 s old. So an entry planted or kept with a long max-age, a
 * future timestamp or the old digits-only format is a miss, and the usage query decides again.
 * Example (now = 1_000_000): '42:960000' -> {bytes: 42}; '42:939999' -> null (stale); 'unknown:990000' -> marker.
 */
async function readCache(deps: TurnDeps, key: string): Promise<Usage | null> {
  if (deps.cache === null) return null;
  let text: string;
  try {
    const hit = await deps.cache.match(key);
    if (hit === undefined) return null;
    text = await hit.text();
  } catch {
    return null; // a failing cache is a miss: the usage query still decides
  }
  const [, value, writtenAt] = CACHED.exec(text) ?? [];
  const age = deps.now() - Number(writtenAt);
  if (value === 'unknown') return age >= 0 && age <= UNKNOWN_CACHE_SECONDS * 1000 ? { bytes: null, cached: true } : null;
  return value !== undefined && age >= 0 && age <= USAGE_CACHE_SECONDS * 1000 ? { bytes: Number(value) } : null;
}

/** Caches a looked-up figure for 60 s, or the 'unknown' marker for 15 s (bytes null). */
function writeCache(deps: TurnDeps, key: string, bytes: number | null): void {
  const cache = deps.cache;
  if (cache === null) return;
  // Written after the response (waitUntil). A failed put only costs one more GraphQL call later.
  const [text, seconds] = bytes === null ? ['unknown', UNKNOWN_CACHE_SECONDS] : [String(Math.ceil(bytes)), USAGE_CACHE_SECONDS];
  const value = new Response(`${text}:${deps.now()}`, { headers: { 'Cache-Control': `max-age=${seconds}` } });
  deps.waitUntil(
    (async () => {
      try {
        await cache.put(key, value);
      } catch {
        // swallowed on purpose: see above
      }
    })(),
  );
}

type SweepMode = 'all' | 'over';

/** What one sweep did: revokes started (n), answered 204 (ok), unusable rows, and whether the top list failed (why). */
interface SweepResult {
  n: number;
  ok: number;
  skipped: number;
  failed: boolean;
  status?: number | undefined;
  gql?: string | undefined;
}

/**
 * Ladder step 1.5 (see the header): revokes this key's heavy credentials, after the response. `mode` 'all' (the fresh
 * figure reached the cap) takes every username with egress > 0; 'over' takes those above OVER_BYTES. Never rejects:
 * every failure (top query, parse, revoke, abort) ends as "fewer revokes", which is the behaviour before this step.
 * Example: 'over', rows [{u1, 5e9}, {u2, 1e9}, {'a/b', 9e9}] -> one revoke (u1), log {turn: 'revoke', n: 1, ok: 1,
 * skipped: 1}; no row over 1 GB and none skipped -> no call, no log.
 */
// ponytail: at most 40 revokes per fresh usage read, and revoked users keep their slots for two UTC dates (nothing is
// stored), so abuse with more than 40 credentials is revoked slowly; a revoke log line with n = 40 means incident
// response (delete the TURN key), and move the top query to a recent time window if the dataset offers a minute-level
// datetime filter
// ponytail: request-driven, no /api/turn traffic means no sweep, so credentials fetched in one burst live until the
// next request (worst case the 6 h TTL); add a 1-minute Cron Trigger Worker running the same sweep (SC5 exception,
// user decision) if dashboard egress grows with no revoke lines
async function sweep(config: Config, deps: TurnDeps, today: string, mode: SweepMode): Promise<void> {
  try {
    const r = await sweepOnce(config, deps, today, mode);
    // Quiet when there was nothing to do (the usual 'over' sweep), so the tail does not fill up once a minute.
    if (r.n > 0 || r.skipped > 0 || r.failed) {
      console.warn(JSON.stringify({ turn: 'revoke', n: r.n, ok: r.ok, skipped: r.skipped > 0 ? r.skipped : undefined, status: r.status, gql: r.gql }));
    }
  } catch {
    // swallowed on purpose: a sweep must never reject inside waitUntil (contract revoke_sweep.isolation)
  }
}

async function sweepOnce(config: Config, deps: TurnDeps, today: string, mode: SweepMode): Promise<SweepResult> {
  const top = await queryTop(config, deps, today);
  if (top.rows === null) return { n: 0, ok: 0, skipped: 0, status: top.status, gql: top.gql, failed: true };
  const targets = top.rows.filter((r) => (mode === 'all' ? r.egress > 0 : r.egress > OVER_BYTES));
  if (targets.length === 0) return { n: 0, ok: 0, skipped: top.skipped, failed: false };
  const signal = AbortSignal.timeout(REVOKE_DEADLINE_MS);
  const results = await Promise.allSettled(targets.map((r) => revoke(config, deps, r.username, signal)));
  const ok = results.filter((r) => r.status === 'fulfilled' && r.value).length;
  return { n: targets.length, ok, skipped: top.skipped, failed: false };
}

/**
 * This key's top usernames by egress over yesterday and today (UTC dates of the same now() as the usage query; the
 * date before 2026-12-01 is 2026-11-30). rows null = the list could not be read (status / gql say why). A row is used
 * only with a valid username and a byte count; any other row is skipped and counted, whatever its egress, so a change
 * in Cloudflare's username format shows up in the log instead of turning the sweep off silently.
 */
async function queryTop(config: Config, deps: TurnDeps, today: string): Promise<Detail & { rows: { username: string; egress: number }[] | null; skipped: number }> {
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  let status: number | undefined;
  try {
    const res = await deps.fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.analyticsToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: TOP_QUERY, variables: { accountTag: config.accountId, keyId: config.keyId, dateFrom: yesterday, dateTo: today } }),
      signal: AbortSignal.timeout(USAGE_TIMEOUT_MS),
    });
    status = res.status;
    if (!res.ok) return { rows: null, skipped: 0, status };
    const answer = groupsOf(await res.json(), (n) => n <= TOP_USERS);
    if (answer.groups === null) return { rows: null, skipped: 0, status, gql: answer.gql === undefined ? undefined : redact(answer.gql, config) };
    const rows: { username: string; egress: number }[] = [];
    let skipped = 0;
    for (const group of answer.groups) {
      const username = isRecord(group) && isRecord(group.dimensions) ? group.dimensions.username : undefined;
      const egress = isRecord(group) && isRecord(group.sum) ? byteCount(group.sum.egressBytes) : null;
      if (typeof username === 'string' && USERNAME.test(username) && egress !== null) rows.push({ username, egress });
      else skipped += 1;
    }
    return { rows, skipped };
  } catch {
    // Network error, timeout (AbortSignal), a body that is not JSON: no list, so no revoke.
    return { rows: null, skipped: 0, status };
  }
}

/** One revoke; true only for 204. The body is never read, only closed, so the connection is not held. No retry. */
async function revoke(config: Config, deps: TurnDeps, username: string, signal: AbortSignal): Promise<boolean> {
  try {
    const res = await deps.fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${config.keyId}/credentials/${username}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.turnToken}` },
      signal,
    });
    try {
      res.body?.cancel().catch(() => undefined);
    } catch {
      // a body that cannot be cancelled (already locked) is left to the runtime
    }
    return res.status === 204;
  } catch {
    return false; // network error or the shared deadline: absorbed, the next sweep picks this username again
  }
}

/** What one issue call gave: the TURN entries, none when it failed (status says how far it got). */
type Issued = Detail & { servers: TurnServer[] };

/** Asks Cloudflare for one credential set and keeps its TURN entries (see turnEntries). No retry. Never rejects. */
async function issue(config: Config, deps: TurnDeps): Promise<Issued> {
  let status: number | undefined;
  try {
    const res = await deps.fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${config.keyId}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.turnToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
      signal: AbortSignal.timeout(ISSUE_TIMEOUT_MS),
    });
    status = res.status;
    if (!res.ok) return { servers: [], status };
    return { servers: turnEntries(await res.json()), status };
  } catch {
    return { servers: [], status };
  }
}

/**
 * The TURN entries of Cloudflare's iceServers, rebuilt with known fields only. Kept URLs pass turnUrl (RFC 7065 shape,
 * not port 53). Cloudflare's stun entry goes: the client has its own STUN. An entry needs a non-empty username and
 * credential.
 * Example: [{urls: ['stun:…:3478']}, {urls: ['turn:…:3478?transport=udp', 'turn:…:53?transport=udp'], username: 'u',
 * credential: 'c'}] -> [{urls: ['turn:…:3478?transport=udp'], username: 'u', credential: 'c'}]
 */
function turnEntries(body: unknown): TurnServer[] {
  const list = isRecord(body) ? body.iceServers : undefined;
  if (!Array.isArray(list)) return [];
  const out: TurnServer[] = [];
  for (const entry of list as unknown[]) {
    if (!isRecord(entry)) continue;
    const { urls, username, credential } = entry;
    if (typeof username !== 'string' || username === '' || typeof credential !== 'string' || credential === '') continue;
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

/** A GraphQL error message for the log: the configured secrets and IDs cut out first, then the first 200 chars. */
function redact(message: string, config: Config): string {
  let out = message;
  for (const secret of [config.turnToken, config.analyticsToken, config.keyId, config.accountId]) out = out.replaceAll(secret, '[redacted]');
  return out.slice(0, GQL_MESSAGE_MAX);
}

function unavailable(reason: Unavailable, detail: Detail = {}): Response {
  // The response's one log line (Pages real-time tail, nothing stored); the sweep's own line is in sweep().
  console.warn(JSON.stringify({ turn: reason, status: detail.status, gql: detail.gql, cached: detail.cached }));
  return reply(503, { iceServers: [], reason });
}

function reply(status: number, body: { iceServers: TurnServer[]; reason?: Reason }, extra: Record<string, string> = {}): Response {
  // No CORS headers: same origin only. _headers does not apply to Function responses (Pages Headers doc).
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
