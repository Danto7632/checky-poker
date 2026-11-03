// Story 2-1 AC-19 ② (D29 host_main_relay.w_out_dispatch): the host client's Worker message handler sends
// W.OUT{to:'local'} to the snapshot (validated, applied) and hands W.OUT{to:[conn], bytes} straight to relayOut with
// the same message object and connection — nothing decodes guest-bound bytes on the way.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEnvelope, type Envelope } from '@checky/engine/protocol';
import { createLoopbackNetwork } from '@/net/loopback';
import type { HostLease } from './shared-host';
import { createHostClientWith } from './host';
import { FRIEND_SETTINGS, profileOf, settle, testDeps, until } from './testing';

const relay = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('./host-relay', () => ({ relayOut: (...a: unknown[]) => void relay.calls.push(a) }));
const dec = vi.hoisted(() => ({ n: 0 }));
vi.mock('@checky/engine/protocol', async (importOriginal) => {
  const real = await importOriginal<typeof import('@checky/engine/protocol')>();
  return { ...real, decodeEnvelope: (...a: Parameters<typeof real.decodeEnvelope>) => ((dec.n += 1), real.decodeEnvelope(...a)) };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  relay.calls = [];
  dec.n = 0;
});
afterEach(() => vi.useRealTimers());

describe('AC-19 ② host Worker-message dispatch', () => {
  it("local -> applied to the snapshot; [conn] bytes -> relayOut(same msg, the room's conn), 0 decodes", async () => {
    let deliver: (m: unknown) => void = () => undefined;
    const lease: HostLease = {
      post: () => undefined,
      onMessage: (fn) => ((deliver = fn), () => undefined),
      onCrash: () => () => undefined,
      release: () => undefined,
    };
    const net = createLoopbackNetwork();
    let client: Awaited<ReturnType<typeof createHostClientWith>> | null = null;
    void createHostClientWith({ settings: FRIEND_SETTINGS, profile: profileOf('Hana'), deps: testDeps('h') }, () => lease, net.transport('host')).then((c) => (client = c));
    await until(() => client !== null);
    deliver({ t: 'W.OUT', to: 'local', env: { v: 1, t: 'H.NOTICE', s: 1, b: { code: 'N-PAUSED', p: {} } } });
    await settle(10);
    expect(client!.getSnapshot().notices.map((n) => n.code)).toEqual(['N-PAUSED']);
    const bytes = encodeEnvelope({ v: 1, t: 'H.HB', s: 1, b: { vs: 0 } } as Envelope).buffer;
    const msg = { t: 'W.OUT', to: ['peer-1'], bytes };
    const before = dec.n;
    deliver(msg);
    await settle(10);
    expect(relay.calls).toHaveLength(1);
    expect(relay.calls[0]![0]).toBe(msg);
    expect((relay.calls[0]![1] as { selfId: string }).selfId).toBe('host');
    expect(dec.n).toBe(before);
    expect(client!.getSnapshot().notices).toHaveLength(1);
    client!.dispose();
  });
});
