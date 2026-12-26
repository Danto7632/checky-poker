// The transport port (api.net.v1 SignalingTransport / RoomConnection). Session talks to rooms only through this
// shape, so the same session code runs over Trystero (TrysteroMultiTransport), the in-memory Loopback (tests) and,
// in Phase 2, a server WebSocket. Bytes are opaque here: a RoomConnection never decodes or logs a payload (D29).
import type { JoinErrorCode } from './errors';

/** Relay URLs per strategy (api.net.v1 RelayConfig). The release list is RELAYS; E2E builds may swap it. */
export interface RelayConfig {
  nostr: readonly string[];
  mqtt: readonly string[];
}

export interface RoomConnection {
  /** This page's peer id (Trystero selfId — the same for every strategy, W2-R1). */
  readonly selfId: string;
  onPeerJoin(cb: (peerId: string) => void): void;
  onPeerLeave(cb: (peerId: string) => void): void;
  /** Binary frames only, normalised to Uint8Array (possibly a view of a larger buffer — never read `.buffer`). */
  onMessage(cb: (peerId: string, bytes: Uint8Array) => void): void;
  /** Per peer: a direct connection that failed after the SDP exchange (join_error_rule decides what it means). */
  onJoinError(cb: (code: JoinErrorCode, peerId: string) => void): void;
  /** Sends the bytes as they are. Never throws; a failed send is logged by code only. */
  send(bytes: ArrayBuffer | Uint8Array, to: string | string[]): void;
  /** Relay sockets: `open` = readyState OPEN now, `total` = configured. */
  relayStatus(): { open: number; total: number };
  /** Resolves (when it returns a promise) once the room is left and its links are closed: only then join it again. */
  leave(): void | Promise<void>;
}

export interface SignalingTransport {
  join(roomId: string): RoomConnection;
}
