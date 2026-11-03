// Story 2-1 AC-6 (SS4-AC2, runtime half): creating and playing a practice table never calls the net lazy loader and
// never evaluates the net runtime module (Trystero, mqtt.js, WebRTC). The static half is exports.test.ts; the
// bundle half is the dist check after 2-3 wires /host and /join. A friend guest in the same file is the positive
// control: the same probes do see the runtime load. (Arena has no client before 3-1; it gets the same check then.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotSpec } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { loadNetRuntime } from '@/net';
import { createLoopbackNetwork } from '@/net/loopback';
import { createGuestClientWith } from './guest';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, playPassively, profileOf, testDeps, until } from './testing';

const probe = vi.hoisted(() => ({ runtimeEvaluated: 0 }));
vi.mock('@/net', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/net')>();
  return { ...real, loadNetRuntime: vi.fn(real.loadNetRuntime) };
});
// Counts evaluations of the runtime module itself, however it is reached (the loader or a stray import()).
vi.mock('@/net/runtime', async (importOriginal) => {
  probe.runtimeEvaluated += 1;
  return importOriginal<typeof import('@/net/runtime')>();
});

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const BOTS: BotSpec[] = [1, 2, 3].map((i) => ({ engine: 'rule', style: 'balanced', provider: null, model: null, label: `Bot${i}` }));

describe('AC-6 no net runtime in practice (runtime probe)', () => {
  it('practice: create, play 3 hands, pause, resume, leave — the loader is called 0 times and the runtime never loads', async () => {
    // A seeded deal: with the crypto rng a deal where I bust in hand 1 pauses the room for a refill (R0-L3) and the
    // test would wait for hands that never come. The refill below covers a bust anyway.
    const shared = createSharedHost(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('no-net-practice') }));
    const p = createPracticeClientWith({ settings: { ...FRIEND_SETTINGS, seatCount: 4, turnSeconds: 60 }, bots: BOTS, profile: profileOf('Pia'), deps: testDeps('p') }, (r) => shared.acquire(r));
    await until(() => p.getSnapshot().view?.hand != null);
    await playPassively([p], () => {
      const v = p.getSnapshot().view;
      if (v?.me.canRefill) p.refill();
      else if (v?.room.phase === 'PAUSED') p.resume();
      return (v?.room.handsPlayed ?? 0) >= 3;
    });
    p.pause();
    await playPassively([p], () => p.getSnapshot().view?.room.phase === 'PAUSED');
    p.resume();
    await until(() => p.getSnapshot().view?.room.phase === 'IN_HAND');
    await p.leave();
    expect(vi.mocked(loadNetRuntime)).not.toHaveBeenCalled();
    expect(probe.runtimeEvaluated).toBe(0);
  }, 60_000);

  it('positive control: a friend guest loads the runtime through the loader (the probes do detect it)', async () => {
    const net = createLoopbackNetwork();
    const g = createGuestClientWith({ code: 'MU9YTB22JY', profile: profileOf('Gil'), deps: testDeps('g') }, net.transport('g'));
    await until(() => g.getSnapshot().conn.stage === 'connecting_host');
    expect(vi.mocked(loadNetRuntime)).toHaveBeenCalled();
    expect(probe.runtimeEvaluated).toBe(1);
    g.dispose();
  });
});
