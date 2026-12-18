// R2 kickoff L1 / O-R1-12: "host gone -> R-06" must show within DV8 (5,000 ms). The guest has two signals
// (protocol.p2p.v1 heartbeat): the host's peer-leave event (a clean tab close: Trystero's leave notice) -> host_lost at
// once, and silence — 3,500 ms (DV8.hostSilenceMs) after the last host frame that passed the order check
// (host_alive_rule) -> host_lost. The host sends a frame at least every 1,000 ms (H.HB), so the silence path is
// measured from the LAST HOST FRAME: the worst case is a host that dies right after a frame reached the guest.
// Fake clock + Loopback (K8): the watch period and the reference time are proven here, the R-06 render is the app's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults } from '@/config';
import { createInProcessHostPort } from '@/host/testing';
import type { SignalingTransport } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const STEP = 5; // fake-time resolution of the measurement (ms)

/** Records when the guest page received each frame from the host (`frames`), at the transport, before decoding. */
function watched(inner: SignalingTransport, frames: number[]): SignalingTransport {
  return {
    join(roomId) {
      const conn = inner.join(roomId);
      return {
        ...conn,
        selfId: conn.selfId,
        onMessage(cb) {
          conn.onMessage((peer, bytes) => {
            if (peer === 'host') frames.push(Date.now());
            cb(peer, bytes);
          });
        },
      };
    },
  };
}

async function seated(startHand: boolean) {
  const net = createLoopbackNetwork();
  const frames: number[] = [];
  const rig = friendRig(
    () => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }),
    (id) => (id === 'g1' ? watched(net.transport(id), frames) : net.transport(id)),
  );
  const { client: host } = await rig.host();
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const guest = rig.guest(host.invite().code, { selfId: 'g1' }).client;
  await until(() => guest.getSnapshot().conn.stage === 'ready');
  if (startHand) await expect(host.start()).resolves.toEqual({ ok: true });
  await settle(2000); // steady heartbeat
  return { net, host, guest, frames };
}

describe('O-R1-12 host loss -> host_lost timing (DV8)', () => {
  it('worst case: the host dies right after a frame reached the guest -> host_lost 3,500 ms after that frame (<= DV8 5,000)', async () => {
    const { net, guest, frames } = await seated(false);
    const before = frames.length;
    await until(() => frames.length > before, 2000, 1); // a heartbeat just arrived
    const lastFrame = frames.at(-1)!;
    net.cut('host'); // the host is gone: nothing more from it, and no leave event (a killed tab)
    await until(() => guest.getSnapshot().conn.stage === 'host_lost', 6000, STEP);
    const detected = Date.now();
    console.log(`[O-R1-12] worst case: host_lost ${detected - lastFrame} ms after the last host frame (DV8.hostSilenceMs ${defaults.DV8.hostSilenceMs}, DV8 ${defaults.DV8.showWithinMs})`);
    expect(frames.at(-1)).toBe(lastFrame);
    expect(detected - lastFrame).toBeGreaterThanOrEqual(defaults.DV8.hostSilenceMs);
    expect(detected - lastFrame).toBeLessThanOrEqual(defaults.DV8.hostSilenceMs + STEP);
    expect(detected - lastFrame).toBeLessThanOrEqual(defaults.DV8.showWithinMs);
  }, 60_000);

  it('12 cut moments across the heartbeat period, in a hand: host_lost always 3,500 ms after the last frame and <= 3,500 ms after the cut', async () => {
    const fromFrame: number[] = [];
    const fromCut: number[] = [];
    for (let k = 0; k < 12; k += 1) {
      const { net, host, guest, frames } = await seated(true);
      await settle(1 + k * 83); // a different phase of the 1,000 ms H.HB cycle each time
      const cutAt = Date.now();
      net.cut('host');
      await until(() => guest.getSnapshot().conn.stage === 'host_lost', 6000, STEP);
      fromFrame.push(Date.now() - frames.at(-1)!);
      fromCut.push(Date.now() - cutAt);
      host.dispose();
      guest.dispose();
    }
    console.log(`[O-R1-12] after the last host frame: ${Math.min(...fromFrame)}..${Math.max(...fromFrame)} ms; after the cut: ${Math.min(...fromCut)}..${Math.max(...fromCut)} ms (n=12)`);
    for (const ms of fromFrame) expect(ms).toBeGreaterThanOrEqual(defaults.DV8.hostSilenceMs);
    expect(Math.max(...fromFrame)).toBeLessThanOrEqual(defaults.DV8.hostSilenceMs + STEP);
    expect(Math.max(...fromCut)).toBeLessThanOrEqual(defaults.DV8.hostSilenceMs + STEP);
  }, 240_000);

  it('a clean host leave (peer-leave event) shows host_lost at once', async () => {
    const { net, guest } = await seated(true);
    const at = Date.now();
    net.disconnect('host');
    await until(() => guest.getSnapshot().conn.stage === 'host_lost', 1000, 1);
    expect(Date.now() - at).toBeLessThanOrEqual(STEP);
  }, 60_000);
});
