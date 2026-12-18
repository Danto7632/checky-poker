// Story 3-1 AC-16 (R0-L12 room_lifecycle.bot_results, 1.0.4-p3 "3-1 caution"): a W.BOT_RESULT belongs to its room.
// ① Rooms A and B opened with the SAME testSeed ask with the SAME reqId; A's decider answers late (and ignores its abort
//   signal on purpose) — that answer never reaches the Worker, B plays only its own decision. The line of defence is
//   the lease: A's bridge posts only through A's lease, which drops everything once A is released.
// ② In B, a result for an already answered id, a timed-out (replaced) id, or an unknown id changes nothing
//   (E-ROOM-BAD-TRANSITION, silent: no alert, no new view).
// Structure: bot-bridge-main.ts gets a HostLease only — it never imports or keeps a HostPort / createHostWorker.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkerInbound, WorkerOutbound } from '@checky/engine/protocol';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import type { BotDecider, BotDecision, BotInput } from '@/host';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, mockDecider, profileOf, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const SEED = 'same-seed-room';

/** A decider that answers after `ms` whatever its signal says — the worst case for a late answer. */
function deafDecider(ms: number, reason: string): BotDecider & { calls: BotInput[] } {
  const calls: BotInput[] = [];
  const base = mockDecider();
  return {
    ...base,
    calls,
    decide(input) {
      calls.push(input);
      const d: BotDecision = { action: input.legal.check ? 'check' : 'call', amount: null, reason, confidence: 0.5, chat: null, source: 'llm', fallbackCode: null, usage: null };
      return new Promise((resolve) => setTimeout(() => resolve(d), ms));
    },
  };
}

function rig() {
  let port!: InProcessHostPort;
  const toWorker: WorkerInbound[] = [];
  const shared = createSharedHost(() => {
    port = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, acceptTestSeed: true });
    const post = port.post.bind(port);
    port.post = (m) => {
      toWorker.push(m);
      post(m);
    };
    return port;
  });
  const open = (decider: BotDecider) =>
    createPracticeClientWith(
      { settings: { ...FRIEND_SETTINGS, seatCount: 2, turnSeconds: 60 }, bots: [llmBot('Claude')], profile: profileOf('Mina'), deps: { ...testDeps('p', { getE2EHooks: () => ({ testSeed: SEED }) }), botDecider: decider } },
      (r) => shared.acquire(r),
    );
  return { shared, open, toWorker, port: () => port };
}
const reqIds = (p: InProcessHostPort, from = 0): string[] => p.captured.slice(from).flatMap((x) => (x.msg.t === 'W.BOT_REQ' ? [x.msg.reqId] : []));

describe('AC-16 ① a late answer of a disposed room never reaches the next room', () => {
  it('rooms A and B share a seed and a reqId; A\'s answer arrives while B waits on that id: B plays only its own decision', async () => {
    const r = rig();
    const deafA = deafDecider(5000, 'answer of room A');
    const a = r.open(deafA);
    await until(() => reqIds(r.port()).length >= 1, 60_000, 50);
    const [x] = reqIds(r.port());
    a.dispose(); // W.DISPOSE; A's bridge aborts (deafA ignores it)
    const from = r.port().captured.length;
    const answerB = deafDecider(8000, 'answer of room B');
    const b = r.open(answerB);
    await until(() => reqIds(r.port(), from).length >= 1, 60_000, 50);
    expect(reqIds(r.port(), from)[0]).toBe(x); // the same id in the new room (seeded) — the case the lease guards
    await settle(6000); // A's answer resolves now, while B still waits for x
    expect(r.toWorker.filter((m) => m.t === 'W.BOT_RESULT')).toEqual([]);
    await settle(3000); // B's own answer (8 s)
    const results = r.toWorker.filter((m): m is Extract<WorkerInbound, { t: 'W.BOT_RESULT' }> => m.t === 'W.BOT_RESULT');
    expect(results).toHaveLength(1);
    expect((results[0]!.decision as BotDecision).reason).toBe('answer of room B');
    await until(() => b.getSnapshot().view?.result != null, 300_000, 200);
    const thoughts = b.getSnapshot().view!.result!.botReveals.flatMap((rv) => rv.decisions.map((d) => d.thought));
    expect(thoughts).toContain('answer of room B');
    expect(thoughts).not.toContain('answer of room A');
    b.dispose();
  }, 120_000);

  it('a released lease drops a post (the guard the bridge relies on)', () => {
    const r = rig();
    const lease = r.shared.acquire(() => undefined);
    lease.release();
    const n = r.toWorker.length;
    lease.post({ t: 'W.BOT_RESULT', reqId: 'x', decision: null, code: null });
    expect(r.toWorker.length).toBe(n);
  });
});

describe('AC-16 ② stale results in the live room', () => {
  it('an answered id, a timed-out id and an unknown id: E-ROOM-BAD-TRANSITION each, no view, no alert, state unchanged', async () => {
    const r = rig();
    // 1st request answered at 100 ms; 2nd never (it times out at 10 s and the rule bot plays).
    const decider = mockDecider((_i, n) => ({ delayMs: n === 1 ? 100 : 60_000 }));
    const b = r.open(decider);
    await until(() => reqIds(r.port()).length >= 1, 60_000, 50);
    const answered = reqIds(r.port())[0]!;
    await until(() => {
      const v = b.getSnapshot().view;
      if (v?.me.legal) void b.act({ seat: 0, type: v.me.legal.check ? 'check' : 'call' });
      return reqIds(r.port()).length >= 2;
    }, 120_000, 100);
    const timedOut = reqIds(r.port())[1]!;
    await until(() => r.port().captured.some((c) => c.msg.t === 'W.BOT_CANCEL' && c.msg.reqId === timedOut), 15_000, 100);
    await settle(2000);
    const from = r.port().captured.length;
    const before = b.getSnapshot();
    for (const reqId of [answered, timedOut, 'no-such-request']) {
      r.port().post({ t: 'W.BOT_RESULT', reqId, decision: { action: 'fold', amount: null, reason: 'stale', confidence: 0.5, chat: null, source: 'llm', fallbackCode: null, usage: null }, code: null });
    }
    await settle(10);
    const after: WorkerOutbound[] = r.port().captured.slice(from).map((c) => c.msg);
    expect(after.filter((m) => m.t === 'W.ERROR')).toEqual([
      { t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' },
      { t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' },
      { t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' },
    ]);
    expect(after.filter((m) => m.t === 'W.OUT')).toEqual([]);
    expect(b.getSnapshot()).toBe(before);
    expect(b.getSnapshot().alert).toBeNull();
    b.dispose();
  }, 120_000);
});

// AC-3 main-thread half (MS-R2-3 / SS15-AC2): a 12 s decider. At 10,000 ms the Worker posts W.BOT_CANCEL; the bridge
// aborts that decide() (its signal), posts nothing for it afterwards, and the rule bot's move is marked fallback.
describe('AC-3 the deadline on the main thread', () => {
  it('12 s decider: W.BOT_CANCEL at 10 s aborts the request; no W.BOT_RESULT for it; the move is a fallback (E-LLM-TIMEOUT)', async () => {
    const r = rig();
    const decider = mockDecider(() => ({ delayMs: 12_000 }));
    const b = r.open(decider);
    await until(() => reqIds(r.port()).length >= 1, 60_000, 50);
    const [x] = reqIds(r.port());
    const signal = decider.signals[0]!;
    await settle(9_900, 50);
    expect(signal.aborted).toBe(false);
    await settle(200, 10);
    expect(r.port().captured.filter((c) => c.msg.t === 'W.BOT_CANCEL').map((c) => (c.msg as { reqId: string }).reqId)).toEqual([x]);
    expect(signal.aborted).toBe(true);
    await settle(5000);
    expect(r.toWorker.filter((m) => m.t === 'W.BOT_RESULT' && m.reqId === x)).toEqual([]);
    expect(b.getSnapshot().view!.hand!.actions.some((a) => a.seat === 1 && a.fallback === true)).toBe(true);
    b.dispose();
  }, 120_000);
});

describe('AC-16 structure: the bridge holds a HostLease only', () => {
  const src = Object.values(import.meta.glob<string>('./bot-bridge-main.ts', { query: '?raw', import: 'default', eager: true }))[0]!;
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  it('no HostPort, no createHostWorker, no terminate; the only Worker handle is the HostLease it is given', () => {
    expect(code).not.toMatch(/\bHostPort\b/);
    expect(code).not.toMatch(/createHostWorker|acquireTabHost|createSharedHost/);
    expect(code).not.toMatch(/\.terminate\(/);
    expect(code).toMatch(/lease: HostLease/);
    expect(code).toMatch(/import type \{ HostLease \} from '\.\/shared-host'/);
    const valueImports = [...code.matchAll(/^import (?!type)[^;]+from '([^']+)'/gm)].map((m) => m[1]);
    expect(valueImports).toEqual(['@checky/engine/util']); // isCheckyError only
  });
});
