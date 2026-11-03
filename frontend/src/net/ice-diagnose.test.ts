// Story 2-1 AC-14 (D26 STUN only, A-NET-DIAG): getIceServers is STUN only; diagnose() reads the NAT from the
// public ports one local socket got from the two STUN servers, with a fake RTCPeerConnection (4 cases), and reports
// numbers and enums only — never an address.
import { describe, expect, it } from 'vitest';
import { diagnose, trackConnection } from './diagnostics';
import { getIceServers } from './ice';

/** A fake RTCPeerConnection that emits the given candidate lines, then end-of-candidates. */
function fakeRtc(lines: string[] | 'throw'): typeof RTCPeerConnection {
  return class {
    onicecandidate: ((e: { candidate: { candidate: string } | null }) => void) | null = null;
    constructor() {
      if (lines === 'throw') throw new Error('no WebRTC');
    }
    createDataChannel(): void {}
    createOffer(): Promise<object> {
      return Promise.resolve({});
    }
    setLocalDescription(): Promise<void> {
      queueMicrotask(() => {
        for (const c of lines as string[]) this.onicecandidate?.({ candidate: { candidate: c } });
        this.onicecandidate?.({ candidate: null });
      });
      return Promise.resolve();
    }
    close(): void {}
  } as unknown as typeof RTCPeerConnection;
}

const host = 'candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host';
const srflx = (port: number, rport = 50000) => `candidate:2 1 udp 1686052607 203.0.113.7 ${port} typ srflx raddr 192.168.1.20 rport ${rport}`;

describe('AC-14 ICE and diagnose', () => {
  it('getIceServers: the two STUN servers, no turn:', async () => {
    const s = await getIceServers();
    expect(s).toEqual([{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }]);
    expect(JSON.stringify(s)).not.toContain('turn:');
  });

  it.each([
    ['same port from both servers', [host, srflx(61000), srflx(61000)], 'stun_ok'],
    ['two ports for one socket', [host, srflx(61000), srflx(61004)], 'symmetric_suspected'],
    ['two interfaces, one port each', [host, srflx(61000, 50000), srflx(62000, 50002)], 'stun_ok'],
    ['no srflx (UDP blocked)', [host], 'no_srflx'],
    ['RTCPeerConnection throws', 'throw', 'unknown'],
  ] as const)('%s -> %s; no IP anywhere in the result', async (_n, lines, hint) => {
    trackConnection({ relayStatus: () => ({ open: 3, total: 8 }) });
    const d = await diagnose({ rtc: fakeRtc(lines === 'throw' ? 'throw' : [...lines]), timeoutMs: 50 });
    expect(d).toEqual({ relaysOpen: 3, relaysTotal: 8, natHint: hint, online: navigator.onLine });
    expect(JSON.stringify(d)).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    trackConnection(null);
  });

  it('without a room: relays 0/0', async () => {
    expect(await diagnose({ rtc: fakeRtc([host]), timeoutMs: 10 })).toMatchObject({ relaysOpen: 0, relaysTotal: 0 });
  });
});
