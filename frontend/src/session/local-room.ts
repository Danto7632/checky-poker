// A room with no transport, run by the tab's dealer Worker for this device only: practice (A-SES-PRACTICE) and arena
// (A-SES-ARENA). No relay, no WebRTC, no fetch — and no net module in the static import graph (SS4-AC2, SS30-AC2).
//
//   session --W.INIT, W.CMD{cmd, c}, W.VISIBILITY--> Worker      Worker --W.OUT local {env}--> applyEnvelope -> snapshot
//   Worker --W.BOT_REQ / W.BOT_CANCEL--> the room's LLM bot bridge (bot-bridge-main.ts) --W.BOT_RESULT--> Worker
// Promise<Ack> commands carry a local correlation number `c`; the Worker answers H.ACK{c} / H.NACK{c, code}
// (S11-F02, D-P2). Every local env still goes through validateEnvelope('to_guest'), which is also the only way a
// received H.VIEW becomes a branded PlayerView here (D-P1) — the same path as a guest's bytes.
//
// The dealer Worker is the tab's shared one (shared-host.ts, R0-L12): the room leases it and gives it back when it
// ends — H.CLOSED (leave), dispose(), or a newer room taking it — with W.DISPOSE, never terminate(). A crash (error /
// messageerror / W.FATAL, or no W.DISPOSED within 2000 ms once the Worker runs — R0-L31, R0-L34) is the only path that
// kills it. Whichever way the room ends, its bot bridge aborts the decide() calls still running.
import {
  ERROR_CODES,
  WORKER_OUTBOUND_TYPES,
  validateEnvelope,
  type ErrorCode,
  type HostCommand,
  type HostIdentity,
  type RecordMode,
  type TableConfig,
  type WorkerInbound,
} from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import { createBotBridge } from './bot-bridge-main';
import { createClientStore, initialSnapshot, type ClientStore } from './client-store';
import { createE2ETap } from './e2e-tap';
import { createRecordSink } from './record-sink';
import type { HostLease, SharedHost } from './shared-host';
import type { Ack, SessionDeps } from './types';

export interface LocalRoomOptions {
  config: TableConfig;
  host: HostIdentity | null;
  mode: RecordMode;
  deps: SessionDeps;
  acquire: SharedHost['acquire'];
}

export interface LocalRoom {
  readonly store: ClientStore;
  /** A command answered with H.ACK / H.NACK. Settles {ok:false, code:'E-ACT-STALE'} once the room has ended. */
  command(cmd: HostCommand): Promise<Ack>;
  /** Fire and forget (no c); dropped once the room has ended. */
  send(msg: Exclude<WorkerInbound, { t: 'W.DISPOSE' | 'W.INIT' }>): void;
  /** CLOSE now; resolves on H.CLOSED (at once when the room is already over). */
  leave(): Promise<void>;
  /** The room is over now: the Worker goes back to the tab (W.DISPOSE). Idempotent. */
  release(): void;
  /** Runs once when the room ends, whichever way. */
  onEnd(fn: () => void): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isErrorCode = (v: unknown): v is ErrorCode => typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);

/** Acquires the Worker and sends W.INIT; the caller has already validated everything it can (validate_first). */
export function openLocalRoom(o: LocalRoomOptions): LocalRoom {
  const { deps } = o;
  const store = createClientStore(initialSnapshot('ready'), () => Date.now());
  const sink = createRecordSink({ mode: o.mode, hands: deps.hands, config: deps.config });
  const pending = new Map<number, (ack: Ack) => void>();
  const closeWaiters: (() => void)[] = [];
  const endHooks: (() => void)[] = [];
  let nextC = 0;
  // No more port traffic for this room: every later command settles at once. The lease delivers nothing after
  // release or a crash, so the listeners below need no unsubscribe.
  let ended = false;

  const end = (ack: Ack): void => {
    ended = true;
    for (const resolve of pending.values()) resolve(ack);
    pending.clear();
    for (const r of closeWaiters.splice(0)) r();
    bridge.dispose();
    for (const fn of endHooks.splice(0)) fn();
  };
  /** The room is over (H.CLOSED, dispose, or revoked by a newer room): give the Worker back for the next room. */
  const release = (): void => {
    if (ended) return;
    end({ ok: false, code: 'E-ACT-STALE' });
    port.release();
  };
  /** Crash or W.FATAL: the shared host has already terminated and discarded the Worker. */
  const fail = (code: ErrorCode): void => {
    if (ended) return;
    store.patch((s) => ({ ...s, conn: { ...s.conn, stage: 'failed', error: code } }));
    end({ ok: false, code });
  };

  const e2e = createE2ETap(o.mode === 'arena' ? 'arena' : 'practice', deps.config); // null outside an E2E full-capture build
  const port: HostLease = o.acquire(release);
  const bridge = createBotBridge({ lease: port, decider: deps.botDecider, onNotice: (code, p) => store.localNotice(code, p), log: deps.config.debugLog });
  port.onMessage((raw) => {
    if (!isObj(raw) || typeof raw.t !== 'string' || !(WORKER_OUTBOUND_TYPES as readonly string[]).includes(raw.t)) {
      deps.config.debugLog('E-PROTO-MALFORMED');
      return;
    }
    switch (raw.t) {
      case 'W.OUT': {
        if (raw.to !== 'local') {
          // Guest-bound bytes cannot exist without a transport; never read them (D29).
          deps.config.debugLog('E-ROOM-BAD-TRANSITION');
          return;
        }
        let env;
        try {
          env = validateEnvelope(raw.env, 'to_guest');
        } catch (e) {
          const code = e instanceof CheckyError ? e.code : 'E-PROTO-MALFORMED';
          deps.config.debugLog(code);
          e2e?.local(null, code);
          return;
        }
        e2e?.local(env);
        if (env.t === 'H.ACK' || env.t === 'H.NACK') {
          const resolve = pending.get(env.b.c);
          pending.delete(env.b.c);
          resolve?.(env.t === 'H.ACK' ? { ok: true } : { ok: false, code: env.b.code });
          return;
        }
        store.applyEnvelope(env);
        if (env.t === 'H.VIEW') sink.onView(env.b.view);
        else if (env.t === 'H.CHAT') sink.onChat(env.b.line); // the builder keeps bot lines only (N14)
        else if (env.t === 'H.CLOSED') release(); // the room's last message: leave() resolves, the Worker is free
        return;
      }
      case 'W.ERROR':
        if (!isErrorCode(raw.code)) return;
        deps.config.debugLog(raw.code);
        if (raw.code === 'E-ENG-INVARIANT') {
          const code = raw.code;
          store.patch((s) => ({ ...s, alert: { code, atMs: Date.now() } }));
        }
        return;
      case 'W.FATAL':
        fail(isErrorCode(raw.code) ? raw.code : 'E-WORKER-CRASH');
        return;
      default:
        // W.BOT_REQ / W.BOT_CANCEL belong to the bot bridge (its own listener); W.DISPOSED never gets here (the
        // shared host consumes it).
        return;
    }
  });
  port.onCrash(() => fail('E-WORKER-CRASH'));

  const testSeed = deps.config.getE2EHooks()?.testSeed;
  port.post({ t: 'W.INIT', config: o.config, host: o.host, ...(testSeed === undefined ? {} : { testSeed }) });

  return {
    store,
    command(cmd) {
      if (ended) return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      nextC += 1;
      const c = nextC;
      return new Promise<Ack>((resolve) => {
        pending.set(c, resolve);
        port.post({ t: 'W.CMD', cmd, c });
      });
    },
    send(msg) {
      if (!ended) port.post(msg);
    },
    leave() {
      if (ended || store.getSnapshot().closed !== null) return Promise.resolve();
      const done = new Promise<void>((resolve) => closeWaiters.push(resolve));
      port.post({ t: 'W.CMD', cmd: { t: 'CLOSE', mode: 'now' } });
      return done;
    },
    release,
    onEnd(fn) {
      if (ended) fn();
      else endHooks.push(fn);
    },
  };
}
