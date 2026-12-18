// AC-10 (MS-R0-5) + AC-14: everything the dealer Worker posts, captured over 200 seeded practice hands
// (1 human + 5 rule bots) through the in-process port running the real shell. Fake timers: no real waiting.
// Truth comes from a test-only projection wrapper (the T-003 injection point) — production code has no hook.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeMetrics, decideRuleBot, type BotInput } from '@checky/analysis';
import { legalActions } from '@checky/engine';
import { projectView, type PlayerView } from '@checky/engine/projection';
import { cardString } from '@checky/engine';
import { WORKER_OUTBOUND_TYPES, validateEnvelope, type Envelope, type TableConfig, type WorkerOutbound } from '@checky/engine/protocol';
import type { Clock, TableState, Viewer } from '@checky/engine/table';
import { createSeededRng } from '@checky/engine/util';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { arenaConfig, fractionalClock, llmBot, tableConfig, ruleBot } from '../../../packages/engine/test/helpers/table';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { createShell } from './shell';
import type { TimerPort } from './timers';

const HOST = { rpk: 'practice-rpk-0000000000', nick: 'Mina', avatarSeed: 3, lang: 'en' as const };

/**
 * Cards `viewerSeat` may see in `t`, derived independently from the truth. A dealt board stays public after a void.
 * "Own" and "bot" are facts of the deal (TableSeat.dealt, TableState.handBots), not of the seat's current occupant.
 */
function allowedFor(t: TableState, viewerSeat: number | null): Set<string> {
  const out = new Set<string>();
  const hand = t.hand;
  if (hand === null) return out;
  for (const c of hand.board) out.add(cardString(c));
  if (hand.street === 'VOIDED') return out;
  const shown = new Set(hand.result?.showdown.map((x) => x.seat) ?? []);
  for (const p of hand.seats) {
    const bot = t.handBots.includes(p.seat);
    const own = p.seat === viewerSeat && t.seats[p.seat]?.dealt === true;
    if (own || (hand.street === 'SHOWDOWN' && !p.folded) || (hand.street === 'COMPLETE' && (shown.has(p.seat) || bot))) {
      for (const c of p.hole) out.add(cardString(c));
    }
  }
  return out;
}

interface Run {
  port: InProcessHostPort;
  /** The table each local (seat 0) projection was made from, by the view object it returned. */
  localTruth: Map<PlayerView, TableState>;
  botCaptures: { input: BotInput; truth: TableState }[];
  views: PlayerView[];
}

async function runPractice(hands: number, seed: string, project?: (t: TableState, v: Viewer) => PlayerView, clock: Clock = { nowMs: () => Date.now() }): Promise<Run> {
  const localTruth = new Map<PlayerView, TableState>();
  const botTruth: TableState[] = [];
  const botCaptures: Run['botCaptures'] = [];
  const views: PlayerView[] = [];
  const wrapped = (t: TableState, v: Viewer): PlayerView => {
    if (v.kind === 'bot') botTruth.push(t);
    const view = (project ?? projectView)(t, v);
    if (v.kind === 'seat') localTruth.set(view, t);
    return view;
  };
  const port = createInProcessHostPort({
    rng: createSeededRng(seed),
    clock,
    project: wrapped,
    brain: {
      computeMetrics,
      decideRuleBot: (input, rng) => {
        botCaptures.push({ input, truth: botTruth.at(-1)! });
        return decideRuleBot(input, rng);
      },
    },
  });
  let c = 0;
  port.onMessage((raw) => {
    const msg = raw as WorkerOutbound;
    if (msg.t !== 'W.OUT' || msg.to !== 'local' || msg.env.t !== 'H.VIEW') return;
    const view = msg.env.b.view;
    views.push(view);
    const legal = view.me.legal;
    if (legal && view.hand) {
      c += 1;
      // Every 7th turn: sit out and back in first, so views are also made mid-turn (turnMs from a later clock read).
      if (c % 7 === 0) {
        port.post({ t: 'W.CMD', cmd: { t: 'SIT', mode: 'out' } });
        port.post({ t: 'W.CMD', cmd: { t: 'SIT', mode: 'in' } });
      }
      port.post({ t: 'W.CMD', cmd: { t: 'ACT', handId: view.hand.handId, turnSeq: view.hand.turnSeq, action: { seat: 0, type: legal.check ? 'check' : 'call' } }, c });
    }
    if (view.me.canRefill) port.post({ t: 'W.CMD', cmd: { t: 'REFILL' } });
    if (view.room.phase === 'PAUSED') port.post({ t: 'W.CMD', cmd: { t: 'RESUME' } });
  });
  const config: TableConfig = tableConfig('practice', { seatCount: 6 });
  port.post({ t: 'W.INIT', config, host: HOST });
  for (let i = 0; i < 5; i += 1) port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot(`Bot${i + 1}`) } });
  port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 999 });
  for (let guard = 0; guard < 200_000 && (views.at(-1)?.room.handsPlayed ?? 0) < hands; guard += 1) {
    await vi.advanceTimersByTimeAsync(1000);
  }
  return { port, localTruth, botCaptures, views };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AC-10 MS-R0-5: Worker egress over 200 practice hands', () => {
  it('only whitelisted messages; local views hold only cards the host seat may see; no peer bytes, no BOT_REQ', async () => {
    vi.useFakeTimers();
    const { port, localTruth, views } = await runPractice(200, 'egress-200', undefined, fractionalClock());
    expect(views.at(-1)!.room.handsPlayed).toBeGreaterThanOrEqual(200);
    const msgs = port.captured.map((x) => x.msg);
    const types = new Set(msgs.map((m) => m.t));
    for (const t of types) expect(WORKER_OUTBOUND_TYPES).toContain(t);
    expect(msgs.filter((m) => m.t === 'W.BOT_REQ' || m.t === 'W.BOT_CANCEL')).toHaveLength(0);
    expect(msgs.filter((m) => m.t === 'W.OUT' && m.to !== 'local')).toHaveLength(0);
    expect(msgs.filter((m) => m.t === 'W.FATAL')).toHaveLength(0);

    let localViews = 0;
    let showdowns = 0;
    let foldWins = 0;
    let midTurnViews = 0;
    const turnsSeen = new Set<string>();
    for (const m of msgs) {
      if (m.t === 'W.OUT' && m.to === 'local') {
        const env: Envelope = m.env;
        // Self-check (R0-L14): everything the Worker emits passes the receiver's own check, on the production-like
        // fractional clock. A view the client's validateEnvelope rejects is dropped silently on screen.
        expect(() => validateEnvelope(structuredClone(env), 'to_guest'), `${env.t} s=${env.s}`).not.toThrow();
        if (env.t === 'H.VIEW' && env.b.view.me.legal !== null && env.b.view.hand !== null) {
          const turn = `${env.b.view.hand.handId}:${env.b.view.hand.turnSeq}`;
          if (turnsSeen.has(turn)) midTurnViews += 1; // a second view within the same turn of mine
          turnsSeen.add(turn);
          const ms = env.b.view.hand.turnMs!;
          expect(ms > 0 && ms <= 60000, `turnMs ${ms}`).toBe(true);
        }
        if (env.t === 'H.VIEW') {
          // `captured` keeps the posted object: a sent view IS its projection (superseded ones are never sent, AC-17).
          const truth = localTruth.get(env.b.view)!;
          localViews += 1;
          expect(collectCardLeaks(env, allowedFor(truth, 0))).toEqual([]);
          if (env.b.view.result) (env.b.view.result.showdown.length > 0 ? (showdowns += 1) : (foldWins += 1));
        } else {
          expect(collectCardLeaks(env, new Set())).toEqual([]);
        }
      } else if (m.t === 'W.ERROR' || m.t === 'W.FATAL') {
        expect(collectCardLeaks(m, new Set())).toEqual([]);
      }
    }
    expect(localViews).toBeGreaterThan(0);
    expect(localViews).toBeLessThanOrEqual(localTruth.size);
    expect(midTurnViews).toBeGreaterThan(50);
    expect(showdowns).toBeGreaterThan(0);
    expect(foldWins).toBeGreaterThan(0);
    // ACK for the correlated START and every ACT.
    expect(msgs.some((m) => m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.ACK' && m.env.b.c === 999)).toBe(true);
  }, 120_000);

  it('T-003 mutation: an injected projection that adds another seat\'s hole cards is never sent and reports E-PROJ-LEAK-BLOCKED', async () => {
    vi.useFakeTimers();
    const leaky = (t: TableState, v: Viewer): PlayerView => {
      const view = projectView(t, v);
      if (v.kind !== 'seat' || t.hand === null) return view;
      const other = t.hand.seats.find((p) => p.seat !== v.seat)!;
      return {
        ...view,
        seats: view.seats.map((s) =>
          s.seat === other.seat && s.occupant?.inHand ? { ...s, occupant: { ...s.occupant, inHand: { ...s.occupant.inHand, cards: [cardString(other.hole[0]), cardString(other.hole[1])] } } } : s,
        ),
      } as PlayerView;
    };
    const port = createInProcessHostPort({ rng: createSeededRng('mutation'), clock: { nowMs: () => Date.now() }, project: leaky });
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 3 }), host: HOST });
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('A') } });
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('B') } });
    port.post({ t: 'W.CMD', cmd: { t: 'START' } });
    await vi.advanceTimersByTimeAsync(10);
    const msgs = port.captured.map((x) => x.msg);
    const inHandViews = msgs.filter((m) => m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW' && m.env.b.view.hand !== null);
    expect(inHandViews).toHaveLength(0);
    expect(msgs.filter((m) => m.t === 'W.ERROR' && m.code === 'E-PROJ-LEAK-BLOCKED').length).toBeGreaterThanOrEqual(1);
  });
});

describe('AC-14 bot input built in the Worker from the bot\'s own seat view', () => {
  it('every BotInput = that bot\'s seat projection + legalActions + bot metrics; no other private cards; no W.BOT_REQ', async () => {
    vi.useFakeTimers();
    const { port, botCaptures } = await runPractice(20, 'bot-inputs');
    expect(botCaptures.length).toBeGreaterThan(50);
    const perHand = new Map<string, number>();
    for (const { input, truth } of botCaptures) {
      // The bot view is that seat's view with human names replaced by 'Seat N' (bot_names, R1-L4).
      const seatView = projectView(truth, { kind: 'seat', seat: input.seat });
      expect(input.view).toEqual({ ...seatView, seats: seatView.seats.map((x) => (x.occupant?.kind === 'human' ? { ...x, occupant: { ...x.occupant, name: `Seat ${x.seat + 1}` } } : x)) });
      expect(JSON.stringify(input)).not.toContain(HOST.nick);
      expect(input.legal).toEqual(legalActions(truth.hand!, input.seat));
      expect(input.metrics.basis).toBe('vs_random_hands');
      expect(input.metrics.equity.opponents).toBeGreaterThanOrEqual(1);
      expect(input).toMatchObject({ v: 1, style: 'balanced', lang: 'en', model: null, chatTail: [] });
      expect(input.name).toMatch(/^Bot\d$/);
      expect(collectCardLeaks(input, allowedFor(truth, input.seat))).toEqual([]);
      const key = `${truth.hand!.handId}:${input.seat}`;
      expect(input.myPriorThoughts).toHaveLength(perHand.get(key) ?? 0);
      perHand.set(key, (perHand.get(key) ?? 0) + 1);
    }
    expect(port.captured.some((x) => x.msg.t === 'W.BOT_REQ')).toBe(false);
  }, 60_000);
});

describe('W.INIT testSeed, W.CMD c, non-R0 messages', () => {
  async function firstHands(acceptTestSeed: boolean, testSeed: string): Promise<string[]> {
    const port = createInProcessHostPort({ acceptTestSeed, clock: { nowMs: () => Date.now() } });
    const holes: string[] = [];
    port.onMessage((raw) => {
      const m = raw as WorkerOutbound;
      if (m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW' && m.env.b.view.me.holeCards) holes.push(m.env.b.view.me.holeCards.join(''));
    });
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 }), host: HOST, testSeed });
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('A') } });
    port.post({ t: 'W.CMD', cmd: { t: 'START' } });
    await vi.advanceTimersByTimeAsync(5);
    port.terminate();
    return holes.slice(0, 1);
  }

  it('testSeed is honoured only when the build accepts it (VITE_E2E)', async () => {
    vi.useFakeTimers();
    expect(await firstHands(true, 'seed-1')).toEqual(await firstHands(true, 'seed-1'));
    const a = [await firstHands(false, 'seed-1'), await firstHands(false, 'seed-1'), await firstHands(false, 'seed-1')];
    expect(new Set(a.map((x) => x.join())).size).toBeGreaterThan(1);
  });

  it('W.CMD with c gets a local H.ACK or H.NACK; non-R0 inbound messages and junk produce W.ERROR only', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 }), host: HOST });
    port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 1 });
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('A') }, c: 2 });
    port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 3 });
    port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 4 });
    port.post({ t: 'W.PEER_IN', conn: 'x', env: {} });
    port.post({ t: 'W.CMD', cmd: 'nope' } as never);
    await vi.advanceTimersByTimeAsync(5);
    const acks = port.captured.flatMap((x) => (x.msg.t === 'W.OUT' && x.msg.to === 'local' && (x.msg.env.t === 'H.ACK' || x.msg.env.t === 'H.NACK') ? [x.msg.env.b] : []));
    expect(acks).toEqual([
      { c: 1, code: 'E-ROOM-START-MIN-PLAYERS' },
      { c: 2 },
      { c: 3 },
      { c: 4, code: 'E-ROOM-BAD-TRANSITION' },
    ]);
    const errors = port.captured.flatMap((x) => (x.msg.t === 'W.ERROR' ? [x.msg.code] : []));
    expect(errors).toEqual(expect.arrayContaining(['E-ROOM-START-MIN-PLAYERS', 'E-ROOM-BAD-TRANSITION', 'E-PROTO-MALFORMED']));
  });

  // R0 m3 (review repro f.tt): {t:'ACT'} without `action` used to throw a TypeError in the reducer -> W.FATAL.
  it('a malformed W.CMD is W.ERROR{E-PROTO-MALFORMED} and dropped; the Worker keeps running', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 }), host: HOST });
    const malformed: unknown[] = [
      { t: 'ACT' },
      { t: 'ACT', handId: 'h', turnSeq: 1, action: { type: 'fold' } },
      { t: 'ACT', handId: 'h', turnSeq: 1, action: { seat: 0, type: 'shove' } },
      { t: 'ADD_BOT', seat: null },
      { t: 'ADD_BOT', seat: null, bot: { ...ruleBot('A'), apiKey: 'x' } },
      { t: 'SIT', mode: 'away' },
      { t: 'CLOSE' },
      { t: 'START', extra: 1 },
      { t: 'NOPE' },
      JSON.parse('{"t":"REFILL","__proto__":{"x":1}}'),
    ];
    for (const cmd of malformed) port.post({ t: 'W.CMD', cmd, c: 5 } as never);
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('A') }, c: 6 });
    port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 7 });
    await vi.advanceTimersByTimeAsync(5);
    const msgs = port.captured.map((x) => x.msg);
    expect(msgs.filter((m) => m.t === 'W.FATAL')).toEqual([]);
    expect(msgs.filter((m) => m.t === 'W.ERROR' && m.code === 'E-PROTO-MALFORMED')).toHaveLength(malformed.length);
    const acks = msgs.flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' && (m.env.t === 'H.ACK' || m.env.t === 'H.NACK') ? [m.env.b] : []));
    // Each malformed command is still answered for its c, so the session's Promise<Ack> settles.
    expect(acks).toEqual([...malformed.map(() => ({ c: 5, code: 'E-PROTO-MALFORMED' })), { c: 6 }, { c: 7 }]);
    const last = msgs.findLast((m) => m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW');
    expect(last).toMatchObject({ env: { b: { view: { room: { phase: 'IN_HAND' } } } } });
    port.terminate();
  });

  it('an invalid W.INIT config is W.FATAL{E-ENG-INVALID-INIT} (friend room with no time limit)', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort();
    port.post({ t: 'W.INIT', config: tableConfig('friend', { turnSeconds: null }), host: HOST });
    await vi.advanceTimersByTimeAsync(1);
    expect(port.captured.map((x) => x.msg)).toEqual([{ t: 'W.FATAL', code: 'E-ENG-INVALID-INIT' }]);
  });
});

// R0-L12 (MS-R0-3 D1): one Worker per tab, reused across rooms. The old shell stopped for good on W.DISPOSE, so a
// second table had to spawn a new Worker — a script fetch, which fails offline.
describe('R0-L12 W.DISPOSE discards the room; the same Worker opens the next one', () => {
  const localMsgs = (port: InProcessHostPort, from = 0) => port.captured.slice(from).map((x) => x.msg);
  const openRoom = (port: InProcessHostPort, testSeed?: string) => {
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 }), host: HOST, ...(testSeed === undefined ? {} : { testSeed }) });
    port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('A') }, c: 1 });
    port.post({ t: 'W.CMD', cmd: { t: 'START' }, c: 2 });
  };
  const firstHole = (msgs: WorkerOutbound[]): string | undefined =>
    msgs.flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW' && m.env.b.view.me.holeCards ? [m.env.b.view.me.holeCards.join('')] : []))[0];

  it('mid-hand W.DISPOSE: exactly one W.DISPOSED, then silence (timers gone); the next W.INIT is a fresh room from s = 1', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
    openRoom(port);
    await vi.advanceTimersByTimeAsync(3000); // a hand is running: turn / bot / countdown timers are armed
    const roomOne = localMsgs(port).flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW' && m.env.b.view.hand ? [m.env.b.view.hand.handId] : []));
    expect(roomOne.length).toBeGreaterThan(0);
    const mark = port.captured.length;
    port.post({ t: 'W.DISPOSE' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(localMsgs(port, mark)).toEqual([{ t: 'W.DISPOSED' }]);

    const next = port.captured.length;
    openRoom(port);
    await vi.advanceTimersByTimeAsync(1);
    const msgs = localMsgs(port, next);
    expect(msgs.filter((m) => m.t === 'W.FATAL' || m.t === 'W.ERROR')).toEqual([]);
    const envs = msgs.flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' ? [m.env] : []));
    expect(envs[0]).toMatchObject({ t: 'H.VIEW', s: 1, b: { view: { room: { phase: 'WAITING', handsPlayed: 0 }, hand: null } } });
    expect(envs.filter((e) => e.t === 'H.ACK').map((e) => e.b)).toEqual([{ c: 1 }, { c: 2 }]);
    const view = envs.findLast((e) => e.t === 'H.VIEW');
    expect(view).toMatchObject({ b: { view: { room: { phase: 'IN_HAND' }, hand: { no: 1 } } } });
    if (view?.t === 'H.VIEW') expect(roomOne).not.toContain(view.b.view.hand!.handId);
    port.terminate();
  });

  it('W.DISPOSE is answered even with no room open (the main thread counts the pairs); W.INIT on an open room is still refused', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort({ clock: { nowMs: () => Date.now() } });
    port.post({ t: 'W.DISPOSE' });
    port.post({ t: 'W.DISPOSE' });
    await vi.advanceTimersByTimeAsync(1);
    expect(localMsgs(port)).toEqual([{ t: 'W.DISPOSED' }, { t: 'W.DISPOSED' }]);
    openRoom(port);
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 }), host: HOST });
    await vi.advanceTimersByTimeAsync(1);
    expect(localMsgs(port).filter((m) => m.t === 'W.ERROR').map((m) => (m.t === 'W.ERROR' ? m.code : null))).toEqual(['E-ROOM-BAD-TRANSITION']);
    port.terminate();
  });

  it('a testSeed belongs to its room: the same seed replays in a later room, the room after it is not seeded', async () => {
    vi.useFakeTimers();
    const worker = async () => {
      const port = createInProcessHostPort({ acceptTestSeed: true, clock: { nowMs: () => Date.now() } });
      const room = async (seed?: string): Promise<string | undefined> => {
        const from = port.captured.length;
        openRoom(port, seed);
        await vi.advanceTimersByTimeAsync(5);
        const hole = firstHole(localMsgs(port, from));
        port.post({ t: 'W.DISPOSE' });
        await vi.advanceTimersByTimeAsync(1);
        return hole;
      };
      const out = { seeded: await room('seed-1'), after: await room(), again: await room('seed-1') };
      port.terminate();
      return out;
    };
    const runs = [await worker(), await worker(), await worker()];
    for (const r of runs) expect([r.seeded, r.again]).toEqual([runs[0]!.seeded, runs[0]!.seeded]);
    // A room that kept the seeded rng would deal the same cards in every Worker (the seeded stream continued).
    expect(new Set(runs.map((r) => r.after)).size).toBeGreaterThan(1);
  });

  it('after W.FATAL the Worker is finished: W.DISPOSE gets no answer (the main thread terminates it instead)', async () => {
    vi.useFakeTimers();
    const port = createInProcessHostPort();
    port.post({ t: 'W.INIT', config: tableConfig('friend', { turnSeconds: null }), host: HOST });
    port.post({ t: 'W.DISPOSE' });
    await vi.advanceTimersByTimeAsync(1);
    expect(localMsgs(port)).toEqual([{ t: 'W.FATAL', code: 'E-ENG-INVALID-INIT' }]);
  });
});

describe('Worker processing time (ADR-0007: one input -> effects, projection, serialization; p95 <= 20 ms, 6 seats)', () => {
  it('p95 of per-input processing over a long practice session', () => {
    const due = new Map<string, { at: number; fire: () => void }>();
    let now = 0;
    const timers: TimerPort = {
      start: (id, ms, fire) => due.set(id, { at: now + ms, fire }),
      cancel: (id) => due.delete(id),
      cancelAll: () => due.clear(),
    };
    const durations: number[] = [];
    let pendingAct: { handId: string; turnSeq: number; check: boolean } | null = null;
    let pendingCmd: 'RESUME' | 'REFILL' | null = null;
    const shell = createShell({
      acceptTestSeed: false,
      timers,
      rng: createSeededRng('bench'),
      clock: { nowMs: () => now },
      post: (msg) => {
        if (msg.t === 'W.OUT' && msg.to === 'local' && msg.env.t === 'H.VIEW') {
          JSON.stringify(msg); // the structured clone a real postMessage would pay
          const v = msg.env.b.view;
          if (v.me.legal && v.hand) pendingAct = { handId: v.hand.handId, turnSeq: v.hand.turnSeq, check: v.me.legal.check };
          pendingCmd = v.me.canRefill ? 'REFILL' : v.room.phase === 'PAUSED' ? 'RESUME' : null;
        }
      },
    });
    const timed = (fn: () => void) => {
      const t0 = performance.now();
      fn();
      durations.push(performance.now() - t0);
    };
    timed(() => shell.handle({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 6 }), host: HOST }));
    for (let i = 0; i < 5; i += 1) timed(() => shell.handle({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot(`B${i}`) } }));
    timed(() => shell.handle({ t: 'W.CMD', cmd: { t: 'START' } }));
    for (let n = 0; n < 3000; n += 1) {
      if (pendingCmd) {
        const t: 'RESUME' | 'REFILL' = pendingCmd;
        pendingCmd = null;
        timed(() => shell.handle({ t: 'W.CMD', cmd: { t } }));
        continue;
      }
      if (pendingAct) {
        const a: { handId: string; turnSeq: number; check: boolean } = pendingAct;
        pendingAct = null;
        timed(() => shell.handle({ t: 'W.CMD', cmd: { t: 'ACT', handId: a.handId, turnSeq: a.turnSeq, action: { seat: 0, type: a.check ? 'check' : 'call' } } }));
        continue;
      }
      const next = [...due.entries()].sort((x, y) => x[1].at - y[1].at)[0];
      if (!next) break;
      due.delete(next[0]);
      now = next[1].at;
      timed(next[1].fire);
    }
    expect(durations.length).toBeGreaterThan(2000);
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.floor(durations.length * 0.95)]!;
    // Printed on every run for the impl-notes (Dev Agent Record evidence). The wall-clock bound is asserted only
    // with CHECKY_BENCH=1: on a loaded CI runner it measures the machine, not the Worker (R0 m1).
    const assertBench = import.meta.env.CHECKY_BENCH === '1';
    console.log(`[bench] worker per-input p95 = ${p95.toFixed(3)} ms over ${durations.length} inputs (max ${durations.at(-1)!.toFixed(3)} ms, assert ${assertBench ? 'on' : 'off'})`);
    if (assertBench) expect(p95).toBeLessThanOrEqual(20);
  }, 120_000);
});

// Story 3-1 AC-11 (SC2 · D6, W1-R5): rooms WITH LLM bots. Every Worker -> main message is captured; the only object
// part that may hold a card other than the viewer's own and the shown ones is W.BOT_REQ.input — and there only the
// asking LLM bot's own two cards (ADR-0003, D28). Rule bots never leave the Worker (no W.BOT_REQ for them). In an arena
// the bot cards on the main thread are those of the arena projection only.
describe('AC-11 LLM rooms: whitelisted egress, a bot request carries only that bot\'s cards', () => {
  /** The main thread's side of the bridge, played by the test: every W.BOT_REQ is answered at once (check/call). */
  function answerBots(port: InProcessHostPort, seen: { input: BotInput }[]): void {
    port.onMessage((raw) => {
      const m = raw as WorkerOutbound;
      if (m.t !== 'W.BOT_REQ') return;
      const input = m.input as BotInput;
      seen.push({ input });
      port.post({ t: 'W.BOT_RESULT', reqId: m.reqId, decision: { action: input.legal.check ? 'check' : 'call', amount: null, reason: 'mock', confidence: 0.5, chat: 'gl', source: 'llm', fallbackCode: null, usage: null }, code: null });
    });
  }

  // T-003 for the third-party exit (Michael SEC-R2-01, Thomas m-2): W.BOT_REQ.input goes on to an LLM provider and
  // cannot be called back, so line of defence 2 — verifyView in buildBotInput — gets its own mutation proof here (the
  // seat-viewer T-003 above never taints a bot view). Every bot view gets another seat's hole cards added, so with
  // verifyView in place no W.BOT_REQ may leave at all; each blocked turn is reported as E-PROJ-LEAK-BLOCKED and played
  // by the reducer's safe row (check when free, else fold), and the hands go on. Delete that verifyView line and this
  // test fails: every LLM turn then posts a W.BOT_REQ carrying a foreign card.
  it.each([
    { room: 'practice (me + 2 LLM bots)', config: tableConfig('practice', { seatCount: 3 }), host: HOST, llmSeats: [1, 2] },
    { room: 'arena (2 LLM + 1 rule bot)', config: arenaConfig([llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada')]), host: null, llmSeats: [0, 1] },
  ])('T-003 bot viewer, $room: a bot view with another seat\'s cards never leaves as W.BOT_REQ', async ({ config, host, llmSeats }) => {
    vi.useFakeTimers();
    const leaky = (t: TableState, v: Viewer): PlayerView => {
      const view = projectView(t, v);
      if (v.kind !== 'bot' || t.hand === null) return view;
      const other = t.hand.seats.find((p) => p.seat !== v.seat)!;
      const cards = [cardString(other.hole[0]), cardString(other.hole[1])];
      return {
        ...view,
        seats: view.seats.map((x) => (x.seat === other.seat && x.occupant?.inHand ? { ...x, occupant: { ...x.occupant, inHand: { ...x.occupant.inHand, cards } } } : x)),
      } as PlayerView;
    };
    const port = createInProcessHostPort({ rng: createSeededRng('t003-bot'), clock: { nowMs: () => Date.now() }, project: leaky });
    let hands = 0;
    let last: PlayerView | null = null;
    port.onMessage((raw) => {
      const m = raw as WorkerOutbound;
      // The main thread's bridge, played by the test: a request that did leave is answered like a model would.
      if (m.t === 'W.BOT_REQ') {
        const input = m.input as BotInput;
        port.post({ t: 'W.BOT_RESULT', reqId: m.reqId, decision: { action: input.legal.check ? 'check' : 'call', amount: null, reason: 'mock', confidence: 0.5, chat: null, source: 'llm', fallbackCode: null, usage: null }, code: null });
        return;
      }
      if (m.t !== 'W.OUT' || m.to !== 'local' || m.env.t !== 'H.VIEW') return;
      const v = m.env.b.view;
      last = v;
      hands = v.room.handsPlayed;
      if (v.me.legal && v.hand) port.post({ t: 'W.CMD', cmd: { t: 'ACT', handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 0, type: v.me.legal.check ? 'check' : 'call' } } });
      if (v.me.canRefill) port.post({ t: 'W.CMD', cmd: { t: 'REFILL' } });
    });
    port.post({ t: 'W.INIT', config, host });
    if (host !== null) {
      for (const bot of [llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' })]) port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot } });
      port.post({ t: 'W.CMD', cmd: { t: 'START' } });
    }
    const botActs: string[] = [];
    const seenActs = new Set<string>();
    for (let guard = 0; guard < 5_000 && hands < 5; guard += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      for (const a of (last as PlayerView | null)?.hand?.actions ?? []) {
        const key = `${(last as PlayerView | null)!.hand!.handId}:${a.i}`;
        if (llmSeats.includes(a.seat) && !seenActs.has(key)) botActs.push(a.type);
        seenActs.add(key);
      }
    }
    expect(hands).toBeGreaterThanOrEqual(5); // blocked turns never stall the room
    const msgs = port.captured.map((x) => x.msg as WorkerOutbound);
    const reqs = msgs.filter((m): m is Extract<WorkerOutbound, { t: 'W.BOT_REQ' }> => m.t === 'W.BOT_REQ');
    const foreign = reqs.filter((m) => {
      const input = m.input as BotInput;
      return input.view.seats.some((x) => x.seat !== input.seat && (x.occupant?.inHand?.cards ?? null) !== null);
    });
    expect(foreign).toHaveLength(0);
    expect(reqs).toHaveLength(0); // every bot view was tainted, so not one request may leave
    expect(msgs.filter((m) => m.t === 'W.ERROR' && m.code === 'E-PROJ-LEAK-BLOCKED').length).toBeGreaterThanOrEqual(llmSeats.length);
    // Played by the safe row, not by any model answer (blinds are posted by the engine).
    expect(botActs.filter((a) => a !== 'post_sb' && a !== 'post_bb').length).toBeGreaterThan(0);
    for (const a of botActs) expect(['post_sb', 'post_bb', 'check', 'fold']).toContain(a);
    port.terminate();
  }, 120_000);

  it('practice (me + 2 LLM + 2 rule bots, 20 hands): whitelisted types; W.BOT_REQ only for LLM seats, with only their own cards', async () => {
    vi.useFakeTimers();
    const botTruth = new Map<PlayerView, TableState>();
    const localTruth = new Map<PlayerView, TableState>();
    const port = createInProcessHostPort({
      rng: createSeededRng('llm-egress'),
      clock: { nowMs: () => Date.now() },
      project: (t, v) => {
        const view = projectView(t, v);
        if (v.kind === 'bot') botTruth.set(view, t);
        if (v.kind === 'seat') localTruth.set(view, t);
        return view;
      },
    });
    const seen: { input: BotInput }[] = [];
    answerBots(port, seen);
    let views = 0;
    port.onMessage((raw) => {
      const m = raw as WorkerOutbound;
      if (m.t !== 'W.OUT' || m.to !== 'local' || m.env.t !== 'H.VIEW') return;
      const v = m.env.b.view;
      views = v.room.handsPlayed;
      if (v.me.legal && v.hand) port.post({ t: 'W.CMD', cmd: { t: 'ACT', handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 0, type: v.me.legal.check ? 'check' : 'call' } } });
      if (v.me.canRefill) port.post({ t: 'W.CMD', cmd: { t: 'REFILL' } });
      if (v.room.phase === 'PAUSED') port.post({ t: 'W.CMD', cmd: { t: 'RESUME' } });
    });
    port.post({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 5 }), host: HOST });
    for (const bot of [llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada'), ruleBot('Rex')]) port.post({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot } });
    port.post({ t: 'W.CMD', cmd: { t: 'START' } });
    for (let guard = 0; guard < 20_000 && views < 20; guard += 1) await vi.advanceTimersByTimeAsync(1000);
    expect(views).toBeGreaterThanOrEqual(20);
    const msgs = port.captured.map((x) => x.msg);
    for (const t of new Set(msgs.map((m) => m.t))) expect(WORKER_OUTBOUND_TYPES).toContain(t);
    const reqs = msgs.filter((m): m is Extract<WorkerOutbound, { t: 'W.BOT_REQ' }> => m.t === 'W.BOT_REQ');
    expect(reqs.length).toBeGreaterThan(40);
    for (const m of reqs) {
      const input = m.input as BotInput;
      expect([1, 2]).toContain(input.seat); // LLM seats only; rule bots (3, 4) decide inside the Worker
      const truth = botTruth.get(input.view)!;
      expect(collectCardLeaks(m, allowedFor(truth, input.seat))).toEqual([]);
      expect(input.view.me.holeCards).toEqual(truth.hand!.seats.find((p) => p.seat === input.seat)!.hole.map(cardString));
    }
    for (const m of msgs) {
      if (m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW') expect(collectCardLeaks(m.env, allowedFor(localTruth.get(m.env.b.view)!, 0))).toEqual([]);
      else if (m.t === 'W.OUT') expect(m.to === 'local' ? collectCardLeaks(m.env, new Set()) : []).toEqual([]);
      else if (m.t !== 'W.BOT_REQ') expect(collectCardLeaks(m, new Set())).toEqual([]);
    }
    expect(msgs.filter((m) => m.t === 'W.OUT' && m.to !== 'local')).toHaveLength(0); // practice: no guest bytes
  }, 120_000);

  it('arena (2 LLM + 2 rule bots): local views are arena projections — bot cards only there; W.BOT_REQ inputs hold one bot\'s cards', async () => {
    vi.useFakeTimers();
    const arenaTruth = new Map<PlayerView, TableState>();
    const botTruth = new Map<PlayerView, TableState>();
    const port = createInProcessHostPort({
      rng: createSeededRng('arena-egress'),
      clock: { nowMs: () => Date.now() },
      project: (t, v) => {
        const view = projectView(t, v);
        if (v.kind === 'arena') arenaTruth.set(view, t);
        if (v.kind === 'bot') botTruth.set(view, t);
        return view;
      },
    });
    const seen: { input: BotInput }[] = [];
    answerBots(port, seen);
    port.post({ t: 'W.INIT', config: arenaConfig([llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada'), ruleBot('Rex')]), host: null });
    await vi.advanceTimersByTimeAsync(120_000);
    const msgs = port.captured.map((x) => x.msg);
    const views = msgs.filter((m) => m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.VIEW') as Extract<WorkerOutbound, { to: 'local' }>[];
    expect(views.length).toBeGreaterThan(20);
    for (const m of views) {
      const v = (m.env as Envelope<'H.VIEW'>).b.view;
      expect(v.me.role).toBe('spectator');
      const t = arenaTruth.get(v)!;
      const all = new Set([...(t.hand?.board ?? []), ...(t.hand?.seats.flatMap((p) => [...p.hole]) ?? [])].map(cardString));
      expect(collectCardLeaks(m.env, all)).toEqual([]);
    }
    expect(seen.length).toBeGreaterThan(5);
    for (const { input } of seen) expect([0, 1]).toContain(input.seat);
    for (const m of msgs.filter((x): x is Extract<WorkerOutbound, { t: 'W.BOT_REQ' }> => x.t === 'W.BOT_REQ')) {
      expect(collectCardLeaks(m, allowedFor(botTruth.get((m.input as BotInput).view)!, (m.input as BotInput).seat))).toEqual([]);
    }
    port.terminate();
  }, 120_000);
});
