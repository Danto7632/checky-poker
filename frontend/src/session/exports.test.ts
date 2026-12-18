// Story 2-1 AC-13 (I-12 / I-13 and the module boundary, RL-07 module_shape) and AC-6's static half (SS4-AC2):
// the session and net indexes export the contract names, and neither the session index nor the practice entry
// statically reaches Trystero, mqtt or any net runtime file (only net index / room-code / relays / errors).
import { describe, expect, it } from 'vitest';
import * as net from '@/net';
import * as session from './index';

describe('AC-13 exports', () => {
  it('net index: RELAYS {nostr 5, mqtt 3}, relayOrigins, room-code functions and the lazy loader — nothing from the runtime', () => {
    expect(net.RELAYS.nostr).toHaveLength(5);
    expect(net.RELAYS.mqtt).toHaveLength(3);
    for (const name of ['relayOrigins', 'parseRoomCode', 'formatRoomCode', 'deriveRoomCode', 'loadNetRuntime']) expect(typeof (net as Record<string, unknown>)[name]).toBe('function');
    for (const name of ['createTransport', 'createHostIdentity', 'verifyHostProof', 'getIceServers', 'diagnose']) expect(name in net).toBe(false);
  });

  it('session index: I-12 / I-13 names; DEV_TAP_MARK is not exported', () => {
    for (const name of ['relayOrigins', 'parseRoomCode', 'formatRoomCode', 'diagnose', 'createHostClient', 'createGuestClient', 'getActiveGuestRoom', 'clearActiveGuestRoom', 'getDevTap', 'createPracticeClient', 'prewarmPracticeHost', 'createFakeClient']) {
      expect(typeof (session as Record<string, unknown>)[name]).toBe('function');
    }
    expect('DEV_TAP_MARK' in session).toBe(false);
    expect(session.relayOrigins()).toEqual(net.relayOrigins());
  });

  it('the lazy runtime has the contract functions', async () => {
    const rt = await net.loadNetRuntime();
    for (const name of ['createTransport', 'createHostIdentity', 'verifyHostProof', 'getIceServers', 'diagnose', 'createNonce', 'signHostProof']) expect(typeof (rt as Record<string, unknown>)[name]).toBe('function');
    // runtime_lazy names `heartbeat`: the two liveness primitives guest.ts / host.ts use (review R1 m5).
    expect(typeof rt.heartbeat.startHeartbeat).toBe('function');
    expect(typeof rt.heartbeat.watchSilence).toBe('function');
  });
});

describe('AC-6 / AC-13 static import graphs (module_shape)', () => {
  const sources = {
    ...import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }),
    ...import.meta.glob<string>('../../../packages/*/src/**/*.ts', { query: '?raw', import: 'default', eager: true }),
  };
  const norm = (p: string): string => {
    const parts: string[] = [];
    for (const seg of p.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg !== '.' && seg !== '') parts.push(seg);
    }
    return parts.join('/');
  };
  const files = new Map(Object.entries(sources).map(([k, v]) => [norm(`frontend/src/session/${k}`), v]));
  const resolve = (from: string, spec: string): string => {
    const base = spec.startsWith('@/')
      ? `frontend/src/${spec.slice(2)}`
      : spec.startsWith('.')
        ? norm(`${from.split('/').slice(0, -1).join('/')}/${spec}`)
        : spec === '@checky/engine' || spec === '@checky/analysis'
          ? `packages/${spec.split('/')[1]}/src/index`
          : spec.startsWith('@checky/engine/')
            ? `packages/engine/src/${spec.slice('@checky/engine/'.length)}/index`
            : `external:${spec}`;
    if (base.startsWith('external:')) return base;
    for (const cand of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, base]) if (files.has(cand)) return cand;
    return `missing:${base}`;
  };
  // Static edges only: `import type` / `export type` vanish at build time, and `import('./x')` is the lazy loader.
  const RUNTIME_EDGE = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
  const walk = (root: string) => {
    const seen = new Set<string>();
    const externals = new Set<string>();
    const stack = [root];
    while (stack.length > 0) {
      const f = stack.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      const text = files.get(f);
      if (text === undefined) throw new Error(`unresolved file ${f}`);
      for (const m of text.matchAll(RUNTIME_EDGE)) {
        const target = resolve(f, m[1]!);
        if (target.startsWith('external:')) externals.add(target.slice('external:'.length));
        else if (target.startsWith('missing:')) throw new Error(`cannot resolve ${m[1]} from ${f}`);
        else stack.push(target);
      }
    }
    return { seen, externals };
  };
  const allowedNet = ['index.ts', 'room-code.ts', 'relays.ts', 'errors.ts'].map((n) => `frontend/src/net/${n}`);

  // arena.ts (story 3-1, SS30-AC2): like practice, no relay, no WebRTC — the runtime half is arena.test.ts.
  it.each(['frontend/src/session/index.ts', 'frontend/src/session/practice.ts', 'frontend/src/session/arena.ts'])('%s: net index/room-code/relays/errors only, 0 trystero/mqtt, no test seams', (root) => {
    const { seen, externals } = walk(root);
    expect([...seen].filter((f) => f.startsWith('frontend/src/net/') && !allowedNet.includes(f))).toEqual([]);
    expect([...externals].filter((e) => /^(trystero|@trystero-p2p\/|mqtt)/.test(e))).toEqual([]);
    for (const seam of ['frontend/src/host/testing.ts', 'frontend/src/net/loopback.ts', 'frontend/src/session/testing.ts']) expect(seen.has(seam)).toBe(false);
  });

  it('the guard can fail: the net runtime graph does reach Trystero', () => {
    const { externals } = walk('frontend/src/net/runtime.ts');
    expect([...externals].some((e) => e.startsWith('@trystero-p2p/'))).toBe(true);
  });
});
