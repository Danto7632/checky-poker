// A-NET-DIAG: what the "copy diagnostics" button reports about the network (exceptions section 4, ADR-0006).
// Numbers and enums only — never an IP address, a candidate string or a room code.
//
// natHint (the "test_network" method): gather server-reflexive candidates from the two STUN servers on one
// RTCPeerConnection and compare the public ports each local socket got. One socket mapped to two different public
// ports = the NAT picks a port per destination (symmetric), which STUN-only WebRTC cannot traverse:
//   one port per socket -> 'stun_ok' · two ports for one socket -> 'symmetric_suspected'
//   no srflx at all     -> 'no_srflx' (UDP blocked)  · anything throws -> 'unknown'
// Grouping by the local port (rport) keeps a machine with two interfaces from looking symmetric.
//
// turn (U-R1-7): whether this tab's last attempt had TURN entries in its ICE servers (A-NET-ICE turnState()). It
// does not say whether a relay pair was actually chosen.
import { STUN_SERVERS, turnState } from './ice';
import type { RoomConnection } from './transport';

export type NatHint = 'stun_ok' | 'symmetric_suspected' | 'no_srflx' | 'unknown';

export interface Diagnosis {
  relaysOpen: number;
  relaysTotal: number;
  natHint: NatHint;
  online: boolean;
  turn: 'on' | 'off';
}

// The room connection the page is using now (one room per tab), set by createTransport's join.
let current: Pick<RoomConnection, 'relayStatus'> | null = null;
export function trackConnection(conn: Pick<RoomConnection, 'relayStatus'> | null): void {
  current = conn;
}

const GATHER_TIMEOUT_MS = 3000;

async function natHint(Rtc: typeof RTCPeerConnection, timeoutMs: number): Promise<NatHint> {
  let pc: RTCPeerConnection | null = null;
  try {
    pc = new Rtc({ iceServers: STUN_SERVERS.map((s) => ({ ...s })) });
    const mapped = new Map<string, Set<string>>(); // local port -> public ports
    const gathered = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      pc!.onicecandidate = (e) => {
        if (e.candidate === null) {
          clearTimeout(timer);
          resolve();
          return;
        }
        // "candidate:<foundation> <component> <proto> <priority> <ip> <port> typ <type> [raddr <ip> rport <port>]"
        const f = e.candidate.candidate.split(' ');
        if (f[7] !== 'srflx') return;
        const at = f.indexOf('rport');
        const rport = at < 0 ? '0' : (f[at + 1] ?? '0');
        mapped.set(rport, (mapped.get(rport) ?? new Set()).add(f[5] ?? ''));
      };
    });
    pc.createDataChannel('diag');
    await pc.setLocalDescription(await pc.createOffer());
    await gathered;
    if (mapped.size === 0) return 'no_srflx';
    return [...mapped.values()].some((ports) => ports.size > 1) ? 'symmetric_suspected' : 'stun_ok';
  } catch {
    return 'unknown';
  } finally {
    pc?.close();
  }
}

/** `rtc` and `timeoutMs` are test seams; production uses the page's RTCPeerConnection. */
export async function diagnose(opts: { rtc?: typeof RTCPeerConnection; timeoutMs?: number } = {}): Promise<Diagnosis> {
  const relays = current?.relayStatus() ?? { open: 0, total: 0 };
  const Rtc = opts.rtc ?? (typeof RTCPeerConnection === 'undefined' ? undefined : RTCPeerConnection);
  return {
    relaysOpen: relays.open,
    relaysTotal: relays.total,
    natHint: Rtc === undefined ? 'unknown' : await natHint(Rtc, opts.timeoutMs ?? GATHER_TIMEOUT_MS),
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    turn: turnState(),
  };
}
