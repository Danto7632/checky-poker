// A-SES-HOST: createHostClient({settings, profile, deps}) -> Promise<HostTableClient> — the friend-room host (US4,
// US7, US12). The dealer is the tab's shared Worker (shared-host.ts lease, R0-L12); this main-thread side only
// moves messages:
//
//   Worker W.OUT{to:'local', env}      -> validateEnvelope('to_guest') -> this device's snapshot (applyEnvelope)
//   Worker W.OUT{to:[conn], bytes}     -> relayOut(msg, conn): opaque bytes straight to the transport (D29)
//   guest frame                        -> rate (20/s) and size (64 KB) limits BEFORE decoding -> decodeEnvelope ->
//                                         G.PROBE: answered here with H.PROOF (s = 0, key and signature only);
//                                         anything else: W.PEER_IN{conn, env: raw} (the Worker validates it)
//   Worker W.BOT_REQ / W.BOT_CANCEL    -> the room's LLM bot bridge (bot-bridge-main.ts) -> W.BOT_RESULT
//   5 s without a guest frame, or its onPeerLeave -> W.PEER_GONE (the seat stays, shown disconnected)
//   W.ONLINE{navigator.onLine && (open relay socket || a guest frame within 3,500 ms)} on every change (PH-02)
// Decoding G.* here is accepted (J-R1-08): a guest's envelope carries only that guest's own action.
//
// Room end: the Worker sends the guests' H.CLOSED before the local one (FIFO), so when the local H.CLOSED arrives
// every guest's bytes have been relayed; then the lease goes back (W.DISPOSE, no terminate) and the transport is
// left. dispose() / a newer room taking the Worker (revoke) / a crash end it at once — the guests then see the host
// leave (host_lost path). The OPENING phase fails after DV19.relayMs with no relay socket: E-NET-RELAY-REGISTER.
import {
  MAX_ENVELOPE_BYTES,
  WORKER_OUTBOUND_TYPES,
  ERROR_CODES,
  decodeEnvelope,
  encodeEnvelope,
  validateEnvelope,
  type BotSpec,
  type Envelope,
  type ErrorCode,
  type HostCommand,
  type RoomHandover,
  type TableConfig,
} from '@checky/engine/protocol';
import { createTable } from '@checky/engine/table';
import { CheckyError } from '@checky/engine/util';
import { RELAYS, loadNetRuntime, type HostSigningIdentity, type NetRuntime, type RoomConnection, type SignalingTransport, type SilenceWatch } from '@/net';
import { createBotBridge } from './bot-bridge-main';
import { createClientStore, initialSnapshot } from './client-store';
import { createDevTap } from './dev-tap';
import { createE2ETap } from './e2e-tap';
import { inviteOf, roomIdOf } from './guest';
import { relayOut } from './host-relay';
import { createRecordSink } from './record-sink';
import { acquireTabHost, type HostLease, type SharedHost } from './shared-host';
import type { Ack, AppConfig, HostOptions, HostTableClient } from './types';

// ponytail: W.ONLINE is recomputed every 500 ms (relay sockets have no open/close event in Trystero 0.26.0), so a
// change shows up to 500 ms late; use socket events if a Trystero release adds them.
const ONLINE_POLL_MS = 500;
// ponytail: the room is left a fixed 1,000 ms after the relayed H.CLOSED so the bytes can leave the DataChannels; if
// guests report no closing summary on a real relay, wait for the channels' bufferedAmount instead.
const CLOSE_GRACE_MS = 1000;
const MALFORMED_LIMIT = 20; // the 21st malformed frame within 10 s ignores the conn (AC-17)
const MALFORMED_WINDOW_MS = 10_000;
const RATE_IGNORE_AFTER_MS = 30_000; // over the rate limit for 30 s in a row: ignored + W.PEER_GONE
// Host handover (brief rule 9): the chosen guest answers G.HANDOVER_OK within 5 s, or the room goes on here.
const HANDOVER_WAIT_MS = 5000;
// After G.HANDOVER_OK: H.MOVED gets this long to leave the DataChannels before the transport is left.
const MOVED_GRACE_MS = 300;

/** A room another device handed over: its key (same code) and its state without cards. */
export interface HostTakeover {
  identity: HostSigningIdentity;
  resume: RoomHandover;
}

type RelayMsg = Parameters<typeof relayOut>[0];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isErrorCode = (v: unknown): v is ErrorCode => typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);

/** The friend-room TableConfig: settings from the screen, the rest from the DV table (never hard-coded). */
function friendConfig(settings: HostOptions['settings'], lang: TableConfig['lang'], d: AppConfig['defaults']): TableConfig {
  return {
    kind: 'friend',
    transport: 'p2p',
    settings: { ...settings },
    lang,
    nextHandDelayMs: d.DV5.nextHandMs,
    nextHandDelayWithRevealMs: d.DV5.withRevealMs,
    maxTimeoutStrikes: d.DV6,
    hostReconnectWaitMs: d.DV7,
    botThinkMs: d.DV25.thinkMs,
    llmDecisionTimeoutMs: d.DV9,
    chatMaxLen: d.DV12.maxLen,
    chatPerSec: d.DV12.perSec,
    botChatMaxLen: d.DV11.maxLen,
    thoughtMaxLen: d.DV13,
    botChatTail: d.DV14,
  };
}

/** Per guest conn: liveness and the abuse limits of protocol.p2p.v1 limits (AC-17). */
interface Peer {
  lastFrameAt: number;
  forwarded: boolean; // the Worker knows this conn (a W.PEER_IN went out)
  silence: SilenceWatch | null; // 5,000 ms without a frame -> W.PEER_GONE (armed by the first forwarded frame)
  windowAt: number;
  count: number;
  overSince: number | null;
  proofWindowAt: number;
  proofs: number;
  malformed: number[];
}

export function createHostClient(opts: HostOptions): Promise<HostTableClient> {
  return createHostClientWith(opts, acquireTabHost, null);
}

/**
 * Rejects CheckyError('E-ENG-INVALID-INIT') for settings the Worker would refuse (friend turnSeconds 15|30|60 only)
 * BEFORE the Worker is acquired, so a bad request neither takes the Worker from a running table nor ends it with
 * W.FATAL (R0-L12 validate_first, lead decision on fix2 O1). The check is createTable itself — the same rule.
 * `transport` null = the release Trystero transport; tests pass a Loopback one.
 */
export async function createHostClientWith(
  opts: HostOptions,
  acquire: SharedHost['acquire'],
  transport: SignalingTransport | null,
  takeover: HostTakeover | null = null,
): Promise<HostTableClient> {
  const { deps, profile } = opts;
  const d = deps.config.defaults;
  const log = deps.config.debugLog;
  const config: TableConfig = {
    ...friendConfig(takeover?.resume.settings ?? opts.settings, profile.lang, d),
    ...(opts.watch === true && takeover === null ? { hostWatches: true as const } : {}),
    ...(takeover === null ? {} : { resume: takeover.resume }),
  };
  createTable(config, { rpk: 'validate-only', nick: profile.nickname, avatarSeed: profile.avatarSeed, lang: profile.lang }); // throws

  const net: NetRuntime = await loadNetRuntime();
  const identity = takeover?.identity ?? (await net.createHostIdentity());
  const code = identity.code;
  const rpk = await deps.device.roomPlayerKey(code);
  const invite = inviteOf(code);
  const t0 = Date.now();

  const store = createClientStore({ ...initialSnapshot('opening_room'), host: { invite, selfOnline: false } }, () => Date.now());
  const sink = createRecordSink({ mode: 'friend', hands: deps.hands, config: deps.config });
  const pending = new Map<number, (ack: Ack) => void>();
  const closeWaiters: (() => void)[] = [];
  const peers = new Map<string, Peer>();
  const ignored = new Set<string>();
  let nextC = 0;
  let ended = false;
  let online = false;
  let conn: RoomConnection | null = null;

  const end = (ack: Ack): void => {
    ended = true;
    settleHandover(ack);
    for (const resolve of pending.values()) resolve(ack);
    pending.clear();
    for (const r of closeWaiters.splice(0)) r();
    clearInterval(onlinePoll);
    clearTimeout(openingTimer);
    for (const p of peers.values()) p.silence?.stop();
    peers.clear();
    bridge.dispose(); // abort the LLM calls still running: their answers would be dropped with the lease anyway
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', recomputeOnline);
      window.removeEventListener('offline', recomputeOnline);
    }
  };
  let left: Promise<void> = Promise.resolve(); // settles when the transport has really left the room
  const leaveTransport = (graceMs: number): void => {
    const c = conn;
    if (c === null) return;
    if (graceMs > 0) left = new Promise((resolve) => setTimeout(() => resolve(c.leave()), graceMs));
    else left = Promise.resolve(c.leave());
  };
  /** Room over (local H.CLOSED, dispose, revoke): the Worker goes back to the tab, the transport is left. */
  const release = (graceMs = 0): void => {
    if (ended) return;
    end({ ok: false, code: 'E-ACT-STALE' });
    lease.release();
    leaveTransport(graceMs);
  };
  /** Crash / W.FATAL (the shared host already discarded the Worker) or a failed relay registration. */
  const fail = (code: ErrorCode): void => {
    if (ended) return;
    log(code, { elapsedMs: Date.now() - t0 });
    store.patch((s) => ({ ...s, conn: { ...s.conn, stage: 'failed', error: code } }));
    end({ ok: false, code });
    leaveTransport(0);
  };

  const e2e = createE2ETap('host', deps.config); // null outside an E2E full-capture build (e2e-tap.ts)
  const lease: HostLease = acquire(() => release());
  const bridge = createBotBridge({ lease, decider: deps.botDecider, onNotice: (code, p) => store.localNotice(code, p), log });
  lease.onCrash(() => fail('E-WORKER-CRASH'));
  lease.onMessage((raw) => {
    if (!isObj(raw) || typeof raw.t !== 'string' || !(WORKER_OUTBOUND_TYPES as readonly string[]).includes(raw.t)) {
      log('E-PROTO-MALFORMED');
      return;
    }
    switch (raw.t) {
      case 'W.OUT':
        if (raw.to === 'local') local(raw.env);
        else if (Array.isArray(raw.to) && conn !== null) relayOut(raw as unknown as RelayMsg, conn); // D29: nothing else touches it
        return;
      case 'W.ERROR':
        if (!isErrorCode(raw.code)) return;
        log(raw.code);
        if (raw.code === 'E-ENG-INVARIANT') {
          const code = raw.code;
          store.patch((s) => ({ ...s, alert: { code, atMs: Date.now() } }));
        }
        return;
      case 'W.FATAL':
        fail(isErrorCode(raw.code) ? raw.code : 'E-WORKER-CRASH');
        return;
      case 'W.HANDOVER':
        if (typeof raw.conn === 'string' && isObj(raw.state)) void handOver(raw.conn, raw.state as unknown as RoomHandover);
        return;
      default:
        return; // W.BOT_REQ / W.BOT_CANCEL: the bot bridge's own listener
    }
  });

  function local(rawEnv: unknown): void {
    let env: Envelope;
    try {
      env = validateEnvelope(rawEnv, 'to_guest');
    } catch (e) {
      const code = e instanceof CheckyError ? e.code : 'E-PROTO-MALFORMED';
      log(code);
      e2e?.local(null, code);
      return;
    }
    e2e?.local(env); // this device's own envelopes only; guest-bound bytes never come here (relayOut, D29)
    if (env.t === 'H.ACK' || env.t === 'H.NACK') {
      const resolve = pending.get(env.b.c);
      pending.delete(env.b.c);
      resolve?.(env.t === 'H.ACK' ? { ok: true } : { ok: false, code: env.b.code });
      return;
    }
    store.applyEnvelope(env);
    tap?.record(env);
    if (env.t === 'H.VIEW') sink.onView(env.b.view);
    else if (env.t === 'H.CHAT') sink.onChat(env.b.line);
    else if (env.t === 'H.CLOSED') release(CLOSE_GRACE_MS);
  }

  // ---- handover (brief rule 9) ---------------------------------------------------------------------------------------
  // The Worker ended the room between hands and posted it without cards (W.HANDOVER). Order, so that two devices
  // never both answer G.PROBE for long: H.HANDOVER (state + key) to the chosen guest only -> its G.HANDOVER_OK ->
  // this side stops answering at once (end), H.MOVED to the others, the transport is left a moment later. Only then
  // does the new host join the room under the same code. No G.HANDOVER_OK within 5 s: the room is opened here again
  // from the same state (W.INIT with config.resume) and the guests are re-admitted by their G.HELLO.
  let handing: { conn: string; ok: () => void } | null = null;
  let wantLeave: boolean | null = null; // handover({leave}) of this device
  const handoverWaiters: ((ack: Ack) => void)[] = [];
  const settleHandover = (ack: Ack): void => {
    for (const r of handoverWaiters.splice(0)) r(ack);
  };
  async function handOver(target: string, state: RoomHandover): Promise<void> {
    const mySeat = store.getSnapshot().view?.me.seat ?? null;
    const leaveToo = wantLeave ?? !state.seats.some((s) => s !== null && s.kind === 'human' && s.rpk === rpk);
    // The key never goes to a log, a tap, the Worker or a snapshot: only into this one envelope's bytes.
    const key = await identity.exportForHandover();
    if (ended || conn === null) return;
    const accepted = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        handing = null;
        resolve(false);
      }, HANDOVER_WAIT_MS);
      handing = {
        conn: target,
        ok: () => {
          clearTimeout(timer);
          handing = null;
          resolve(true);
        },
      };
    });
    conn.send(encodeEnvelope({ v: 1, t: 'H.HANDOVER', s: 0, b: { state, key } }), target);
    if (await accepted) {
      const others = [...peers.keys()].filter((p) => p !== target);
      if (others.length > 0) conn.send(encodeEnvelope({ v: 1, t: 'H.MOVED', s: 0, b: {} }), others);
      settleHandover({ ok: true });
      release(MOVED_GRACE_MS);
      // This tab joins the same room again as a guest: only after this connection has really gone (one page is in a
      // room once — the old connection's end would take the new one with it).
      await left;
      store.patch((s) => ({ ...s, handover: leaveToo ? { kind: 'left' } : { kind: 'become_guest', code } }));
      return;
    }
    if (ended) return;
    settleHandover({ ok: false, code: 'E-ACT-STALE' });
    // Back to this device: my own seat again (the state names the receiver's seat as hostSeat).
    const back: RoomHandover = mySeat === null ? state : { ...state, hostSeat: mySeat };
    store.resetSeq(-1); // the reopened room counts its local envelopes from the start again
    post({
      t: 'W.INIT',
      config: { ...config, ...(mySeat === null ? { hostWatches: true as const } : {}), resume: back },
      host: { rpk, nick: profile.nickname, avatarSeed: profile.avatarSeed, lang: profile.lang },
    });
  }

  // ---- guests ----------------------------------------------------------------------------------------------------
  const post = (msg: Parameters<HostLease['post']>[0]): void => {
    if (!ended) lease.post(msg);
  };
  function gone(peerId: string): void {
    const p = peers.get(peerId);
    if (p === undefined) return;
    p.silence?.stop();
    peers.delete(peerId);
    if (p.forwarded) post({ t: 'W.PEER_GONE', conn: peerId });
  }
  function ignore(peerId: string, code: ErrorCode): void {
    log(code);
    ignored.add(peerId);
    gone(peerId);
  }
  function peerOf(peerId: string, now: number): Peer {
    let p = peers.get(peerId);
    if (p === undefined) {
      p = { lastFrameAt: now, forwarded: false, silence: null, windowAt: now, count: 0, overSince: null, proofWindowAt: now, proofs: 0, malformed: [] };
      peers.set(peerId, p);
    }
    return p;
  }
  /** False = drop this frame. Over 20/s is dropped; over it for 30 s in a row ignores the conn. */
  function withinRate(peerId: string, p: Peer, now: number): boolean {
    if (now - p.windowAt >= 1000) {
      if (p.count <= d.guestRatePerSec) p.overSince = null;
      p.windowAt = now;
      p.count = 0;
    }
    p.count += 1;
    if (p.count <= d.guestRatePerSec) return true;
    if (p.count === d.guestRatePerSec + 1) log('E-PROTO-RATE'); // once per window
    p.overSince ??= now;
    if (now - p.overSince >= RATE_IGNORE_AFTER_MS) ignore(peerId, 'E-PROTO-RATE');
    return false;
  }
  function malformed(peerId: string, p: Peer, now: number, code: ErrorCode): void {
    log(code);
    p.malformed = [...p.malformed.filter((at) => now - at < MALFORMED_WINDOW_MS), now];
    if (p.malformed.length > MALFORMED_LIMIT) ignore(peerId, 'E-PROTO-MALFORMED');
  }
  function onFrame(peerId: string, frame: Uint8Array): void {
    if (ended || ignored.has(peerId)) return;
    const now = Date.now();
    const p = peerOf(peerId, now);
    if (!withinRate(peerId, p, now)) return;
    if (frame.byteLength > MAX_ENVELOPE_BYTES) {
      log('E-PROTO-TOO-LARGE'); // before decoding
      return;
    }
    p.lastFrameAt = now;
    if (p.forwarded) touch(peerId, p); // any frame is a sign of life (heartbeat.guest_silence_judge — no decoding needed)
    let raw: unknown;
    let env: Envelope;
    try {
      raw = decodeEnvelope(frame);
      env = validateEnvelope(raw, 'to_host');
    } catch (e) {
      malformed(peerId, p, now, e instanceof CheckyError ? e.code : 'E-PROTO-MALFORMED');
      return;
    }
    if (env.t === 'G.PROBE') {
      answerProbe(peerId, p, now, env.b.n);
      return;
    }
    if (env.t === 'G.HANDOVER_OK') {
      if (handing !== null && handing.conn === peerId) handing.ok(); // from anyone else: ignored
      return;
    }
    if (!p.forwarded) {
      p.forwarded = true;
      touch(peerId, p);
    }
    post({ t: 'W.PEER_IN', conn: peerId, env: raw }); // the raw value: the Worker validates it again (trust boundary)
    recomputeOnline();
  }
  /** (Re)start the 5,000 ms silence wait of a conn the Worker knows. */
  function touch(peerId: string, p: Peer): void {
    if (p.silence === null) p.silence = net.heartbeat.watchSilence(d.guestSilenceMs, () => gone(peerId));
    else p.silence.touch();
  }
  function answerProbe(peerId: string, p: Peer, now: number, n: string): void {
    if (now - p.proofWindowAt >= 1000) {
      p.proofWindowAt = now;
      p.proofs = 0;
    }
    p.proofs += 1;
    if (p.proofs > d.proofAnswersPerPeerPerSec) return; // E-PROTO-RATE territory, silently
    void net.signHostProof(identity, peerId, n).then((b) => {
      if (ended || conn === null) return;
      conn.send(encodeEnvelope({ v: 1, t: 'H.PROOF', s: 0, b }), peerId);
    });
  }

  // ---- online (W.ONLINE) -------------------------------------------------------------------------------------------
  function recomputeOnline(): void {
    if (ended || conn === null) return;
    const now = Date.now();
    const recentGuest = [...peers.values()].some((p) => now - p.lastFrameAt < d.hostOnlineFrameWindowMs);
    const next = navigator.onLine && (conn.relayStatus().open > 0 || recentGuest);
    if (next === online) return;
    online = next;
    post({ t: 'W.ONLINE', online: next });
    store.patch((s) => ({
      ...s,
      conn: next && s.conn.stage === 'opening_room' ? { ...s.conn, stage: 'ready' } : s.conn,
      host: s.host === null ? null : { ...s.host, selfOnline: next },
    }));
  }
  const onlinePoll = setInterval(recomputeOnline, ONLINE_POLL_MS);
  const openingTimer = setTimeout(() => {
    if (store.getSnapshot().conn.stage === 'opening_room') {
      fail('E-NET-RELAY-REGISTER');
      lease.release(); // no room was ever reachable: give the Worker back
    }
  }, d.DV19.relayMs);
  if (typeof window !== 'undefined') {
    window.addEventListener('online', recomputeOnline);
    window.addEventListener('offline', recomputeOnline);
  }

  const command = (cmd: HostCommand): Promise<Ack> => {
    if (ended) return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
    nextC += 1;
    const c = nextC;
    return new Promise<Ack>((resolve) => {
      pending.set(c, resolve);
      lease.post({ t: 'W.CMD', cmd, c });
    });
  };
  const send = (cmd: HostCommand): void => post({ t: 'W.CMD', cmd });

  const client: HostTableClient = {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (l) => store.subscribe(l),
    act(action) {
      const view = store.getSnapshot().view;
      if (view?.hand == null || view.me.seat === null) return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      return command({ t: 'ACT', handId: view.hand.handId, turnSeq: view.hand.turnSeq, action: { ...action, seat: view.me.seat } });
    },
    sit: (mode) => send({ t: 'SIT', mode }),
    refill: () => send({ t: 'REFILL' }),
    // fix3 O-2 (decided in 2-1): the same ceiling as practice, no contract change.
    // ponytail: leave() waits for the Worker's H.CLOSED with no time limit — a Worker hung INSIDE a room is outside
    // the W.DISPOSED watchdog; add a timeout that releases the lease if the field shows a Leave that never finishes.
    leave() {
      if (ended || store.getSnapshot().closed !== null) return Promise.resolve();
      const done = new Promise<void>((resolve) => closeWaiters.push(resolve));
      send({ t: 'CLOSE', mode: 'now' });
      return done;
    },
    takeSeat: (seat, entry) => command({ t: 'TAKE_SEAT', seat, entry }),
    standUp: () => send({ t: 'STAND_UP' }),
    showCards: () => send({ t: 'SHOW' }),
    react: (code) => send({ t: 'REACT', code }),
    dealNow: () => send({ t: 'DEAL_NOW' }),
    async handover(seat, o) {
      // The command's H.ACK means "will happen" (after the running hand); the promise ends when the guest took it.
      wantLeave = o.leave;
      const ack = await command({ t: 'HANDOVER', seat, leave: o.leave });
      if (!ack.ok) return ack;
      return new Promise<Ack>((resolve) => handoverWaiters.push(resolve));
    },
    chat: (text) => command({ t: 'CHAT', text }),
    inviteInfo: () => invite,
    dispose: () => release(),
    start: () => command({ t: 'START' }),
    pause: () => send({ t: 'PAUSE' }),
    resume: () => send({ t: 'RESUME' }),
    close: (mode) => send({ t: 'CLOSE', mode }),
    lock: (on) => send({ t: 'LOCK', on }),
    kick: (seat) => send({ t: 'KICK', seat }),
    setBlinds: (sb, bb) => send({ t: 'SET_BLINDS', sb, bb }),
    setOption: (opt) => send({ t: 'SET_OPTION', ...opt }),
    addBot: (seat, spec: BotSpec) => command({ t: 'ADD_BOT', seat, bot: { ...spec } }),
    updateBot: (seat, spec: BotSpec) => command({ t: 'UPDATE_BOT', seat, bot: { ...spec } }),
    removeBot: (seat) => command({ t: 'REMOVE_BOT', seat }),
    invite: () => invite,
  };
  const tap = createDevTap(client, deps.config);

  // ---- start -------------------------------------------------------------------------------------------------------
  const testSeed = deps.config.getE2EHooks()?.testSeed;
  post({
    t: 'W.INIT',
    config,
    host: { rpk, nick: profile.nickname, avatarSeed: profile.avatarSeed, lang: profile.lang },
    ...(testSeed === undefined ? {} : { testSeed }),
  });
  const tr = transport ?? net.createTransport({ iceServers: await net.getIceServers(), relays: deps.config.getE2EHooks()?.relays ?? RELAYS });
  if (!ended) {
    const c = tr.join(roomIdOf(code));
    conn = c;
    c.onMessage(onFrame);
    c.onPeerLeave((peerId) => gone(peerId));
    c.onJoinError(() => log('E-NET-ICE-FAILED')); // never on the host's screen (join_error_rule ③)
    recomputeOnline();
  }

  return client;
}
