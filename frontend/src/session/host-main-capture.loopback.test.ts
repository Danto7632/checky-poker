// Story 2-1 AC-2 ② (D29 · I-1 · ADR-0003 verification, MS-R1-2 reinforced): what the HOST's main thread holds —
// the object parts of Worker -> main messages (W.OUT local env, W.BOT_REQ, W.ERROR, W.FATAL), every host
// ClientSnapshot, getDevTap(host), console, the debug log, Web Storage and the host's saved records — carries no
// card but the host's own and the shown ones, over ten hands of host + 2 guests + 2 rule bots. Guest-bound W.OUT
// are ArrayBuffers without an `env`, transferred. Scope (honest, ADR-0003 accepted risk): the bytes themselves
// pass through the main thread opaquely and are not inspected here — Loopback guests share this page's heap, so
// console / debug log are page-wide and must be empty of cards anyway.
// Story 3-1 AC-11 runs the same capture with two LLM bots (mock decider): then W.BOT_REQ exists, and its input may hold
// exactly the asking bot's own two cards (ADR-0003, D28) — nothing else changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { getDevTap } from './dev-tap';
import { friendRig, mockDecider, playPassively, recordingProjector, settle, testDeps, until } from './testing';
import type { BotInput } from '@/host';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const BOTS = {
  rule: { engine: 'rule', style: 'balanced', provider: null, model: null },
  llm: { engine: 'llm', style: 'balanced', provider: 'anthropic', model: 'claude-haiku-5-5' },
} as const;

describe('AC-2 ② host main-thread capture (3 humans + 2 bots, 10 hands)', () => {
  it.each(['rule', 'llm'] as const)("%s bots: the host's main thread holds no other player's unshown card; guest-bound W.OUT is opaque transferred bytes; console 0", async (kind) => {
    const BOT = BOTS[kind];
    const decider = kind === 'llm' ? mockDecider(() => ({ delayMs: 200, decision: { chat: 'gl' } })) : undefined;
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir', 'table'] as const).map((m) => vi.spyOn(console, m));
    const net = createLoopbackNetwork();
    const rec = recordingProjector();
    let port: InProcessHostPort | null = null;
    const rig = friendRig(() => (port = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('sc2-capture'), project: rec.project })), (id) => net.transport(id));
    const { client: host, deps: hostDeps } = await rig.host({ settings: { seatCount: 5 }, deps: decider === undefined ? testDeps('host') : { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const code = host.invite().code;
    const g1 = rig.guest(code);
    const g2 = rig.guest(code);
    await until(() => [g1, g2].every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    for (const label of ['B1', 'B2']) await host.addBot(null, { ...BOT, label });

    // Snapshots and the dev tap are kept as they were and judged after the game against the host's allowed cards for
    // that snapshot's hand (union over the hand). The exact moment-by-moment check is the ordered W.OUT local
    // stream below: the Worker runs ahead of the main thread, so "the latest projection" is not "this snapshot".
    const snapshots: unknown[] = [];
    host.subscribe(() => snapshots.push({ snap: host.getSnapshot(), tap: getDevTap(host) }));
    await expect(host.start()).resolves.toEqual({ ok: true });
    await playPassively([host, g1.client, g2.client], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 10);
    await settle(500);
    const hostByHand = new Map<string, Set<string>>();
    for (const p of rec.log) if (p.key === 'seat:0' && p.handId !== null) hostByHand.set(p.handId, new Set([...(hostByHand.get(p.handId) ?? []), ...p.allowed]));
    expect(snapshots.length).toBeGreaterThan(50);
    for (const x of snapshots as { snap: ReturnType<typeof host.getSnapshot>; tap: ReturnType<typeof getDevTap> }[]) {
      const allowed = hostByHand.get(x.snap.view?.hand?.handId ?? '') ?? new Set<string>();
      expect(collectCardLeaks(x.snap, allowed)).toEqual([]);
      for (const env of x.tap?.envelopes ?? []) {
        const a = env.t === 'H.VIEW' ? (hostByHand.get(env.b.view.hand?.handId ?? '') ?? new Set<string>()) : new Set<string>();
        expect(collectCardLeaks(env, a)).toEqual([]);
      }
    }
    expect(getDevTap(host)!.envelopes.length).toBeGreaterThan(0); // vitest is a dev build: the tap is on (T2-013)

    // Worker -> main messages, in order, against the host's allowed set of that moment. `captured` holds the posted
    // objects before cloning, so a sent view IS its projection (superseded ones of a drain are never sent, AC-17).
    const byView = new Map(rec.log.filter((p) => p.key === 'seat:0').map((p) => [p.view, p]));
    let peerOut = 0;
    let botReqs = 0;
    for (const { msg, transfer } of port!.captured) {
      if (msg.t === 'W.OUT' && msg.to === 'local') {
        const allowed = msg.env.t === 'H.VIEW' ? byView.get(msg.env.b.view)!.allowed : new Set<string>();
        expect(collectCardLeaks(msg.env, allowed)).toEqual([]);
      } else if (msg.t === 'W.OUT') {
        peerOut += 1;
        expect(msg.bytes).toBeInstanceOf(ArrayBuffer);
        expect('env' in msg).toBe(false);
        expect(transfer).toContain(msg.bytes);
      } else if (msg.t === 'W.BOT_REQ') {
        // LLM bots only: the asking bot's own projection (its two cards), nothing else.
        expect(kind).toBe('llm');
        const input = msg.input as BotInput;
        const truth = rec.log.find((p) => p.view === input.view)!;
        expect(truth.key).toBe(`bot:${input.seat}`);
        expect(collectCardLeaks(msg, truth.allowed)).toEqual([]);
        botReqs += 1;
      } else {
        // W.ERROR / W.FATAL / W.BOT_CANCEL / W.DISPOSED: no cards at all
        expect(collectCardLeaks(msg, new Set())).toEqual([]);
      }
    }
    expect(peerOut).toBeGreaterThan(50);
    expect(botReqs > 0).toBe(kind === 'llm');
    // The decider saw only those inputs; nothing of them is in the snapshots or the log (checked above).
    if (decider !== undefined) expect(decider.inputs.length).toBe(botReqs);

    for (const r of hostDeps.hands.saved) expect(collectCardLeaks(r, hostByHand.get(r.id) ?? new Set())).toEqual([]);
    expect(hostDeps.hands.saved.length).toBeGreaterThan(0);
    expect(collectCardLeaks(hostDeps.logged, new Set())).toEqual([]);
    for (const l of hostDeps.logged) for (const v of Object.values(l.data ?? {})) expect(typeof v === 'number' || typeof v === 'boolean').toBe(true);
    const storage = JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } });
    expect(collectCardLeaks(JSON.parse(storage) as unknown, new Set())).toEqual([]);
    for (const s of consoleSpies) expect(s).not.toHaveBeenCalled();
    for (const c of [host, g1.client, g2.client]) c.dispose();
  }, 120_000);
});
