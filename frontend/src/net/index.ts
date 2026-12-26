// net — the transport layer (api.net.v1). Only session imports it (app reads room codes, relay origins and
// diagnose through the session index re-exports).
//
// module_shape (RL-07): this index statically exports the pure modules only — room-code, relays, errors — plus the
// lazy loader. Trystero, mqtt.js, the transports, heartbeat, proof, ICE and diagnostics live in runtime.ts, reached
// only through loadNetRuntime(), because Trystero declares no sideEffects and a static import would put it in the
// practice / arena / landing bundles. Type-only exports are erased at build time and cost nothing.
export { deriveRoomCode, formatRoomCode, parseRoomCode } from './room-code';
export { RELAYS, relayOrigins } from './relays';
export type { RelayList } from './relays';
export type { JoinErrorCode } from './errors';
export type { SilenceWatch } from './heartbeat';
export type { HostSigningIdentity } from './host-identity';
export type { RelayConfig, RoomConnection, SignalingTransport } from './transport';

export type NetRuntime = typeof import('./runtime');

/** The friend-room half of net (A-NET-JOIN/HOSTKEY/PROOF/ICE/DIAG). Cached by the module loader after the first call. */
export function loadNetRuntime(): Promise<NetRuntime> {
  return import('./runtime');
}
