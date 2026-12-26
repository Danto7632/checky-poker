// Story 3-1 AC-9 session part (MS-R2-4: SS30-AC2..AC5, US47 AC1/AC2/AC5/AC7) and AC-16 ③④ for the arena client.
// createArenaClient on the tab's shared host (in-process Worker port), mock decider for the LLM bots:
//   no net loader; the first hand without start(); every bot's cards and thoughts (with metrics) on the spectator view;
//   tab hidden -> W.VISIBILITY -> PAUSED + N-PAUSED before the next decision, decide() 0 while hidden, visible again ->
//   still paused, resume() goes on; manual pause() the same; act/chat refused, sit/refill/cancelWait ignored; records
//   mode 'arena' with me.seat null; arena -> leave -> practice -> arena on ONE Worker (W.INIT / W.DISPOSE / W.DISPOSED
//   once per room, no terminate, no watchdog); dispose() aborts the decide() in flight and no new call follows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerOutbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { loadNetRuntime } from '@/net';
import { llmBot, ruleBot } from '../../../packages/engine/test/helpers/table';
import { createArenaClientWith } from './arena';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, mockDecider, profileOf, settle, testDeps, until } from './testing';

vi.mock('@/net', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/net')>();
  return { ...real, loadNetRuntime: vi.fn(real.loadNetRuntime) };
});

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const setHidden = (h: boolean): void => {
  hidden = h;
  document.dispatchEvent(new Event('visibilitychange'));
};

const BOTS = [llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada'), ruleBot('Rex')];
const SETTINGS = { ...FRIEND_SETTINGS, botChatter: true, liveEquity: true };

function arenaRig(seed: string, script?: Parameters<typeof mockDecider>[0]) {
  const ports: InProcessHostPort[] = [];
  const shared = createSharedHost(() => {
    const p = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng(seed) });
    ports.push(p);
    return p;
  });
  const decider = mockDecider(script ?? (() => ({ delayMs: 500 })));
  const deps = { ...testDeps('arena'), botDecider: decider };
  const open = () => createArenaClientWith({ settings: SETTINGS, bots: BOTS, deps }, (r) => shared.acquire(r));
  return { shared, ports, decider, deps, open };
}
const msgs = (p: InProcessHostPort): WorkerOutbound[] => p.captured.map((x) => x.msg);

describe('AC-9 arena client', () => {
  it('validates before taking the Worker; no net loader; deals at once; all bot cards + thoughts with metrics; records arena / me.seat null', async () => {
    const r = arenaRig('arena-happy');
    expect(() => createArenaClientWith({ settings: SETTINGS, bots: [ruleBot('Solo')], deps: r.deps }, (x) => r.shared.acquire(x))).toThrow(expect.objectContaining({ code: 'E-ENG-INVALID-INIT' }));
    expect(() => createArenaClientWith({ settings: SETTINGS, bots: Array.from({ length: 7 }, (_, i) => ruleBot(`B${i}`)), deps: r.deps }, (x) => r.shared.acquire(x))).toThrow(expect.objectContaining({ code: 'E-ENG-INVALID-INIT' }));
    expect(r.ports).toHaveLength(0); // nothing was taken
    const a = r.open();
    await until(() => a.getSnapshot().view?.hand != null);
    const v = a.getSnapshot().view!;
    expect(v.room).toMatchObject({ kind: 'arena', hostSeat: null, settings: { seatCount: 4 } });
    expect(v.me.role).toBe('spectator');
    expect(v.arena!.bots.map((b) => b.holeCards)).toEqual(v.seats.map((s) => s.occupant!.inHand!.cards));
    await until(() => a.getSnapshot().view!.arena!.bots.flatMap((b) => b.thoughts).length >= 4, 60_000, 100);
    for (const t of a.getSnapshot().view!.arena!.bots.flatMap((b) => b.thoughts)) {
      expect(t.metrics).not.toBeNull();
      expect(t.metrics!.exact).toBe(t.metrics!.method === 'exact');
    }
    // Each bot's input holds only its own cards (SS30-AC5): another bot's cards never appear in it.
    for (const input of r.decider.inputs) {
      const own = new Set(input.view.me.holeCards);
      for (const s of input.view.seats) if (s.seat !== input.seat) expect(s.occupant?.inHand?.cards ?? null).toBeNull();
      expect(own.size).toBe(2);
    }
    await until(() => r.deps.hands.saved.length >= 2, 300_000, 200);
    for (const rec of r.deps.hands.saved) {
      expect(rec.mode).toBe('arena');
      expect(rec.me).toEqual({ seat: null, holeCards: null });
      expect(rec.botReveals).toHaveLength(4);
    }
    expect(vi.mocked(loadNetRuntime)).not.toHaveBeenCalled();
    a.dispose();
  }, 300_000);

  it('hidden tab -> PAUSED + N-PAUSED before the next decision; 0 decide() while hidden; visible: still paused; resume() continues', async () => {
    const r = arenaRig('arena-hidden');
    const a = r.open();
    await until(() => r.decider.inputs.length >= 1, 30_000, 50);
    setHidden(true);
    await until(() => a.getSnapshot().view?.room.phase === 'PAUSED', 30_000, 50);
    expect(a.getSnapshot().notices.at(-1)!.code).toBe('N-PAUSED');
    expect(msgs(r.ports[0]!).some((m) => m.t === 'W.BOT_CANCEL')).toBe(false); // the request out was answered, not dropped
    const calls = r.decider.inputs.length;
    await settle(600_000, 1000);
    expect(r.decider.inputs.length).toBe(calls);
    setHidden(false);
    await settle(5000);
    expect(a.getSnapshot().view!.room.phase).toBe('PAUSED'); // no auto resume
    expect(r.decider.inputs.length).toBe(calls);
    a.resume();
    await until(() => a.getSnapshot().view?.room.phase !== 'PAUSED', 10_000, 50);
    expect(a.getSnapshot().notices.at(-1)!.code).toBe('N-RESUMED');
    await until(() => r.decider.inputs.length > calls || a.getSnapshot().view!.room.phase === 'BETWEEN_HANDS', 60_000, 100);
    a.dispose();
  }, 300_000);

  it('manual pause() stops at the same point; seat commands are refused or ignored; an alert screen still resumes', async () => {
    const r = arenaRig('arena-manual');
    const a = r.open();
    await until(() => r.decider.inputs.length >= 1, 30_000, 50);
    a.pause();
    await settle(10);
    expect(a.getSnapshot().view!.room.paused).toBe(true);
    await until(() => a.getSnapshot().view?.room.phase === 'PAUSED', 30_000, 50);
    const calls = r.decider.inputs.length;
    await settle(60_000, 1000);
    expect(r.decider.inputs.length).toBe(calls);
    await expect(a.act({ seat: 0, type: 'fold' })).resolves.toEqual({ ok: false, code: 'E-ROOM-BAD-TRANSITION' });
    await expect(a.chat('hi')).resolves.toEqual({ ok: false, code: 'E-ROOM-BAD-TRANSITION' });
    const posted = r.ports[0]!.captured.length;
    a.sit('in');
    a.refill();
    a.standUp();
    a.showCards();
    await expect(a.takeSeat(0, 'now')).resolves.toEqual({ ok: false, code: 'E-ROOM-BAD-TRANSITION' });
    expect(a.inviteInfo()).toBeNull();
    await settle(10);
    expect(r.ports[0]!.captured.length).toBe(posted); // nothing reached the Worker
    a.resume();
    await until(() => a.getSnapshot().view?.room.phase !== 'PAUSED', 10_000, 50);
    a.dispose();
  }, 300_000);
});

describe('AC-16 ③④ the arena on the tab\'s one Worker', () => {
  it('arena -> leave -> practice -> arena: one Worker, no terminate, W.INIT / W.DISPOSE / W.DISPOSED per room; a fresh first hand from s = 1', async () => {
    const r = arenaRig('arena-cycle');
    let terminated = 0;
    const a1 = r.open();
    await until(() => a1.getSnapshot().view?.hand != null);
    const port = r.ports[0]!;
    const terminate = port.terminate.bind(port);
    port.terminate = () => {
      terminated += 1;
      terminate();
    };
    const posted: string[] = [];
    const post = port.post.bind(port);
    port.post = (m) => {
      posted.push(m.t);
      post(m);
    };
    const firstHand = a1.getSnapshot().view!.hand!.handId;
    const left = a1.leave();
    await settle(100);
    await left;
    const p = createPracticeClientWith({ settings: { ...FRIEND_SETTINGS, seatCount: 2, turnSeconds: 60 }, bots: [ruleBot('A')], profile: profileOf('Mina'), deps: testDeps('p') }, (x) => r.shared.acquire(x));
    await until(() => p.getSnapshot().view?.hand != null);
    const a2 = r.open(); // revokes the practice table
    await until(() => a2.getSnapshot().view?.hand != null);
    await settle(3000); // past the W.DISPOSED watchdog (2000 ms) — it must not fire
    expect(r.ports).toHaveLength(1);
    expect(terminated).toBe(0);
    expect(posted.filter((t) => t === 'W.INIT')).toHaveLength(2); // practice + arena 2 (arena 1's came before the spy)
    expect(posted.filter((t) => t === 'W.DISPOSE')).toHaveLength(2); // arena 1 (leave) + practice (revoked)
    expect(msgs(port).filter((m) => m.t === 'W.DISPOSED').length).toBe(2);
    expect(p.getSnapshot().conn.stage).toBe('ready'); // revoked, not failed
    expect(a2.getSnapshot().view!.hand!.handId).not.toBe(firstHand);
    expect(a2.getSnapshot().conn.error).toBeNull();
    a2.dispose();
  }, 120_000);

  it('dispose() while an LLM decide() is in flight: its signal is aborted and no decide() is called after', async () => {
    const r = arenaRig('arena-abort', () => ({ delayMs: 8000 }));
    const a = r.open();
    await until(() => r.decider.inputs.length >= 1, 30_000, 50);
    const signal = r.decider.signals.at(-1)!;
    expect(signal.aborted).toBe(false);
    a.dispose();
    expect(signal.aborted).toBe(true);
    const calls = r.decider.inputs.length;
    await settle(60_000, 1000);
    expect(r.decider.inputs.length).toBe(calls);
    expect(r.decider.subscribers()).toBe(0);
  }, 120_000);
});
