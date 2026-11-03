// D29 host main-thread relay (protocol.worker.v1 host_main_relay, T-001): guest-bound bytes made by the Worker
// (W.OUT{to: [conn], bytes}) go to the transport exactly as they are — the host's main thread never reads, logs,
// keeps or copies another player's projection. The lint override for this file allows only imports and this one
// function; the unit test checks one send with the same reference and no decoder, parser or console call.
import type { RoomConnection } from '@/net';

export function relayOut(msg: { to: string[]; bytes: ArrayBuffer }, conn: Pick<RoomConnection, 'send'>): void {
  conn.send(msg.bytes, msg.to);
}
