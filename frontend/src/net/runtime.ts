// The lazily loaded half of the net module (api.net.v1 module_shape): everything that pulls Trystero, mqtt.js or
// WebRTC. Reached only through `loadNetRuntime()` (net index) from the friend-room paths (/host, /join), so the
// practice, arena, replay and landing bundles never contain it (SS4-AC2, SS30-AC2 — story 2-1 AC-6/AC-13).
import { trackConnection } from './diagnostics';
import type { JoinErrorCode } from './errors';
import { createTrysteroTransport } from './trystero';
import type { RelayConfig, SignalingTransport } from './transport';

export { diagnose } from './diagnostics';
export type { Diagnosis, NatHint } from './diagnostics';
export * as heartbeat from './heartbeat'; // contract runtime_lazy name: heartbeat.{startHeartbeat, watchSilence}
export { createHostIdentity, importHostIdentity } from './host-identity';
export type { HostSigningIdentity } from './host-identity';
export { getIceServers } from './ice';
export { createNonce, signHostProof, verifyHostProof } from './proof';
export type { JoinErrorCode };

/** A-NET-JOIN: the release transport (Nostr + MQTT). The room it joins is what diagnose() reports on. */
export function createTransport(opts: { iceServers: RTCIceServer[]; relays: RelayConfig }): SignalingTransport {
  const inner = createTrysteroTransport(opts);
  return {
    join(roomId) {
      const conn = inner.join(roomId);
      trackConnection(conn);
      return conn;
    },
  };
}
