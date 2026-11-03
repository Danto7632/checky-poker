// A-NET-ICE: the ICE servers every RTCPeerConnection uses (ADR-0006, D26: STUN only, no TURN). This function is the
// one switch point should TURN ever be adopted; FEATURE_TURN stays false and nothing here reads it (no TURN source
// exists — adding one is a contract change, not a flag flip). The same two servers back diagnose()'s NAT check.
export const STUN_SERVERS: readonly RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

export function getIceServers(): Promise<RTCIceServer[]> {
  return Promise.resolve(STUN_SERVERS.map((s) => ({ ...s })));
}
