// A-SES-GUEST: createGuestClient({code, profile, deps}) -> TableClient — a friend-room guest (US5, US14, US15).
// The guest renders only what the pinned host sends it: its own H.VIEW projection, H.CHAT, H.NOTICE (D7).
//
// Receive path (protocol.p2p.v1 wire_format.guest_decode, ADR-0004):
//   before the host is pinned  only a peer I sent a G.PROBE to is decoded, size check first; an H.PROOF with s = 0
//                              is checked (one per probe), anything else from it is dropped E-PROTO-NOT-FROM-HOST;
//                              a peer I never probed is not decoded at all
//   after                      ① not the pinned host -> dropped BEFORE decoding (E-PROTO-NOT-FROM-HOST)
//                              ② byteLength <= 65,536 ③ decodeEnvelope ④ validateEnvelope(raw, 'to_guest')
//                              ⑤ applyEnvelope (the same store every client kind uses; no `as PlayerView`, D-P1)
// Ordering: every H.* after the pin must have s > the last one; H.WELCOME and H.REJECT restart the host's count
// (sequence_reset, T-007, T2-011) and are taken without that comparison.
//
// Sending: Envelope bytes to the host only (G.PROBE excepted). act() waits 2 s for H.ACK/H.NACK{c = its s},
// resends the same bytes once, then answers E-ACT-STALE; a view that moved the turn on answers E-ACT-STALE at once.
// chat() waits 2 s and never resends (no double lines). Heartbeat: G.HB every 1 s; 3.5 s without a host frame that
// passes the order check = host_lost (30 s ring), then the local void (SS12: start stacks back, no record,
// closed{reason:'host_lost'}).
// During host_lost the heartbeat is a G.HELLO instead, so a host that dropped me re-admits me when it is back.
// A heartbeat tick that runs 5 s or more after the previous one (guest_silence_judge: this tab itself was frozen that
// long — sleep, a background freeze, a debugger) means the host has most likely dropped me, not that it is gone:
// `ready` -> `reconnecting` and a G.HELLO at once, then the usual 3.5 s wait for its H.WELCOME (design-pre W5 R2 §2.3,
// AC-22 ②: no R-06 for it).
//
// Connection state (conn-stages.ts table): `phase` is where the join or the room really is; `offline` is this
// device's network (window offline / online). While offline the snapshot shows `reconnecting` + E-NET-OFFLINE over
// any live phase, and the phase keeps its deadlines (DV19 join timers, the 30 s void) — the banner never replaces
// them. Back online the proof (pending probes) or the G.HELLO runs again (exceptions 2.3 E-NET-OFFLINE). A seated
// guest that was offline (or frozen, above) is in phase `reconnecting` until the host re-admits it with H.WELCOME
// (s = 1): frames may have been lost meanwhile, so `ready` comes only from H.WELCOME (or, in host_lost, from a host
// frame that passes the order check).
import {
  MAX_ENVELOPE_BYTES,
  PROTOCOL_VERSION,
  decodeEnvelope,
  encodeEnvelope,
  validateEnvelope,
  type Envelope,
  type ErrorCode,
  type GuestMessageType,
  type MessageBodies,
  type PlayerView,
  type RoomSummary,
} from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import { RELAYS, formatRoomCode, loadNetRuntime, parseRoomCode, type NetRuntime, type RoomConnection, type SignalingTransport, type SilenceWatch } from '@/net';
import { forgetActiveGuestRoom, setActiveGuestRoom } from './active-room';
import { createClientStore, initialSnapshot } from './client-store';
import { createJoinErrorRule } from './conn-stages';
import { createDevTap } from './dev-tap';
import { createE2ETap, type TapRow } from './e2e-tap';
import { createRecordSink } from './record-sink';
import { createHostClientWith } from './host';
import { acquireTabHost, type SharedHost } from './shared-host';
import type { Ack, ClientSnapshot, GuestOptions, InviteInfo, TableClient } from './types';

const ACK_WAIT_MS = 2000; // ack_rules: G.ACT resend after 2 s, give up 2 s later; G.CHAT gives up after 2 s
const RESYNC_MIN_GAP_MS = 2000; // G.RESYNC at most once per 2 s (ordering.guest_resync)
// ponytail: relay sockets are polled every 250 ms until one opens (Trystero 0.26.0 has no socket-open event); use an
// event if a Trystero release adds one.
const RELAY_POLL_MS = 250;
// ponytail: G.LEAVE gets a fixed 500 ms before the channel closes, unacknowledged; if hosts report leavers shown as
// "disconnected" (the frame lost), have the host ack G.LEAVE (contract change -> @Paul).
const LEAVE_GRACE_MS = 500;
// Host handover: G.HANDOVER_OK gets this long to leave before this page leaves the room as a guest and joins it
// again as its host (one page joins a room once: the guest connection goes first).
const HANDOVER_GRACE_MS = 200;

type Stage = ClientSnapshot['conn']['stage'];

/** The room ids of api.net.v1 (routes.v1): one Trystero room per code. */
export const roomIdOf = (code: string): string => `cp1-${code}`;

/** link = this page's origin + '/join#' + code: right on production, preview deploys and the dev server alike. */
export function inviteOf(code: string): InviteInfo {
  return { code, display: formatRoomCode(code), link: `${location.origin}/join#${code}` };
}

/** The local void after DV7 (SS12 rule 4): the running hand's seats get their start stacks back. */
function hostLostSummary(view: PlayerView): RoomSummary {
  const hand = view.hand;
  const voided = hand !== null && hand.street !== 'COMPLETE' && hand.street !== 'VOIDED' ? hand : null;
  return {
    reason: 'host_lost',
    voidedHandId: voided?.handId ?? null,
    handsPlayed: view.room.handsPlayed,
    seats: view.seats.flatMap((s) => {
      if (s.occupant === null) return [];
      const start = voided?.startStacks.find((x) => x.seat === s.seat)?.stack;
      return [{ seat: s.seat, name: s.occupant.name, kind: s.occupant.kind, finalStack: start ?? s.occupant.stack }];
    }),
    settings: view.room.settings,
  };
}

export function createGuestClient(opts: GuestOptions): TableClient {
  return createGuestClientWith(opts, null);
}

/**
 * `transport` null = the release Trystero transport from the net runtime; tests pass a Loopback one. Throws
 * CheckyError('E-JOIN-CODE-FORMAT') for a bad code before anything connects.
 */
export function createGuestClientWith(opts: GuestOptions, transport: SignalingTransport | null, acquire: SharedHost['acquire'] = acquireTabHost): TableClient {
  const code = parseRoomCode(opts.code);
  const { deps, profile } = opts;
  const d = deps.config.defaults;
  const log = deps.config.debugLog;
  const t0 = Date.now();
  const store = createClientStore(initialSnapshot('finding_room'), () => Date.now());
  const sink = createRecordSink({ mode: 'friend', hands: deps.hands, config: deps.config });
  const e2e = createE2ETap('guest', deps.config); // null outside an E2E full-capture build (e2e-tap.ts)
  const joinRule = createJoinErrorRule();
  setActiveGuestRoom(code);
  /** This client's room is over for this tab: drop its reconnect entry (never a newer client's, active-room.ts). */
  const forget = (): void => forgetActiveGuestRoom(code);

  let net: NetRuntime | null = null;
  let conn: RoomConnection | null = null;
  let rpk: string | null = null;
  let host: string | null = null; // the pinned host peer id
  let ended = false; // failed / closed / left / disposed: no more traffic
  let cseq = 0; // my envelope s toward the host (H.ACK.c)
  let lastS = 0; // last host s accepted after the pin
  let lastViewS = 0; // s of my last H.VIEW in the host's current count (0 again at every pin and H.WELCOME)
  let lastResyncAt = -Infinity;
  let phase: Stage = 'finding_room';
  let phaseError: ErrorCode | null = null;
  let offline = false;
  let lostAt: { startedAtMs: number; deadlineMs: number } | null = null; // host_lost: the fixed 30 s window
  const probes = new Map<string, string>(); // peer -> nonce of the G.PROBE still waiting for its H.PROOF
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const pending = new Map<number, { resolve: (a: Ack) => void; handId: string | null; turnSeq: number | null; timer: ReturnType<typeof setTimeout> }>();
  let stopBeat: (() => void) | null = null;
  let lastBeatAt = 0; // Date.now() of the last heartbeat tick (or of its start): how late the next one runs
  let silence: SilenceWatch | null = null; // 3.5 s without a host frame taken in order (armed by the first one)
  let hostGone: ReturnType<typeof setTimeout> | null = null;
  let seatTimers: ReturnType<typeof setTimeout>[] = [];
  let relayPoll: ReturnType<typeof setInterval> | null = null;
  let tr: SignalingTransport | null = null; // the transport this page joined with (a handover joins it again as host)
  const known = new Set<string>(); // peers in the room now: after H.MOVED each one may be the new host

  const stage = (): Stage => store.getSnapshot().conn.stage;
  const after = (ms: number, fn: () => void): ReturnType<typeof setTimeout> => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const relays = (): { relaysOpen: number; relaysTotal: number } => {
    const r = conn?.relayStatus() ?? { open: 0, total: 0 };
    return { relaysOpen: r.open, relaysTotal: r.total };
  };
  /** The one writer of `conn`: the phase as is, or `reconnecting` + E-NET-OFFLINE over a live phase while offline. */
  function show(extra: Partial<ClientSnapshot['conn']> = {}): void {
    const away = offline && phase !== 'failed' && phase !== 'closed';
    const next: Stage = away ? 'reconnecting' : phase;
    if (stage() !== next) log(`stage:${next}`, { elapsedMs: Date.now() - t0 });
    store.patch((s) => ({
      ...s,
      conn: {
        ...s.conn,
        stage: next,
        error: away ? 'E-NET-OFFLINE' : phaseError,
        hostLost: phase === 'host_lost' ? lostAt : null,
        reconnecting: away || phase === 'reconnecting',
        ...extra,
      },
    }));
  }
  const setPhase = (next: Stage, error: ErrorCode | null = null, extra: Partial<ClientSnapshot['conn']> = {}): void => {
    phase = next;
    phaseError = error;
    show(extra);
  };

  const settleAll = (ack: Ack): void => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.resolve(ack);
    }
    pending.clear();
  };
  /** No more traffic: every timer stops, the transport is left (after `graceMs`). */
  let left: Promise<void> = Promise.resolve(); // settles when stop() has really left the room
  function stop(graceMs = 0): void {
    if (ended) return;
    ended = true;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    for (const id of seatTimers) clearTimeout(id);
    stopBeat?.();
    if (relayPoll !== null) clearInterval(relayPoll);
    silence?.stop();
    if (hostGone !== null) clearTimeout(hostGone);
    settleAll({ ok: false, code: 'E-ACT-STALE' });
    removeOnline();
    const c = conn;
    if (c !== null) {
      if (graceMs > 0) left = new Promise((resolve) => setTimeout(() => resolve(c.leave()), graceMs));
      else left = Promise.resolve(c.leave());
    }
  }
  /** A join or room failure (AC-9): the code, elapsed ms and relay counts are logged (numbers only). */
  function fail(code: ErrorCode, extra: Partial<ClientSnapshot['conn']> = {}): void {
    if (ended) return;
    log(code, { elapsedMs: Date.now() - t0, ...relays() });
    setPhase('failed', code, extra);
    stop();
  }

  function sendToHost<T extends GuestMessageType>(t: T, b: MessageBodies[T], s?: number): number {
    const env = { v: 1, t, s: s ?? (cseq += 1), b } as Envelope;
    if (conn !== null && host !== null && !ended) conn.send(encodeEnvelope(env), host);
    return env.s;
  }

  // ---- liveness ------------------------------------------------------------------------------------------------
  /** (Re)start the 3.5 s wait for a host frame. */
  function armSilence(): void {
    if (net === null) return;
    if (silence === null) silence = net.heartbeat.watchSilence(d.DV8.hostSilenceMs, onHostSilent);
    else silence.touch();
  }
  /** A frame of the pinned host taken in its current count: it is alive and still knows me, so that ends host_lost. */
  function heardHost(): void {
    if (ended) return;
    armSilence();
    if (phase === 'host_lost' && !offline) {
      if (hostGone !== null) clearTimeout(hostGone);
      hostGone = null;
      lostAt = null;
      setPhase('ready');
    }
  }
  function onHostSilent(): void {
    if (ended || offline) return; // offline is `reconnecting`, not host_lost (no 30 s void)
    if (phase === 'ready' || phase === 'reconnecting') hostLost();
  }
  function hostLost(): void {
    const now = Date.now();
    lostAt = { startedAtMs: now, deadlineMs: now + d.DV7 };
    setPhase('host_lost', 'E-NET-HOST-LOST');
    settleAll({ ok: false, code: 'E-ACT-STALE' });
    if (hostGone !== null) clearTimeout(hostGone);
    hostGone = setTimeout(onHostGone, d.DV7);
  }
  function onHostGone(): void {
    hostGone = null;
    if (ended) return;
    const view = store.getSnapshot().view;
    forget();
    if (view === null) {
      // Welcomed, but no view ever arrived: there is no table to summarise (R-07 needs the seats), so this is a
      // connection failure screen (R-04, failed + E-NET-*) rather than `closed` with `closed: null`.
      fail('E-NET-HOST-GONE');
      return;
    }
    store.patch((s) => ({ ...s, closed: hostLostSummary(view) }));
    log('E-NET-HOST-GONE', { elapsedMs: Date.now() - t0 });
    setPhase('closed', 'E-NET-HOST-GONE');
    stop(); // the voided hand never reaches the record sink: no record for it (SS12-AC3)
  }
  function beat(): void {
    // The tick itself says whether this tab ran: measured whatever the host state, so a re-pin after a host loss
    // does not look like a freeze.
    const now = Date.now();
    const frozen = now - lastBeatAt >= d.guestSilenceMs;
    lastBeatAt = now;
    if (ended || host === null) return;
    if (frozen && phase === 'ready') {
      // My own G.HB were not sent for as long as the host waits before it forgets a conn, and its frames meanwhile
      // may be lost: re-admission (H.WELCOME s = 1, the full view), shown as reconnecting rather than R-06.
      // After a freeze this tick runs before the overdue silence timer — it was due 1 s after the last tick, that one
      // 3.5 s after the last host frame — and armSilence() cancels that timer before it can call host_lost.
      setPhase('reconnecting');
      sendHello();
      armSilence();
      return;
    }
    // In host_lost / reconnecting a G.HELLO re-admits me if the host forgot this conn (5 s silence on its side).
    if (phase === 'host_lost' || phase === 'reconnecting') sendHello();
    else sendToHost('G.HB', {});
  }

  const onOffline = (): void => {
    if (ended || offline) return;
    offline = true;
    silence?.stop();
    if (phase === 'ready') phase = 'reconnecting'; // frames may be lost while away: the host re-admits me once back
    show();
  };
  const onOnline = (): void => {
    if (ended || !offline) return;
    offline = false;
    // exceptions 2.3 E-NET-OFFLINE: run the G.HELLO again (seated: re-admission, H.WELCOME s = 1; taking_seat: the
    // seat request), or the proof again if no host is pinned yet (an H.PROOF may have been lost while offline).
    if (host !== null) sendHello();
    else for (const peer of [...probes.keys()]) probe(peer);
    // ponytail: the host gets the usual 3.5 s to answer, so a WebRTC link that renegotiates slowly after a network
    // change shows host_lost (R-06) for a few seconds before the re-admission; give this wait the DV19 find-host budget
    // if field reports show R-06 right after a guest's own network change.
    if (phase === 'ready' || phase === 'reconnecting') armSilence();
    show();
  };
  function removeOnline(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
  }

  // ---- joining -------------------------------------------------------------------------------------------------
  function sendHello(): void {
    if (rpk === null) return;
    sendToHost('G.HELLO', { proto: PROTOCOL_VERSION, rpk, nick: profile.nickname, avatarSeed: profile.avatarSeed, lang: profile.lang });
  }
  function pin(peer: string): void {
    host = peer;
    probes.clear();
    lastS = 0; // sequence_reset: pinning the host
    lastViewS = 0; // its H.HB.vs counts from its next H.WELCOME, not from my old host session
    store.resetSeq(0);
    if (stopBeat === null && net !== null) {
      lastBeatAt = Date.now();
      stopBeat = net.heartbeat.startHeartbeat(d.heartbeatMs, beat);
    }
    if (phase === 'ready' || phase === 'reconnecting' || phase === 'host_lost') {
      sendHello(); // I had a seat and the host is back: re-admission with the same rpk (H.WELCOME{reconnected})
      return;
    }
    for (const id of seatTimers) clearTimeout(id);
    setPhase('taking_seat');
    sendHello();
    seatTimers = [
      after(d.DV19.seatMs / 2, () => {
        if (phase === 'taking_seat') sendHello(); // the one resend (idempotent on the host)
      }),
      after(d.DV19.seatMs, () => {
        if (phase === 'taking_seat') fail('E-NET-SEAT-TIMEOUT');
      }),
    ];
  }
  function probe(peer: string): void {
    if (ended || host !== null || net === null) return;
    // A repeat probe of the same peer (back online) asks for the same nonce, so a late H.PROOF of the first probe
    // still verifies; the proof binds my peer id, so the peer learns nothing it did not have.
    const n = probes.get(peer) ?? net.createNonce();
    probes.set(peer, n);
    const env = { v: 1, t: 'G.PROBE', s: 0, b: { n } } as Envelope;
    conn?.send(encodeEnvelope(env), peer); // the one message a guest sends to a peer that is not (yet) its host
  }
  function relaysOpened(): void {
    if (relayPoll !== null) clearInterval(relayPoll);
    relayPoll = null;
    if (phase === 'finding_room') setPhase('connecting_host');
  }

  // ---- receiving -----------------------------------------------------------------------------------------------
  /** The decoded envelope, or null after logging why (and noting it on the E2E tap row, when there is one). */
  function decode(frame: Uint8Array, row: TapRow | undefined): Envelope | null {
    if (frame.byteLength > MAX_ENVELOPE_BYTES) {
      drop('E-PROTO-TOO-LARGE', row);
      return null;
    }
    try {
      const env = validateEnvelope(decodeEnvelope(frame), 'to_guest');
      // The value this path decoded anyway: the tap adds no decode (D29). H.HANDOVER carries the room's key: never kept.
      if (row !== undefined && env.t !== 'H.HANDOVER') row.decoded = env;
      return env;
    } catch (e) {
      drop(e instanceof CheckyError ? e.code : 'E-PROTO-MALFORMED', row);
      return null;
    }
  }
  function drop(code: ErrorCode, row: TapRow | undefined): void {
    log(code);
    if (row !== undefined) row.dropCode = code;
  }

  function onFrame(peer: string, frame: Uint8Array): void {
    if (ended) return;
    const row = e2e?.frame(frame); // one row per frame net handed over, before any check
    if (host === null) {
      const n = probes.get(peer);
      if (n === undefined) {
        drop('E-PROTO-NOT-FROM-HOST', row); // never probed: not decoded at all
        return;
      }
      const env = decode(frame, row);
      if (env === null) return;
      if (env.t !== 'H.PROOF' || env.s !== 0) {
        drop('E-PROTO-NOT-FROM-HOST', row);
        return;
      }
      probes.delete(peer); // one H.PROOF per G.PROBE
      const proof = env.b;
      void net!.verifyHostProof(code, conn!.selfId, n, proof).then((ok) => {
        if (ended || host !== null) return;
        if (ok) pin(peer);
        else drop('E-JOIN-HOST-PROOF', row); // that peer is ignored from now on (no new probe until it rejoins)
      });
      return;
    }
    if (peer !== host) {
      drop('E-PROTO-NOT-FROM-HOST', row); // ① before decoding
      return;
    }
    const env = decode(frame, row);
    if (env === null) return;
    // Only a frame taken in order proves the host still counts for me. A dropped one (s <= lastS) can belong to a
    // count the host restarted with an H.WELCOME I lost: ending host_lost on it would leave me `ready` with a stale
    // lastS, dropping every view until the new count passes it (review R1-2 N2). So it is not liveness either: if
    // nothing passes for 3.5 s I go host_lost, whose G.HELLO beats get me a new H.WELCOME.
    // ponytail: a lost H.WELCOME costs ~3.5 s of host_lost (R-06) before a G.HELLO beat re-admits me; if field logs
    // show R-06 right after strategy hand-overs, send G.HELLO on the first dropped H.HB instead of waiting for silence.
    // After handle: an H.REJECT in host_lost fails without passing through `ready`.
    if (handle(env)) heardHost();
  }

  /** Applies one host frame; true when it was taken (H.WELCOME, or s above the last one), false when dropped. */
  function handle(env: Envelope): boolean {
    if (env.t === 'H.PROOF') return false; // a stray proof after the pin carries nothing
    // Sent by the host's main thread (s = 0, outside its count) and only taken from the pinned host (checked above).
    if (env.t === 'H.HANDOVER') {
      void takeOver(env.b);
      return false;
    }
    if (env.t === 'H.MOVED') {
      moved();
      return false;
    }
    if (env.t === 'H.WELCOME') {
      lastS = env.s;
      lastViewS = 0; // the host restarted this conn's count: its H.HB.vs is 0 until the next H.VIEW (ordering.guest_resync)
      store.resetSeq(env.s);
      for (const id of seatTimers) clearTimeout(id);
      seatTimers = [];
      if (hostGone !== null) clearTimeout(hostGone);
      hostGone = null;
      lostAt = null;
      // Seated. A welcome that arrives while this device is still offline keeps `reconnecting`: frames can be lost
      // until it is back, and the G.HELLO sent on `online` asks for the full view again.
      setPhase(offline ? 'reconnecting' : 'ready');
      return true;
    }
    if (env.t === 'H.REJECT') {
      // KICKED / VERSION / OTHER-TAB would be refused again after a refresh: forget the room (FULL / LOCKED may open).
      if (env.b.code === 'E-JOIN-KICKED' || env.b.code === 'E-JOIN-VERSION' || env.b.code === 'E-JOIN-OTHER-TAB') forget();
      // F-JN-03: a reject with E-JOIN-OTHER-TAB always means "this is the host's own browser" (admission ②).
      fail(env.b.code, { hostTab: env.b.code === 'E-JOIN-OTHER-TAB' });
      return false;
    }
    if (env.s <= lastS) return false; // duplicate, late, or from a count restarted by an H.WELCOME I lost
    lastS = env.s;
    switch (env.t) {
      case 'H.HB':
        tap?.heartbeat(Date.now());
        if (env.b.vs > lastViewS && Date.now() - lastResyncAt >= RESYNC_MIN_GAP_MS) {
          lastResyncAt = Date.now();
          sendToHost('G.RESYNC', { last: lastViewS });
        }
        return true;
      case 'H.ACK':
      case 'H.NACK': {
        const p = pending.get(env.b.c);
        if (p === undefined) return true;
        pending.delete(env.b.c);
        clearTimeout(p.timer);
        p.resolve(env.t === 'H.ACK' ? { ok: true } : { ok: false, code: env.b.code });
        return true;
      }
      default:
        break;
    }
    store.resetSeq(env.s - 1); // already ordered above; the store keeps its own copy of the rule
    store.applyEnvelope(env);
    tap?.record(env);
    if (env.t === 'H.VIEW') {
      lastViewS = env.s;
      const view = env.b.view;
      sink.onView(view);
      // ack_rules.G.ACT: the turn moved on without an answer to my pending act -> E-ACT-STALE now.
      for (const [c, p] of pending) {
        if (p.handId === null) continue;
        if (view.hand?.handId !== p.handId || view.hand.turnSeq !== p.turnSeq) {
          pending.delete(c);
          clearTimeout(p.timer);
          p.resolve({ ok: false, code: 'E-ACT-STALE' });
        }
      }
    } else if (env.t === 'H.CHAT') {
      sink.onChat(env.b.line); // the builder keeps bot lines only (N14)
    } else if (env.t === 'H.NOTICE') {
      if (env.b.code === 'N-KICKED') {
        forget();
        fail('E-JOIN-KICKED');
      } else if (env.b.code === 'N-OTHER-TAB') {
        forget(); // my other tab holds the seat now
        fail('E-JOIN-OTHER-TAB', { hostTab: false });
      }
    } else if (env.t === 'H.CLOSED') {
      forget();
      stop();
    }
    return true;
  }

  // ---- host handover (brief rule 9) ------------------------------------------------------------------------------
  /** Another device runs the room now: find it under the same code (same key), then G.HELLO takes my place back. */
  function moved(): void {
    if (ended) return;
    host = null;
    settleAll({ ok: false, code: 'E-ACT-STALE' });
    silence?.stop();
    silence = null; // armed again by the new host's first frame
    setPhase('reconnecting');
    for (const peer of known) probe(peer);
    // No device proved the code in time: the usual host-lost path (30 s, then the local void).
    after(d.DV19.findHostMs, () => {
      if (!ended && host === null && phase === 'reconnecting') hostLost();
    });
  }
  /** I was chosen: import the key, answer G.HANDOVER_OK, leave as a guest, open the room as its host. */
  async function takeOver(b: MessageBodies['H.HANDOVER']): Promise<void> {
    if (ended || net === null) return;
    let identity: Awaited<ReturnType<NetRuntime['importHostIdentity']>>;
    try {
      identity = await net.importHostIdentity(b.key);
    } catch {
      log('E-JOIN-HOST-PROOF');
      return;
    }
    if (identity.code !== code || ended) {
      log('E-JOIN-HOST-PROOF'); // a key of another room: refused, I stay a guest
      return;
    }
    sendToHost('G.HANDOVER_OK', {});
    forget(); // this tab is the host of the room now, not a guest coming back to it
    const via = tr;
    stop(HANDOVER_GRACE_MS);
    // One page is in a room once (Trystero): joining before the old connection is gone would share its end.
    await left;
    try {
      const client = await createHostClientWith({ settings: b.state.settings, profile, deps }, acquire, via, { identity, resume: b.state });
      store.patch((s) => ({ ...s, handover: { kind: 'become_host', client, settings: b.state.settings } }));
    } catch (e) {
      setPhase('failed', e instanceof CheckyError ? e.code : 'E-ENG-INVALID-INIT');
    }
  }

  // ---- wiring ----------------------------------------------------------------------------------------------------
  after(d.DV19.relayMs, () => {
    if (relayPoll !== null && host === null) fail('E-NET-RELAY-UNREACHABLE');
  });
  after(d.DV19.findHostMs, () => {
    if (host === null && (phase === 'finding_room' || phase === 'connecting_host')) fail('E-NET-HOST-NOT-FOUND');
  });
  void (async () => {
    try {
      net = await loadNetRuntime();
      rpk = await deps.device.roomPlayerKey(code);
      tr = transport ?? net.createTransport({ iceServers: await net.getIceServers(), relays: deps.config.getE2EHooks()?.relays ?? RELAYS });
      if (ended) return;
      const c = tr.join(roomIdOf(code));
      conn = c;
      c.onPeerJoin((peer) => {
        known.add(peer);
        joinRule.seen(peer);
        relaysOpened(); // a peer arrived through a relay
        if (host === null) probe(peer);
      });
      c.onPeerLeave((peer) => {
        known.delete(peer);
        probes.delete(peer);
        if (peer !== host || ended) return;
        host = null; // a returning host must prove itself again (same key -> same code)
        if (offline) return; // my own network is down: no host_lost / failure for it; the phase keeps its deadlines
        if (phase === 'ready' || phase === 'reconnecting') hostLost();
        else if (phase === 'taking_seat') fail('E-NET-HOST-LOST');
      });
      c.onMessage(onFrame);
      c.onJoinError((_code, peer) => {
        const joining = phase === 'finding_room' || phase === 'connecting_host' || phase === 'taking_seat';
        if (joining && joinRule.failed(peer, host)) fail('E-NET-ICE-FAILED');
        else log('E-NET-ICE-FAILED', { elapsedMs: Date.now() - t0 }); // not the host, or already seated
      });
      const poll = (): void => {
        if (c.relayStatus().open > 0) relaysOpened();
      };
      relayPoll = setInterval(poll, RELAY_POLL_MS);
      poll();
    } catch {
      fail('E-NET-RELAY-UNREACHABLE'); // the runtime chunk or the device key could not load
    }
  })();

  /**
   * A request answered with H.ACK / H.NACK{c = its s}, outside a turn (G.TAKE_SEAT): 2 s, the same bytes once more
   * (the host applies an s once), 2 s again, then E-ACT-STALE.
   */
  function askOnce<T extends GuestMessageType>(t: T, body: MessageBodies[T]): Promise<Ack> {
    const s = sendToHost(t, body);
    return new Promise<Ack>((resolve) => {
      const timer = setTimeout(() => {
        sendToHost(t, body, s);
        const p = pending.get(s);
        if (p !== undefined) p.timer = setTimeout(() => {
          pending.delete(s);
          resolve({ ok: false, code: 'E-ACT-STALE' });
        }, ACK_WAIT_MS);
      }, ACK_WAIT_MS);
      pending.set(s, { resolve, handId: null, turnSeq: null, timer });
    });
  }

  const client: TableClient = {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (l) => store.subscribe(l),
    act(action) {
      const view = store.getSnapshot().view;
      if (ended || stage() !== 'ready' || view?.hand == null || view.me.seat === null) return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      const { handId, turnSeq } = view.hand;
      const s = sendToHost('G.ACT', { handId, turnSeq, action: { ...action, seat: view.me.seat } });
      const body = { handId, turnSeq, action: { ...action, seat: view.me.seat } };
      return new Promise<Ack>((resolve) => {
        const timer = setTimeout(() => {
          sendToHost('G.ACT', body, s); // the same envelope, the same s: the host applies it once (SS8 rule 4)
          const p = pending.get(s);
          if (p !== undefined) p.timer = setTimeout(() => {
            pending.delete(s);
            resolve({ ok: false, code: 'E-ACT-STALE' });
          }, ACK_WAIT_MS);
        }, ACK_WAIT_MS);
        pending.set(s, { resolve, handId, turnSeq, timer });
      });
    },
    sit: (mode) => void (stage() === 'ready' && sendToHost('G.SIT', { mode })),
    refill: () => void (stage() === 'ready' && sendToHost('G.REFILL', {})),
    takeSeat(seat, entry) {
      if (ended || stage() !== 'ready') return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      return askOnce('G.TAKE_SEAT', { seat, entry });
    },
    standUp: () => void (stage() === 'ready' && sendToHost('G.STAND_UP', {})),
    showCards: () => void (stage() === 'ready' && sendToHost('G.SHOW', {})),
    react: (code) => void (stage() === 'ready' && sendToHost('G.REACT', { code })),
    chat(text) {
      if (stage() === 'host_lost') return Promise.resolve({ ok: false, code: 'E-CHAT-BLOCKED' });
      if (ended || stage() !== 'ready') return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      const s = sendToHost('G.CHAT', { text });
      return new Promise<Ack>((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(s);
          resolve({ ok: false, code: 'E-ACT-STALE' }); // never resent: a late H.CHAT must not show twice
        }, ACK_WAIT_MS);
        pending.set(s, { resolve, handId: null, turnSeq: null, timer });
      });
    },
    leave() {
      if (ended) return Promise.resolve();
      if (host !== null) sendToHost('G.LEAVE', {});
      forget();
      setPhase('closed');
      stop(LEAVE_GRACE_MS);
      return new Promise<void>((resolve) => setTimeout(resolve, LEAVE_GRACE_MS));
    },
    inviteInfo: () => inviteOf(code),
    // Refresh / unmount: the seat stays on the host (disconnected) and cp.session.v1 stays for the reconnect.
    dispose: () => stop(),
  };
  const tap = createDevTap(client, deps.config);
  return client;
}
