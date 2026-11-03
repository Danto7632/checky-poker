// The development diagnostics tap (exceptions section 4 "dev build panel", Q-004, T2-003, T2-013): the last 20
// envelopes a client received, for 2-3's dev panel. On only on the dev server, or in a VITE_E2E build whose
// __CHECKY_E2E__.tap is exactly `true` (api.config.v1 e2e_hooks — an object `{max?}` is 5-1's full-capture mode,
// not this ring). Release builds: both env reads are constants, every branch below folds to `return null`, and the
// minifier drops DEV_TAP_MARK with it — so the release bundle has no 'checky-dev-tap' (2-3 / 5-3 assert the pair).
//
// What goes in: a guest's decoded H.VIEW / H.NOTICE / H.CHAT envelopes (its own projection only); the host's own
// W.OUT local envs. Never guest-bound bytes — host-relay.ts does not know this module (D29, structure test).
import type { Envelope } from '@checky/engine/protocol';
import type { AppConfig } from './types';

// Module-internal (never exported): a release path that imported it would keep the string in the bundle.
const DEV_TAP_MARK = 'checky-dev-tap';
const RING = 20;

export interface DevTap {
  mark: string;
  envelopes: Envelope[];
  /** s of the last envelope recorded. */
  lastS: number;
  /** Guest: the gap between the last two H.HB arrivals, ms. Host: null. */
  hbLatencyMs: number | null;
}

export interface DevTapRecorder {
  record(env: Envelope): void;
  heartbeat(atMs: number): void;
}

interface State {
  envelopes: Envelope[];
  lastS: number;
  hbLatencyMs: number | null;
  lastHbAt: number | null;
}

const taps = new WeakMap<object, State>();

const built = (): boolean => import.meta.env.DEV || import.meta.env.VITE_E2E === 'true';

/** A recorder for `client`, or null when the tap is off (always null in release builds). */
export function createDevTap(client: object, config: AppConfig): DevTapRecorder | null {
  if (!built()) return null;
  if (!import.meta.env.DEV && config.getE2EHooks()?.tap !== true) return null;
  const st: State = { envelopes: [], lastS: 0, hbLatencyMs: null, lastHbAt: null };
  taps.set(client, st);
  return {
    record(env) {
      st.envelopes = [...st.envelopes, env].slice(-RING); // the 21st drops the oldest
      st.lastS = env.s;
    },
    heartbeat(atMs) {
      if (st.lastHbAt !== null) st.hbLatencyMs = atMs - st.lastHbAt;
      st.lastHbAt = atMs;
    },
  };
}

export function getDevTap(client: object): DevTap | null {
  if (!built()) return null;
  const st = taps.get(client);
  return st === undefined ? null : { mark: DEV_TAP_MARK, envelopes: [...st.envelopes], lastS: st.lastS, hbLatencyMs: st.hbLatencyMs };
}
