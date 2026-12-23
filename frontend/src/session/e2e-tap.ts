// The E2E full-capture tap (api.config.v1 e2e_tap, 1.0.4-p1 Q2-002, lead R0-L7; story 5-1 AC-8): every frame a client
// was handed, for W6's SC2 check "a guest receives nothing it may not see". Read by the E2E runner as
// window.__CHECKY_E2E_TAP__ (a getter, no setter), which returns a fresh deep copy every time:
//   {clients: [{id: 'c1' | 'c2' | …, role: 'host' | 'guest' | 'practice' | 'arena', frames: TapFrame[], dropped}]}
// ids count the tapped clients of this page in creation order — never a room code, peer id or rpk.
//
// On only in a VITE_E2E build whose __CHECKY_E2E__.tap is an object ({} or {max}); config/e2e.ts has already dropped a
// malformed tap. `tap: true` is the dev ring (dev-tap.ts), not this. Release builds: the env read is a constant, the
// function below folds to `return null`, and the minifier drops the global's name with it (5-3 scan-dist asserts
// '__CHECKY_E2E_TAP__' >= 1 in an E2E build and 0 in a release build).
//
// What a row holds:
//   guest            one row per frame net handed over while the client is open (none once it has left or been
//                    disposed), in arrival order, dropped ones included: byteLength and the
//                    first byte of the frame as received; decoded = the envelope the normal receive path decoded and
//                    validated (the tap never decodes — D29: no extra decodeEnvelope call), null when the frame was
//                    dropped before that — JSON the envelope check refuses (an unknown `t`, a bad body) included, as
//                    an unchecked value has no envelope type to read; dropCode = the E-PROTO-* / E-JOIN-* reason it
//                    was dropped, null when it was taken.
//                    A frame decoded and then dropped by ordering (duplicate s, a stray H.PROOF) has no error code of
//                    its own: decoded set, dropCode null (W6 reads `s` to see the order).
//   host · practice · arena
//                    one row per W.OUT local envelope only (this device's own view); byteLength and firstByte null.
//                    Guest-bound W.OUT bytes are never seen here (host-relay.ts, D29 structure test).
// Each client keeps its newest `max` rows (default 10,000); older ones are dropped and counted in `dropped`, so a
// full-capture check asserts dropped = 0 as well.
import type { Envelope, ErrorCode } from '@checky/engine/protocol';
import type { AppConfig } from './types';

export interface TapFrame {
  atMs: number;
  byteLength: number | null;
  firstByte: number | null;
  decoded: unknown;
  dropCode: ErrorCode | null;
}

export type TapRole = 'host' | 'guest' | 'practice' | 'arena';

/** The row a guest fills in while one frame goes through its receive path. */
export interface TapRow {
  decoded: unknown;
  dropCode: ErrorCode | null;
}

export interface E2ETap {
  /** Guest: a frame net handed over. The returned row is filled in by the receive path as it decides. */
  frame(frame: Uint8Array): TapRow;
  /** Host / practice / arena: one W.OUT local envelope (null decoded + dropCode when it failed validation). */
  local(env: Envelope | null, dropCode?: ErrorCode | null): void;
}

interface Client {
  id: string;
  role: TapRole;
  max: number;
  frames: TapFrame[];
  dropped: number;
}

const DEFAULT_MAX = 10_000;
const clients: Client[] = [];
let exposed = false;

/** A tap for one new client, or null when the full-capture mode is off (always null in release builds). */
export function createE2ETap(role: TapRole, config: AppConfig): E2ETap | null {
  if (import.meta.env.VITE_E2E !== 'true') return null;
  const hook = config.getE2EHooks()?.tap;
  if (typeof hook !== 'object') return null; // absent, false, or true (the dev ring)
  const c: Client = { id: `c${clients.length + 1}`, role, max: hook.max ?? DEFAULT_MAX, frames: [], dropped: 0 };
  clients.push(c);
  expose();
  const push = (f: TapFrame): void => {
    c.frames.push(f);
    // Trimmed in batches (amortized O(1) per frame instead of a shift per frame once the ring is full).
    if (c.frames.length >= 2 * c.max) {
      const extra = c.frames.length - c.max;
      c.frames.splice(0, extra);
      c.dropped += extra;
    }
  };
  return {
    frame(frame) {
      const row: TapFrame = { atMs: Date.now(), byteLength: frame.byteLength, firstByte: frame.byteLength > 0 ? frame[0]! : null, decoded: null, dropCode: null };
      push(row);
      return row;
    },
    local(env, dropCode = null) {
      push({ atMs: Date.now(), byteLength: null, firstByte: null, decoded: env, dropCode });
    },
  };
}

/** Defines window.__CHECKY_E2E_TAP__ once per page (getter only: an assignment is ignored, strict mode throws). */
function expose(): void {
  if (exposed || typeof window === 'undefined') return;
  exposed = true;
  Object.defineProperty(window, '__CHECKY_E2E_TAP__', {
    configurable: true, // a test that loads this module afresh points the getter at its own clients
    enumerable: false,
    get: () => ({
      clients: clients.map((c) => {
        const extra = Math.max(0, c.frames.length - c.max);
        // structuredClone: decoded envelopes are plain JSON values; the copy shares nothing with the live rows.
        return { id: c.id, role: c.role, frames: structuredClone(c.frames.slice(extra)), dropped: c.dropped + extra };
      }),
    }),
  });
}
