// Story 2-1 AC-14 (A-NET-DIAG; ADR-0006 rev. U-R1-7): getIceServers is STUN only in this build (vite dev / test:
// no Pages Functions, so no /api/turn request — net/ice.test.ts covers the TURN path); diagnose() reads the NAT from
// the public ports one local socket got from the two STUN servers, with a fake RTCPeerConnection (4 cases), reports
// numbers and enums only — never an address — and passes turnState() through as `turn`.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnose, trackConnection } from './diagnostics';
import { getIceServers, turnState } from './ice';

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

afterEach(() => {
  vi.unstubAllGlobals();
});

const host = 'candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host';
const srflx = (port: number, rport = 50000) => `candidate:2 1 udp 1686052607 203.0.113.7 ${port} typ srflx raddr 192.168.1.20 rport ${rport}`;

describe('AC-14 ICE and diagnose', () => {
  it('getIceServers in a dev / test build: the two STUN servers, no turn:', async () => {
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
    expect(d).toEqual({ relaysOpen: 3, relaysTotal: 8, natHint: hint, online: navigator.onLine, turn: 'off' });
    expect(JSON.stringify(d)).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    trackConnection(null);
  });

  it('without a room: relays 0/0', async () => {
    expect(await diagnose({ rtc: fakeRtc([host]), timeoutMs: 10 })).toMatchObject({ relaysOpen: 0, relaysTotal: 0 });
  });

  it('turn = turnState() of the last getIceServers() call: on after TURN entries, off after STUN only', async () => {
    const issued = { iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] };
    const fetch = vi.fn(() => Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(issued) } as unknown as Response));
    // getIceServers probes the TURN list with the browser's RTCPeerConnection (happy-dom has none).
    vi.stubGlobal('RTCPeerConnection', fakeRtc([]));
    await getIceServers({ fetch: fetch as unknown as typeof globalThis.fetch, enabled: true });
    expect(turnState()).toBe('on');
    expect((await diagnose({ rtc: fakeRtc([host]), timeoutMs: 10 })).turn).toBe('on');
    await getIceServers({ enabled: false });
    expect((await diagnose({ rtc: fakeRtc([host]), timeoutMs: 10 })).turn).toBe('off');
  });
});
