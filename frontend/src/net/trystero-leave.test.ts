// R2 kickoff L1 (a): leaving a room closes its RTCPeerConnections. Trystero 0.26.0 pools a left room's peers for
// 123,333 ms (they stayed `connected` 94 s+ after Close room in the field); leaveAndClose closes them once Trystero's
// leave notice went out. A fake room stands in for Trystero (no WebRTC in Vitest, no network — K8).
import { describe, expect, it, vi } from 'vitest';
import { leaveAndClose, type LeavableRoom } from './trystero';

function fakeRoom(n: number, opts: { leave?: () => Promise<void>; getPeers?: () => never } = {}) {
  const order: string[] = [];
  const pcs = Array.from({ length: n }, (_, i) => ({ close: vi.fn(() => void order.push(`close:${i}`)) }));
  const room: LeavableRoom = {
    getPeers: opts.getPeers ?? (() => (order.push('getPeers'), Object.fromEntries(pcs.map((pc, i) => [`peer${i}`, pc])))),
    leave: vi.fn(async () => {
      order.push('leave:start');
      await (opts.leave ?? (() => new Promise<void>((r) => setTimeout(r, 99))))();
      order.push('leave:done');
    }),
  };
  return { room, pcs, order };
}

describe('L1 (a) leaveAndClose', () => {
  it('reads the peers first, lets Trystero send its leave notice, then closes every peer connection once (0 left open)', async () => {
    vi.useFakeTimers();
    try {
      const { room, pcs, order } = fakeRoom(3);
      const done = leaveAndClose(room);
      await vi.advanceTimersByTimeAsync(50);
      expect(pcs.every((pc) => pc.close.mock.calls.length === 0)).toBe(true); // the leave notice is still going out
      await vi.advanceTimersByTimeAsync(60);
      await done;
      expect(order).toEqual(['getPeers', 'leave:start', 'leave:done', 'close:0', 'close:1', 'close:2']);
      expect(pcs.map((pc) => pc.close.mock.calls.length)).toEqual([1, 1, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failing leave() still closes the connections; a throwing close() does not stop the others; never rejects', async () => {
    const { room, pcs } = fakeRoom(3, { leave: () => Promise.reject(new Error('relay gone')) });
    pcs[0]!.close.mockImplementation(() => {
      throw new Error('already closed');
    });
    await expect(leaveAndClose(room)).resolves.toBeUndefined();
    expect(pcs.map((pc) => pc.close.mock.calls.length)).toEqual([1, 1, 1]);
  });

  it('a room whose getPeers() throws is still left', async () => {
    const { room } = fakeRoom(0, {
      getPeers: () => {
        throw new Error('no peers');
      },
      leave: () => Promise.resolve(),
    });
    await expect(leaveAndClose(room)).resolves.toBeUndefined();
    expect(room.leave).toHaveBeenCalledTimes(1);
  });
});
