// TEST-ONLY in-process host port (Q-008, T-013): the real shell code on the same thread, for Vitest where no
// Worker exists. Running the dealer on the main thread in the app would break D6, hence two guards: this file is
// not exported by the host index (lint lets only *.test.ts import '@/host/testing'), and it throws outside
// `import.meta.env.MODE === 'test'`. 5-1 checks the release bundle holds no createInProcessHostPort.
//
// Messages cross the "thread boundary" through structuredClone with the transfer list, so a transferred
// ArrayBuffer is detached on the sending side exactly as with postMessage (AC-10 check 3), and delivery is
// asynchronous (a microtask), like a real Worker. `captured` keeps every Worker -> main message as posted
// (before cloning) together with its transfer list, for egress assertions; 2-1 and 3-1 tests reuse it.
import type { Envelope, PlayerView, WorkerInbound, WorkerOutbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import type { HostPort } from './index';
import { createShell, type ShellOptions } from './shell';
import type { TimerPort } from './timers';

export interface Captured {
  msg: WorkerOutbound;
  transfer: Transferable[];
}

export interface InProcessHostPort extends HostPort {
  readonly captured: Captured[];
  /** Simulate a Worker crash (error event). */
  crash(): void;
}

export function createInProcessHostPort(overrides: Partial<Omit<ShellOptions, 'post'>> = {}): InProcessHostPort {
  if (import.meta.env.MODE !== 'test') throw new Error('createInProcessHostPort is test-only');
  const messageListeners = new Set<(msg: unknown) => void>();
  const crashListeners = new Set<() => void>();
  const captured: Captured[] = [];
  let terminated = false;
  const shell = createShell({
    acceptTestSeed: false,
    ...overrides,
    post(msg, transfer = []) {
      // A terminated Worker posts nothing, not even the W.DISPOSED of the shutdown below.
      if (terminated) return;
      captured.push({ msg, transfer });
      const delivered: unknown = structuredClone(msg, { transfer });
      queueMicrotask(() => {
        if (terminated) return;
        for (const l of [...messageListeners]) l(delivered);
      });
    },
  });
  return {
    captured,
    post(msg) {
      const cloned: unknown = structuredClone(msg);
      queueMicrotask(() => {
        if (!terminated) shell.handle(cloned);
      });
    },
    onMessage(listener) {
      messageListeners.add(listener);
      return () => messageListeners.delete(listener);
    },
    onCrash(listener) {
      crashListeners.add(listener);
      return () => crashListeners.delete(listener);
    },
    terminate() {
      terminated = true;
      // Cancels the shell's timers, as killing the Worker would.
      shell.handle({ t: 'W.DISPOSE' });
    },
    crash() {
      for (const l of [...crashListeners]) l();
    },
  };
}

/**
 * TEST-ONLY: the real shell on a scripted clock and timer port (no real or fake timers): `advance(ms)` fires due timers
 * in deadline order, like the Worker's event loop; `out` is everything the Worker posted; `playUntil` makes the local
 * seat check or call whenever it may. Every send() is one W.* message = one drain.
 */
export function scriptedShell(seed: string) {
  let now = 1000;
  const due = new Map<string, { at: number; fire: () => void }>();
  const timers: TimerPort = {
    start: (id, ms, fire) => due.set(id, { at: now + ms, fire }),
    cancel: (id) => due.delete(id),
    cancelAll: () => due.clear(),
  };
  const out: WorkerOutbound[] = [];
  const shell = createShell({ acceptTestSeed: false, timers, rng: createSeededRng(seed), clock: { nowMs: () => now }, post: (m) => void out.push(m) });
  const send = (m: WorkerInbound): void => shell.handle(structuredClone(m));
  const local = (): Envelope[] => out.flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' ? [m.env] : []));
  const view = (): PlayerView => local().findLast((e): e is Envelope<'H.VIEW'> => e.t === 'H.VIEW')!.b.view;
  const reqs = (): Extract<WorkerOutbound, { t: 'W.BOT_REQ' }>[] => out.filter((m): m is Extract<WorkerOutbound, { t: 'W.BOT_REQ' }> => m.t === 'W.BOT_REQ');
  function advance(ms: number): void {
    const end = now + ms;
    for (;;) {
      const next = [...due.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (next === undefined || next[1].at > end) break;
      due.delete(next[0]);
      now = Math.max(now, next[1].at);
      next[1].fire();
    }
    now = end;
  }
  /** The human (seat 0) checks or calls whenever it is its turn; time moves in 100 ms steps until `pred`. */
  function playUntil(pred: () => boolean, budget = 120_000): void {
    for (let spent = 0; !pred() && spent < budget; spent += 100) {
      const v = view();
      if (v.me.legal && v.hand) send({ t: 'W.CMD', cmd: { t: 'ACT', handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 0, type: v.me.legal.check ? 'check' : 'call' } } });
      else advance(100);
    }
  }
  return { send, out, view, reqs, advance, playUntil, now: () => now };
}
