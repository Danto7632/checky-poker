// Story 2-1 task 6.4 (Q-004, T2-003, T2-013): the dev tap — a ring of 20, the mark, the heartbeat gap; off when the
// build is neither dev nor E2E, and in an E2E build unless __CHECKY_E2E__.tap is exactly true. (The release-bundle
// pair assertion — 'checky-dev-tap' in dev/E2E dist, absent from release dist — is 2-3's / 5-3's scan.)
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Envelope } from '@checky/engine/protocol';
import { defaults } from '@/config';
import { createDevTap, getDevTap } from './dev-tap';
import type { AppConfig } from './types';

const config = (tap?: unknown): AppConfig => ({ defaults, APP_VERSION: 't', debugLog: () => undefined, getE2EHooks: () => (tap === undefined ? null : ({ tap } as never)) });
const env = (s: number): Envelope => ({ v: 1, t: 'H.NOTICE', s, b: { code: 'N-PAUSED', p: {} } });

afterEach(() => vi.unstubAllEnvs());

describe('dev tap', () => {
  it('dev server: 20 envelopes kept, the 21st drops the oldest; mark, lastS, heartbeat gap', () => {
    const client = {};
    const rec = createDevTap(client, config())!;
    for (let s = 1; s <= 21; s += 1) rec.record(env(s));
    rec.heartbeat(1000);
    rec.heartbeat(2040);
    const tap = getDevTap(client)!;
    expect(tap.mark).toBe('checky-dev-tap');
    expect(tap.envelopes.map((e) => e.s)).toEqual(Array.from({ length: 20 }, (_, i) => i + 2));
    expect(tap.lastS).toBe(21);
    expect(tap.hbLatencyMs).toBe(1040);
    expect(getDevTap({})).toBeNull(); // a client without a tap
  });

  it('a release build (not dev, not E2E): no recorder, getDevTap null', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_E2E', 'false');
    const client = {};
    expect(createDevTap(client, config(true))).toBeNull();
    expect(getDevTap(client)).toBeNull();
  });

  it('an E2E build: on only for tap === true (an object is the 5-1 full-capture mode, not this ring)', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_E2E', 'true');
    expect(createDevTap({}, config(true))).not.toBeNull();
    expect(createDevTap({}, config({ max: 10 }))).toBeNull();
    expect(createDevTap({}, config(false))).toBeNull();
    expect(createDevTap({}, config())).toBeNull();
  });
});
