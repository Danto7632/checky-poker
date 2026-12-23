// Manual public-relay smoke (story 5-1 AC-1, ADR-0005). Opens one WebSocket per candidate relay and checks that it
// speaks the protocol Trystero needs, then prints one table row per relay. Run by a person, never by CI:
//
//   node frontend/src/net/__smoke__/relay-smoke.ts                   # RELAYS + reserves (public relays — lead only)
//   node frontend/src/net/__smoke__/relay-smoke.ts --only nostr=ws://127.0.0.1:7001 mqtt=ws://127.0.0.1:7002
//
// Node 24 runs this file as it is (type stripping: no enum or namespace here) and has a global WebSocket. Nothing
// imports it (not bundled, no *.test.ts name), so `npm test` never reaches a public relay. Each relay gets one
// connection and one or two messages per run (AC-1: three runs at least an hour apart).
//
// Pass, per relay (AC-1 Then):
//   both    the socket opens within 5 s
//   Nostr   after ["REQ", id, {kinds: [29333], limit: 1}] the first reply is EOSE or EVENT within 5 s; AUTH (NIP-42
//           authentication first), NOTICE, CLOSED, silence or a malformed reply fail. ["CLOSE", id] is sent after.
//   MQTT    the socket opens with the 'mqtt' subprotocol, and an MQTT 3.1.1 CONNECT (clean session, keepalive 30,
//           a short random client id) gets CONNACK return code 0 within 5 s. DISCONNECT is sent after.
// User info in a URL ('public:public@…', shiftr) is sent as the CONNECT username and password and kept out of the
// WebSocket URL, as mqtt.js does for Trystero. Node's WebSocket is not a browser's, so the two-tab browser check of
// AC-1 stays the final word (story 5-1 developer_context [추정]).
//
// Output: the URL, timings and the first reply's type only — no message body, no IP, nothing else about the relay.
import { RELAYS } from '../relays.ts';

export type Strategy = 'nostr' | 'mqtt';

export interface Target {
  strategy: Strategy;
  url: string;
  /** In RELAYS today (false = a reserve candidate). */
  listed: boolean;
}

export interface Result extends Target {
  /** ms from new WebSocket() to open; null when it never opened in time. */
  openMs: number | null;
  /** ms from sending the probe to the first reply; null when none came in time. */
  replyMs: number | null;
  /** 'EOSE' | 'EVENT' | 'AUTH' | … for Nostr, 'CONNACK 0' | 'CONNACK 5' | … for MQTT, or why there was none. */
  reply: string;
  pass: boolean;
}

const OPEN_MS = 5_000;
const REPLY_MS = 5_000;

// All 29 of Trystero 0.26.0's default Nostr relays (@trystero-p2p/nostr defaultRelayUrls), RELAYS.nostr's five included:
// defaultTargets() puts RELAYS first and skips them here, so the list can be pasted from the package as it is.
const NOSTR_DEFAULTS = [
  'wss://0x-nostr-relay.fly.dev', 'wss://bendernostur.duckdns.org:8443', 'wss://cdn.satellite.earth', 'wss://nos.lol',
  'wss://nostr.chaima.info', 'wss://nostr.christiansass.de', 'wss://nostr.rblb.it', 'wss://nostr.red5d.dev',
  'wss://nostr.robosats.org', 'wss://nostr.stakey.net', 'wss://nostrcity-club.fly.dev', 'wss://relay-dev.gulugulu.moe',
  'wss://relay.aarpia.com', 'wss://relay.agentry.com', 'wss://relay.bitmacro.cloud', 'wss://relay.bullishbounty.com',
  'wss://relay.degmods.com', 'wss://relay.flashapp.me', 'wss://relay.grigic.org', 'wss://relay.hackshed.dev',
  'wss://relay.kaleidoswap.com', 'wss://relay.layer.systems', 'wss://relay.nostr.blockhenge.com',
  'wss://relay.nostr.dev.br', 'wss://relay.nostrmap.net', 'wss://relay.novospes.com', 'wss://relay.piazza.today',
  'wss://relay.routstr.com', 'wss://testr.nymble.world',
];
// ADR-0005 MQTT candidates (test.mosquitto.org is out: it failed the W1 spike A1).
const MQTT_CANDIDATES = ['wss://broker.emqx.io:8084/mqtt', 'wss://public:public@public.cloud.shiftr.io', 'wss://broker.hivemq.com:8884/mqtt'];

/** RELAYS first (listed), then every reserve not already listed. */
export function defaultTargets(): Target[] {
  const of = (strategy: Strategy, listed: readonly string[], all: readonly string[]): Target[] => [
    ...listed.map((url) => ({ strategy, url, listed: true })),
    ...all.filter((url) => !listed.includes(url)).map((url) => ({ strategy, url, listed: false })),
  ];
  return [...of('nostr', RELAYS.nostr, NOSTR_DEFAULTS), ...of('mqtt', RELAYS.mqtt, MQTT_CANDIDATES)];
}

/** `--only nostr=<url> mqtt=<url> …` -> those targets (listed = in RELAYS); anything else -> null. */
export function parseArgs(args: readonly string[]): Target[] | null {
  if (args[0] !== '--only' || args.length < 2) return null;
  const targets: Target[] = [];
  for (const arg of args.slice(1)) {
    const m = /^(nostr|mqtt)=(wss?:\/\/.+)$/.exec(arg);
    if (m === null) return null;
    const strategy = m[1] as Strategy;
    const url = m[2]!;
    targets.push({ strategy, url, listed: (RELAYS[strategy] as readonly string[]).includes(url) });
  }
  return targets;
}

/** Probes each target in turn (one connection at a time — light on public relays). */
export async function smoke(targets: readonly Target[], Socket: typeof WebSocket = WebSocket): Promise<Result[]> {
  const out: Result[] = [];
  for (const t of targets) out.push(await probe(t, Socket));
  return out;
}

/** One relay: open, one probe message, the first reply, then a polite goodbye and close. Never rejects. */
export function probe(target: Target, Socket: typeof WebSocket = WebSocket): Promise<Result> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let openMs: number | null = null;
    let sentAt = 0;
    let done = false;
    let ws: WebSocket;
    const { wsUrl, user, pass } = splitUserInfo(target.url);
    const finish = (reply: string, ok: boolean, replyMs: number | null = null, goodbye?: string | Uint8Array<ArrayBuffer>): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        if (goodbye !== undefined && ws.readyState === Socket.OPEN) ws.send(goodbye);
        ws.close();
      } catch {
        // already closing or never constructed
      }
      resolve({ ...target, openMs, replyMs, reply, pass: ok });
    };
    let timer = setTimeout(() => finish('no open (5 s)', false), OPEN_MS);
    try {
      ws = target.strategy === 'mqtt' ? new Socket(wsUrl, ['mqtt']) : new Socket(wsUrl);
    } catch (e) {
      clearTimeout(timer);
      resolve({ ...target, openMs: null, replyMs: null, reply: `bad URL (${e instanceof Error ? e.name : 'error'})`, pass: false });
      return;
    }
    ws.binaryType = 'arraybuffer';
    const subId = `cp-smoke-${crypto.randomUUID().slice(0, 8)}`;
    ws.onopen = () => {
      openMs = Math.round(performance.now() - t0);
      clearTimeout(timer);
      if (target.strategy === 'mqtt' && ws.protocol !== 'mqtt') {
        finish(`subprotocol '${ws.protocol}'`, false);
        return;
      }
      timer = setTimeout(() => finish('no reply (5 s)', false), REPLY_MS);
      sentAt = performance.now();
      ws.send(target.strategy === 'nostr' ? JSON.stringify(['REQ', subId, { kinds: [29333], limit: 1 }]) : mqttConnect(`cpsmoke${crypto.randomUUID().slice(0, 8)}`, user, pass));
    };
    ws.onmessage = (e: MessageEvent<unknown>) => {
      const replyMs = Math.round(performance.now() - sentAt);
      if (target.strategy === 'nostr') {
        const kind = nostrKind(e.data);
        finish(kind, kind === 'EOSE' || kind === 'EVENT', replyMs, JSON.stringify(['CLOSE', subId]));
      } else {
        const rc = connackCode(e.data);
        finish(rc === null ? 'not a CONNACK' : `CONNACK ${rc}`, rc === 0, replyMs, rc === null ? undefined : new Uint8Array([0xe0, 0x00]));
      }
    };
    ws.onerror = () => finish(openMs === null ? 'error before open' : 'error after open', false);
    ws.onclose = (e: CloseEvent) => finish(`closed (${e.code})`, false);
  });
}

/** The first element of a Nostr relay message (["EOSE", id] -> 'EOSE'), or 'malformed'. */
function nostrKind(data: unknown): string {
  if (typeof data !== 'string') return 'malformed';
  try {
    const msg: unknown = JSON.parse(data);
    return Array.isArray(msg) && typeof msg[0] === 'string' ? msg[0].slice(0, 16) : 'malformed';
  } catch {
    return 'malformed';
  }
}

/** The CONNACK return code (0x20 0x02 <flags> <rc>), or null for anything else. */
function connackCode(data: unknown): number | null {
  const b = data instanceof ArrayBuffer ? new Uint8Array(data) : null;
  return b !== null && b.length >= 4 && b[0] === 0x20 && b[1] === 0x02 ? b[3]! : null;
}

/**
 * MQTT 3.1.1 CONNECT: fixed header 0x10 + remaining length, protocol name 'MQTT', level 4, flags (clean session,
 * + username / password when given), keepalive 30 s, then the client id, username and password as length-prefixed
 * UTF-8. Every field here is short, so the remaining length fits one byte (< 128 — checked).
 * Example: mqttConnect('c1') -> 10 0e 00 04 4d 51 54 54 04 02 00 1e 00 02 63 31.
 */
export function mqttConnect(clientId: string, user?: string, pass?: string): Uint8Array<ArrayBuffer> {
  const str = (s: string): number[] => {
    const b = [...new TextEncoder().encode(s)];
    return [b.length >> 8, b.length & 0xff, ...b];
  };
  const flags = 0x02 | (user !== undefined ? 0x80 : 0) | (pass !== undefined ? 0x40 : 0);
  const body = [...str('MQTT'), 0x04, flags, 0x00, 30, ...str(clientId), ...(user !== undefined ? str(user) : []), ...(pass !== undefined ? str(pass) : [])];
  if (body.length > 127) throw new RangeError('mqttConnect: fields too long for a one-byte remaining length');
  return new Uint8Array([0x10, body.length, ...body]);
}

/** 'wss://u:p@host/path' -> {wsUrl: 'wss://host/path', user: 'u', pass: 'p'}; a URL without user info as it is. */
export function splitUserInfo(url: string): { wsUrl: string; user?: string; pass?: string } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { wsUrl: url }; // the WebSocket constructor reports it
  }
  if (u.username === '' && u.password === '') return { wsUrl: url };
  const out = { wsUrl: '', user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) };
  u.username = '';
  u.password = '';
  out.wsUrl = u.href.replace(/\/$/, url.endsWith('/') ? '/' : '');
  return out;
}

/** The result table (aligned columns). */
export function table(results: readonly Result[], at = new Date()): string {
  const rows = results.map((r) => [r.strategy, r.listed ? 'listed' : 'reserve', r.url, r.openMs === null ? '-' : String(r.openMs), r.reply, r.replyMs === null ? '-' : String(r.replyMs), r.pass ? 'PASS' : 'FAIL']);
  const head = ['strategy', 'list', 'url', 'open ms', 'first reply', 'reply ms', 'verdict'];
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (cells: string[]): string => cells.map((c, i) => c.padEnd(width[i]!)).join('  ').trimEnd();
  const pass = (s: Strategy, listed: boolean) => results.filter((r) => r.strategy === s && r.listed === listed && r.pass).length;
  const total = (s: Strategy, listed: boolean) => results.filter((r) => r.strategy === s && r.listed === listed).length;
  return [
    `relay smoke ${at.toISOString()} — listed: nostr ${pass('nostr', true)}/${total('nostr', true)}, mqtt ${pass('mqtt', true)}/${total('mqtt', true)} · reserves: nostr ${pass('nostr', false)}/${total('nostr', false)}, mqtt ${pass('mqtt', false)}/${total('mqtt', false)}`,
    line(head),
    ...rows.map(line),
  ].join('\n');
}

// Runs only as `node …/relay-smoke.ts` (Node sets import.meta.main), never when imported. `process` is read through
// globalThis so the file type-checks under the frontend's DOM-only types.
if ((import.meta as ImportMeta & { main?: boolean }).main === true) {
  const proc = (globalThis as { process?: { argv?: string[]; exitCode?: number } }).process;
  const args = proc?.argv?.slice(2) ?? [];
  const targets = args.length === 0 ? defaultTargets() : parseArgs(args);
  if (targets === null) {
    print('usage: node frontend/src/net/__smoke__/relay-smoke.ts [--only nostr=<ws url> mqtt=<ws url> …]');
    if (proc !== undefined) proc.exitCode = 2;
  } else {
    const results = await smoke(targets);
    print(table(results));
    // Default run: exit 1 when a listed relay fails (reserves are information). --only: every given target counts.
    const judged = args.length === 0 ? results.filter((r) => r.listed) : results;
    if (proc !== undefined) proc.exitCode = judged.every((r) => r.pass) ? 0 : 1;
  }
}

function print(text: string): void {
  // eslint-disable-next-line no-console -- a command-line tool: the table on stdout is its whole output
  console.log(text);
}
