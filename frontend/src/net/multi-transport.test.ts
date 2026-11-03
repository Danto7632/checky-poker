// Story 2-1 AC-16 (ADR-0005, W2-R1): two strategies as one transport — here two Loopback networks standing in for
// Nostr and MQTT (K8: no relay). Plus the receive normalisation of the Trystero adapter (J-R1-12 ③).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLoopbackNetwork } from './loopback';
import { createMultiTransport } from './multi-transport';
import { toBytes } from './trystero';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

function twoPages() {
  const nostr = createLoopbackNetwork();
  const mqtt = createLoopbackNetwork();
  const a = createMultiTransport([nostr.transport('A'), mqtt.transport('A')]).join('room');
  const b = createMultiTransport([nostr.transport('B'), mqtt.transport('B')]).join('room');
  return { nostr, mqtt, a, b };
}

describe('AC-16 multi-strategy dedupe', () => {
  it('the same peer over two strategies: one onPeerJoin, each message delivered once, sent over the first strategy only', async () => {
    const { nostr, mqtt, a, b } = twoPages();
    const joins: string[] = [];
    const got: number[][] = [];
    a.onPeerJoin((p) => joins.push(p));
    a.onMessage((_p, bytes) => got.push([...bytes]));
    b.onPeerJoin(() => undefined);
    await flush();
    expect(joins).toEqual(['B']);
    b.send(new Uint8Array([1, 2, 3]), 'A');
    await flush();
    expect(got).toEqual([[1, 2, 3]]);
    expect(nostr.sent.filter((f) => f.from === 'B')).toHaveLength(1);
    expect(mqtt.sent.filter((f) => f.from === 'B')).toHaveLength(0);
  });

  it('the carrying strategy loses the peer while the other still has it: no leave, traffic moves over', async () => {
    const { nostr, mqtt, a, b } = twoPages();
    const leaves: string[] = [];
    const got: number[][] = [];
    a.onPeerLeave((p) => leaves.push(p));
    a.onMessage((_p, bytes) => got.push([...bytes]));
    await flush();
    nostr.disconnect('B');
    await flush();
    expect(leaves).toEqual([]);
    b.send(new Uint8Array([9]), 'A');
    await flush();
    expect(got).toEqual([[9]]);
    expect(mqtt.sent.some((f) => f.from === 'B')).toBe(true);
    mqtt.disconnect('B');
    await flush();
    expect(leaves).toEqual(['B']);
  });

  it('a join error on one strategy is ignored while the other carries the peer; relay status adds up', async () => {
    const { nostr, mqtt, a } = twoPages();
    const errors: string[] = [];
    a.onJoinError((code, p) => errors.push(`${code}:${p}`));
    await flush();
    mqtt.joinError('A', 'B');
    await flush();
    expect(errors).toEqual([]);
    nostr.joinError('A', 'C'); // a peer no strategy carries
    await flush();
    expect(errors).toEqual(['E-NET-ICE-FAILED:C']);
    nostr.setRelays('A', 3, 5);
    mqtt.setRelays('A', 1, 3);
    expect(a.relayStatus()).toEqual({ open: 4, total: 8 });
  });
});

describe('AC-16 the two sides see the strategies join in different orders (review R1-2 N1)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('B hears the Nostr join 50 ms late: A sends on Nostr, B on MQTT, and each still gets the other\'s frame once', async () => {
    const nostr = createLoopbackNetwork();
    const mqtt = createLoopbackNetwork();
    nostr.delayJoins('B', 50);
    const a = createMultiTransport([nostr.transport('A'), mqtt.transport('A')]).join('room');
    const b = createMultiTransport([nostr.transport('B'), mqtt.transport('B')]).join('room');
    const joins: string[] = [];
    const atA: number[][] = [];
    const atB: number[][] = [];
    a.onPeerJoin((p) => joins.push(`A:${p}`));
    b.onPeerJoin((p) => joins.push(`B:${p}`));
    a.onMessage((_p, bytes) => atA.push([...bytes]));
    b.onMessage((_p, bytes) => atB.push([...bytes]));
    await vi.advanceTimersByTimeAsync(100);
    expect(joins).toEqual(['A:B', 'B:A']); // one join each, the late Nostr one is a duplicate
    b.send(new Uint8Array([1]), 'A');
    a.send(new Uint8Array([2]), 'B');
    await vi.advanceTimersByTimeAsync(0);
    expect(atA).toEqual([[1]]);
    expect(atB).toEqual([[2]]);
    // Sending stays one strategy per peer, each side its own first one: the case really is asymmetric.
    expect(nostr.sent.map((f) => f.from)).toEqual(['A']);
    expect(mqtt.sent.map((f) => f.from)).toEqual(['B']);
  });

  it('a frame from a peer that no strategy has announced yet is not delivered; after the join it is', async () => {
    const nostr = createLoopbackNetwork();
    const mqtt = createLoopbackNetwork();
    nostr.delayJoins('A', 50);
    mqtt.delayJoins('A', 50);
    const a = createMultiTransport([nostr.transport('A'), mqtt.transport('A')]).join('room');
    const b = createMultiTransport([nostr.transport('B'), mqtt.transport('B')]).join('room');
    const atA: number[][] = [];
    a.onMessage((_p, bytes) => atA.push([...bytes]));
    await vi.advanceTimersByTimeAsync(0); // B has heard A; A has heard nobody yet
    b.send(new Uint8Array([1]), 'A');
    await vi.advanceTimersByTimeAsync(0);
    expect(nostr.sent.map((f) => f.from)).toEqual(['B']); // it was on the wire
    expect(atA).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);
    b.send(new Uint8Array([2]), 'A');
    await vi.advanceTimersByTimeAsync(0);
    expect(atA).toEqual([[2]]);
  });
});

describe('J-R1-12 ③ receive normalisation (Trystero hands ArrayBuffer or Uint8Array; strings/objects are not ours)', () => {
  it('ArrayBuffer, Uint8Array and a view into a larger buffer become the same bytes; string and object -> null', () => {
    const big = new Uint8Array([0, 0, 0x7b, 0x7d, 0x0a, 0, 0]);
    const view = new Uint8Array(big.buffer, 2, 3);
    const want = [0x7b, 0x7d, 0x0a];
    expect([...toBytes(new Uint8Array(want).buffer)!]).toEqual(want);
    expect([...toBytes(new Uint8Array(want))!]).toEqual(want);
    const fromView = toBytes(new DataView(big.buffer, 2, 3))!;
    expect([...fromView]).toEqual(want);
    expect(fromView.byteLength).toBe(3); // the window, never the whole buffer
    expect([...toBytes(view)!]).toEqual(want);
    expect(toBytes('{"v":1}')).toBeNull();
    expect(toBytes({ v: 1 })).toBeNull();
    expect(toBytes(null)).toBeNull();
  });
});
