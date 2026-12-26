// TEST-ONLY friend-room rig (story 2-1 Loopback integration tests, K8: no external network). Not exported by the
// session index and throws outside Vitest, like host/testing.ts. The test-only pieces (the in-process Worker port,
// the Loopback network) are passed in by the caller, because only *.test.ts files may import them (lint, Q-008).
//
// Timing: tests run on fake timers, but WebCrypto (key generation, signatures, digests) settles on the real event
// loop, so settle() alternates fake-time steps with real macrotask turns. Capture the real setTimeout here, at import,
// before a test fakes it.
import { vi } from 'vitest';
import { cardString } from '@checky/engine';
import { projectView } from '@checky/engine/projection';
import type { HandRecordV1 } from '@checky/engine/record';
import type { PlayerView, RoomSettings, SeatEntry } from '@checky/engine/protocol';
import type { TableState, Viewer } from '@checky/engine/table';
import { defaults, type DebugCode, type DebugData } from '@/config';
import type { BotDecider, BotDecision, BotInput, DeciderEvent, HostPort } from '@/host';
import type { ErrorCode } from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import type { SignalingTransport } from '@/net';
import type { HandStore, LocalProfile } from '@/storage';
import { createGuestClientWith } from './guest';
import { createHostClientWith } from './host';
import { createSharedHost, type SharedHost } from './shared-host';
import type { AppConfig, HostTableClient, SessionDeps, TableClient } from './types';

if (import.meta.env.MODE !== 'test') throw new Error('session/testing is test-only');

const realTimeout = globalThis.setTimeout;
const realTurn = (): Promise<void> => new Promise((resolve) => void realTimeout(resolve, 0));

/** Advance fake time by `ms` in `step` slices, letting real async work (WebCrypto) finish between slices. */
export async function settle(ms = 0, step = 25): Promise<void> {
  let left = ms;
  do {
    const d = Math.min(step, left);
    await vi.advanceTimersByTimeAsync(d);
    await realTurn();
    await realTurn();
    left -= d;
  } while (left > 0);
}

/** Settle fake time until `p` resolves (a client promise that waits on timers or frames). */
export async function settleWhile<T>(p: Promise<T>, budgetMs = 30_000): Promise<T> {
  let done = false;
  let out: T | undefined;
  void p.then((v) => {
    done = true;
    out = v;
  });
  await until(() => done, budgetMs);
  return out as T;
}

/** Settle until `pred` holds (or throw after `budgetMs` of fake time). */
export async function until(pred: () => boolean, budgetMs = 60_000, step = 25): Promise<void> {
  for (let spent = 0; !pred(); spent += step) {
    if (spent > budgetMs) throw new Error(`until: condition not met within ${budgetMs} ms`);
    await settle(step, step);
  }
}

export const FRIEND_SETTINGS: RoomSettings = { seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: false, botChatter: false };

export const profileOf = (nickname: string, avatarSeed = 1): LocalProfile => ({ nickname, avatarSeed, lang: 'en', updatedAt: '2026-11-02T00:00:00.000Z' });

export interface MemoryHands extends HandStore {
  readonly saved: HandRecordV1[];
}

/** A HandStore that keeps what it is given (each client gets its own — Loopback pages share one JS heap). */
export function memoryHands(): MemoryHands {
  const saved: HandRecordV1[] = [];
  return {
    saved,
    put: (rec) => {
      saved.push(rec);
      return Promise.resolve();
    },
    get: (id) => Promise.resolve(saved.find((r) => r.id === id) ?? null),
    list: () => Promise.resolve({ items: [], next: null }),
    setFavorite: () => Promise.resolve(), // session only ever calls put
    attachCoaching: () => Promise.resolve(),
    count: () => Promise.resolve(saved.length),
  };
}

export interface TestDeps extends SessionDeps {
  hands: MemoryHands;
  readonly logged: { code: DebugCode; data?: DebugData }[];
}

/** Deps for one client: its own device key (rpk per room code), its own hands store, a recording debugLog. */
export function testDeps(device: string, over: Partial<AppConfig> = {}): TestDeps {
  const logged: TestDeps['logged'] = [];
  const config: AppConfig = {
    defaults,
    APP_VERSION: 'test-sha',
    debugLog: (code, data) => void logged.push(data === undefined ? { code } : { code, data }),
    getE2EHooks: () => null,
    ...over,
  };
  return {
    hands: memoryHands(),
    device: {
      getSecret: () => Promise.reject(new Error('not used')),
      // 22 characters like the real rpk; distinct per device and per room.
      roomPlayerKey: (code) => Promise.resolve(`${device}-${code}`.padEnd(22, '0').slice(0, 22)),
      regenerate: () => Promise.resolve(),
    },
    config,
    logged,
  };
}

export interface FriendRig {
  readonly shared: SharedHost;
  host(o?: { settings?: Partial<RoomSettings>; nick?: string; deps?: TestDeps; selfId?: string }): Promise<{ client: HostTableClient; deps: TestDeps }>;
  /** Joins watching (ux37 rule 1). `acquire`: this page's own tab Worker (needed only when it may become the host). */
  // Unless `watch`, the guest takes the first empty seat ('now') once it is in: the entry the older tests were written for.
  guest(code: string, o?: { nick?: string; deps?: TestDeps; selfId?: string; acquire?: SharedHost['acquire']; watch?: boolean }): { client: TableClient; deps: TestDeps };
  /** Joins, waits for `ready` and takes the first empty seat (or `seat`): the old "guest gets a seat" entry. */
  seated(code: string, o?: { nick?: string; deps?: TestDeps; selfId?: string; seat?: number; entry?: SeatEntry; acquire?: SharedHost['acquire'] }): Promise<{ client: TableClient; deps: TestDeps }>;
}

/** One tab-shared host Worker (`spawn`) and a network of pages (`transport(selfId)`). */
export function friendRig(spawn: () => HostPort, transport: (selfId: string) => SignalingTransport): FriendRig {
  const shared = createSharedHost(spawn);
  let guests = 0;
  return {
    shared,
    async host(o = {}) {
      const deps = o.deps ?? testDeps('host');
      const pending = createHostClientWith(
        { settings: { ...FRIEND_SETTINGS, ...o.settings }, profile: profileOf(o.nick ?? 'Hana', 7), deps },
        (revoke) => shared.acquire(revoke),
        transport(o.selfId ?? 'host'),
      );
      let client: HostTableClient | null = null;
      void pending.then((c) => (client = c));
      await until(() => client !== null, 10_000);
      return { client: client!, deps };
    },
    guest(code, o = {}) {
      guests += 1;
      const deps = o.deps ?? testDeps(`guest${guests}`);
      const client = createGuestClientWith({ code, profile: profileOf(o.nick ?? `Guest${guests}`, guests), deps }, transport(o.selfId ?? `g${guests}`), o.acquire);
      if (o.watch !== true) {
        // One seat request per welcome as a watcher (a re-admitted guest keeps its seat and asks nothing).
        let asked = false;
        const off = client.subscribe(() => {
          const snap = client.getSnapshot();
          if (snap.conn.stage !== 'ready' || snap.view === null) return;
          off();
          if (asked || snap.view.me.seat !== null) return;
          asked = true;
          const seat = snap.view.seats.find((x) => x.occupant === null)?.seat;
          if (seat !== undefined) void client.takeSeat(seat, 'now');
        });
      }
      return { client, deps };
    },
    async seated(code, o = {}) {
      const g = this.guest(code, { ...o, watch: true });
      await until(() => g.client.getSnapshot().conn.stage === 'ready' && g.client.getSnapshot().view !== null, 30_000);
      const view = g.client.getSnapshot().view!;
      const seat = o.seat ?? view.seats.find((s) => s.occupant === null)?.seat;
      if (seat === undefined) throw new Error('seated: no empty seat');
      const ack = await settleWhile(g.client.takeSeat(seat, o.entry ?? 'now'));
      if (!ack.ok) throw new Error(`seated: takeSeat ${seat} -> ${ack.code}`);
      await until(() => g.client.getSnapshot().view?.me.seat === seat, 10_000);
      return g;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// SC2 oracle (story 2-1 AC-2): every projection the Worker makes, with the cards that viewer may see at that moment
// computed from the TRUE table (independently of projection code): its own hole cards, the board dealt so far, and
// the cards shown — every live seat at SHOWDOWN, the shown hands and every dealt bot at COMPLETE (R12, D16). "Own" and
// "bot" are facts of the deal (TableSeat.dealt, TableState.handBots): a bot removed from the hand is still revealed,
// and a seat retaken between hands owns nothing of the finished hand (R2 fix, Thomas M-1).
// ---------------------------------------------------------------------------------------------------------------
export interface Projection {
  /** 'seat:<n>' | 'watcher:<conn|local>' | 'bot:<n>' | 'arena' */
  key: string;
  view: PlayerView;
  allowed: Set<string>;
  handId: string | null;
}

export const viewerKey = (v: Viewer): string => (v.kind === 'watcher' ? `watcher:${v.conn ?? 'local'}` : v.kind === 'arena' ? 'arena' : `${v.kind}:${v.seat}`);

export function allowedCards(t: TableState, v: Viewer): Set<string> {
  const out = new Set<string>();
  const hand = t.hand;
  if (hand === null) return out;
  for (const c of hand.board) out.add(cardString(c));
  const add = (seat: number): void => {
    const p = hand.seats.find((x) => x.seat === seat);
    if (p !== undefined) for (const c of p.hole) out.add(cardString(c));
  };
  if ((v.kind === 'seat' || v.kind === 'bot') && hand.street !== 'VOIDED' && t.seats[v.seat]?.dealt === true) add(v.seat);
  if (hand.street === 'SHOWDOWN') for (const p of hand.seats) if (!p.folded) add(p.seat);
  if (hand.street === 'COMPLETE') {
    for (const x of hand.result?.showdown ?? []) add(x.seat);
    for (const seat of t.handBots) add(seat);
  }
  return out;
}

/** A `project` for createInProcessHostPort that logs every call (the real projectView does the work). */
export function recordingProjector(): { project: (t: TableState, v: Viewer) => PlayerView; log: Projection[] } {
  const log: Projection[] = [];
  return {
    log,
    project(t, v) {
      const view = projectView(t, v);
      log.push({ key: viewerKey(v), view, allowed: allowedCards(t, v), handId: t.hand?.handId ?? null });
      return view;
    },
  };
}

/**
 * The projection a received view came from. The shell sends only each recipient's last view of a drain
 * (view_coalescing, story 3-1 AC-17), so earlier projections of the same drain were never sent: skip them in order
 * and consume the matching one. Returns undefined when no later projection of that viewer equals the view.
 */
export function takeProjection(queue: Projection[] | undefined, view: PlayerView): Projection | undefined {
  if (queue === undefined) return undefined;
  const wire = JSON.stringify(view);
  const i = queue.findIndex((p) => JSON.stringify(p.view) === wire);
  return i < 0 ? undefined : queue.splice(0, i + 1)[i];
}

/** Every client acts passively (check, else call) on its turn until `done()`; fake time moves in `step` ms. */
export async function playPassively(clients: TableClient[], done: () => boolean, budgetMs = 900_000, step = 100): Promise<void> {
  await until(() => {
    for (const c of clients) {
      const legal = c.getSnapshot().view?.me.legal;
      if (legal) void c.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
    }
    return done();
  }, budgetMs, step);
}

// ---------------------------------------------------------------------------------------------------------------
// A scripted BotDecider for session tests (story 3-1). The lint boundary keeps session tests away from @/ai, so the
// I-06 createMockDecider cannot be imported here; this one satisfies the same port (types from @/host) with the same
// knobs: a delay, an error code, an illegal or fixed decision per call, and a copy of every input it was given.
// ---------------------------------------------------------------------------------------------------------------
export interface MockAnswer {
  delayMs?: number;
  /** Reject with CheckyError(fail) after the delay. */
  fail?: ErrorCode;
  /** Fields that replace the default passive decision (check, else call). */
  decision?: Partial<BotDecision>;
}

export interface MockDecider extends BotDecider {
  /** Deep copies of the inputs, in call order. */
  readonly inputs: BotInput[];
  /** Signals passed to decide(), in call order (aborted ones included). */
  readonly signals: AbortSignal[];
  /** Push a DeciderEvent to every subscriber (N-LLM-KEY / N-LLM-CAP notices). */
  emit(e: DeciderEvent): void;
  /** Subscribers right now. */
  subscribers(): number;
}

export function mockDecider(script: (input: BotInput, call: number) => MockAnswer = () => ({})): MockDecider {
  const inputs: BotInput[] = [];
  const signals: AbortSignal[] = [];
  const subs = new Set<(e: DeciderEvent) => void>();
  return {
    inputs,
    signals,
    emit: (e) => subs.forEach((cb) => cb(e)),
    subscribers: () => subs.size,
    decide(input, signalLike) {
      const signal = signalLike as AbortSignal;
      inputs.push(JSON.parse(JSON.stringify(input)) as BotInput);
      signals.push(signal);
      const a = script(input, inputs.length);
      const legal = input.legal;
      const decision: BotDecision = {
        action: legal.check ? 'check' : 'call',
        amount: null,
        reason: `mock thought ${inputs.length}`,
        confidence: 0.5,
        chat: null,
        source: 'llm',
        fallbackCode: null,
        usage: null,
        ...a.decision,
      };
      return new Promise<BotDecision>((resolve, reject) => {
        const abort = (): void => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        if (signal.aborted) {
          abort();
          return;
        }
        const timer = setTimeout(() => (a.fail === undefined ? resolve(decision) : reject(new CheckyError(a.fail))), a.delayMs ?? 0);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          abort();
        });
      });
    },
    usage: () => ({ calls: inputs.length, cap: 300, inputTokens: null, outputTokens: null, byProvider: { openai: 0, anthropic: 0, gemini: 0, local: 0 } }),
    subscribe(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    setCap: () => undefined,
  };
}
