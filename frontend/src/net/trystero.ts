// TrysteroMultiTransport (ADR-0005, api.net.v1): Nostr + MQTT relays at once through Trystero 0.26.0, merged by
// createMultiTransport. Only the runtime graph imports this file (Trystero declares no sideEffects, so a static
// import would pull it into practice and the landing page — module_shape, RL-07).
//
// Wire: one action 'cp' carries Envelope bytes (protocol.p2p.v1 transport_channel). Trystero sends an ArrayBuffer /
// ArrayBufferView as its binary format and hands the receiver a Uint8Array (installed 0.26.0 source; its README
// says "raw ArrayBuffers"), so both are accepted; a string or object frame (formats 0 and 1) is never ours and is
// dropped before anything decodes it (E-PROTO-MALFORMED). maxReceiveBytes 65,536 is Trystero's own guard; the
// byteLength check before decoding stays in session (guest_decode, host_inbound).
import { getRelaySockets as mqttSockets, joinRoom as joinMqtt } from '@trystero-p2p/mqtt';
import { getRelaySockets as nostrSockets, joinRoom as joinNostr, selfId, type DataPayload, type JoinRoom } from '@trystero-p2p/nostr';
import { MAX_ENVELOPE_BYTES } from '@checky/engine/protocol';
import { debugLog } from '@/config';
import type { JoinErrorCode } from './errors';
import { createMultiTransport } from './multi-transport';
import type { RelayConfig, RoomConnection, SignalingTransport } from './transport';

/** Trystero appId (protocol ids, routes.v1): rooms are 'cp1-<CODE>' inside it. */
export const APP_ID = 'checky-poker-v1';

type Log = (code: 'E-PROTO-MALFORMED' | 'E-NET-ICE-FAILED') => void;

/** The two members of a Trystero room that leaving uses. */
export interface LeavableRoom {
  leave(): Promise<void>;
  getPeers(): Record<string, { close(): void }>;
}

/**
 * Leaves the room AND closes its peer connections (R2 kickoff L1 (a)). Trystero 0.26.0 keeps a left room's
 * RTCPeerConnections open for reuse by another room of the same app (shared peer pool, idle timeout 123,333 ms —
 * @trystero-p2p/core strategy.mjs `sharedPeerIdleMsDefault`): a closed table stayed `connected` for ~2 minutes in the
 * field (94 s+ observed), holding a TURN allocation when relayed. This app has one room per tab, so nothing reuses
 * them. The peers are read before leave() (it forgets them), and closed after it resolved — leave() first sends
 * Trystero's own leave notice over those channels (99 ms). A failure of either step never throws (room end path).
 * ponytail: getPeers() lists only peers past Trystero's handshake; a peer still mid-handshake at leave keeps its
 * connection until the 123 s idle timer. Pass Trystero's `_test_only_sharedPeerIdleMs: 0` (or a public option if a
 * release adds one) if field checks still see a connected RTCPeerConnection after a room ends.
 */
export async function leaveAndClose(room: LeavableRoom): Promise<void> {
  let peers: { close(): void }[] = [];
  try {
    peers = Object.values(room.getPeers());
  } catch {
    // nothing to close
  }
  try {
    await room.leave();
  } catch {
    // the leave notice is best effort; the connections still go below
  }
  for (const pc of peers) {
    try {
      pc.close(); // ends ICE (and a TURN allocation) and every DataChannel on it
    } catch {
      // already closed
    }
  }
}
type Sockets = () => Record<string, { readyState: number }>;

/**
 * A received frame as bytes, or null when it is not binary. A view keeps its window (no copy, no `.buffer` read).
 * Examples: ArrayBuffer(3) -> Uint8Array(3); a Uint8Array view of bytes 2..5 of a larger buffer -> those 3 bytes;
 * 'text' or {a: 1} -> null.
 */
export function toBytes(frame: unknown): Uint8Array | null {
  if (frame instanceof Uint8Array) return frame;
  if (frame instanceof ArrayBuffer) return new Uint8Array(frame);
  if (ArrayBuffer.isView(frame)) return new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength);
  return null;
}

function strategy(join: JoinRoom, sockets: Sockets, urls: readonly string[], iceServers: RTCIceServer[], log: Log): SignalingTransport {
  return {
    join(roomId) {
      const joinErrors: ((code: JoinErrorCode, peerId: string) => void)[] = [];
      const room = join(
        { appId: APP_ID, relayConfig: { urls: [...urls] }, rtcConfig: { iceServers }, maxReceiveBytes: MAX_ENVELOPE_BYTES },
        roomId,
        { onJoinError: ({ peerId }) => joinErrors.forEach((cb) => cb('E-NET-ICE-FAILED', peerId)) },
      );
      const action = room.makeAction<DataPayload>('cp');
      const messages: ((peerId: string, bytes: Uint8Array) => void)[] = [];
      action.onMessage = (data, { peerId }) => {
        const bytes = toBytes(data);
        if (bytes === null) {
          log('E-PROTO-MALFORMED');
          return;
        }
        for (const cb of [...messages]) cb(peerId, bytes);
      };
      const joins: ((peerId: string) => void)[] = [];
      const leaves: ((peerId: string) => void)[] = [];
      room.onPeerJoin = (peerId) => joins.forEach((cb) => cb(peerId));
      room.onPeerLeave = (peerId) => leaves.forEach((cb) => cb(peerId));
      const conn: RoomConnection = {
        selfId,
        onPeerJoin: (cb) => void joins.push(cb),
        onPeerLeave: (cb) => void leaves.push(cb),
        onMessage: (cb) => void messages.push(cb),
        onJoinError: (cb) => void joinErrors.push(cb),
        send(bytes, to) {
          // The rejection is about the peer link, never the payload: log the code only (D29 — no bytes in errors).
          action.send(bytes, { target: to }).catch(() => log('E-NET-ICE-FAILED'));
        },
        relayStatus: () => ({ open: Object.values(sockets()).filter((s) => s.readyState === 1).length, total: urls.length }),
        leave: () => void leaveAndClose(room),
      };
      return conn;
    },
  };
}

/** Nostr + MQTT, deduplicated by peer id. selfId is the shared Trystero core constant (one per page, W2-R1). */
export function createTrysteroTransport(opts: { iceServers: RTCIceServer[]; relays: RelayConfig; log?: Log }): SignalingTransport {
  const log = opts.log ?? debugLog;
  // getRelaySockets is typed `any` in 0.26.0: narrow it to the one field read here.
  const multi = createMultiTransport([
    strategy(joinNostr, nostrSockets as Sockets, opts.relays.nostr, opts.iceServers, log),
    strategy(joinMqtt, mqttSockets as Sockets, opts.relays.mqtt, opts.iceServers, log),
  ]);
  return multi;
}
