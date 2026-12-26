// The host Worker shell (ADR-0003, protocol.worker.v1): everything that runs inside the dealer Worker except the
// pure engine. worker.ts only wires this to `self`; tests drive it in-process (testing.ts).
//
// Per input: unseal hand+bot memory -> reduceTable -> execute effects (project, verify, post, timers, bots) -> seal.
// Inputs are queued and processed one at a time, so an effect that produces a new input (a rule-bot decision, a
// timer) never re-enters the reducer. One drain = the inputs processed in one go (one W.* message or one timer, and
// whatever they queue); views are coalesced per drain (view_coalescing, R1-L2): each recipient gets only the last
// H.VIEW projected for it in the drain, and a pending view is sent before any other message to that recipient, so the
// order inside an input (effect_order) and "H.CLOSED after the last view" still hold. There is no time window.
//
// Bots (bot.io.v1, story 3-1): a rule bot decides here. An LLM bot's BotInput goes out as W.BOT_REQ with a DV9
// deadline timer; the W.BOT_RESULT of a request this room is still waiting for becomes the decision (checked first),
// any other reqId is dropped (R0-L12 ①). At the deadline the Worker posts W.BOT_CANCEL and the rule bot plays with
// fallbackCode E-LLM-TIMEOUT; an error code from the decider gets the rule bot at once with that code. A request
// whose turn went away (close now, void, isolation) is cancelled at once. The main thread never times anything.
//
// One Worker serves many rooms in a tab (lead review 2, R0-L12): W.DISPOSE discards the room — table, sealed
// state, queue, timers, peers, the seeded test rng — and answers W.DISPOSED once; the next W.INIT opens a new room
// in the same Worker, so a new table needs no script fetch (offline practice). Only W.FATAL ends the Worker.
//
// Egress whitelist — the ONLY messages this shell posts (asserted by the capture test):
//   W.OUT {to:'local', env}        this device's viewer (host seat / practice / arena spectator), an object
//   W.OUT {to:[conn], bytes}       a guest's envelope as opaque UTF-8 bytes, transferred — made by emitToPeer only
//   W.BOT_REQ / W.BOT_CANCEL       LLM bots only: that bot's own BotInput (its two cards — ADR-0003 allows it, D28)
//   W.FATAL {code}                 the Worker cannot continue
//   W.ERROR {code}                 non-fatal; the main thread shows E-ENG-INVARIANT as an alert, logs the rest
//   W.DISPOSED {}                  the room of the matching W.DISPOSE is gone; everything after it is the next room
// Worker code never calls debugLog: a Worker has its own module instance, so its ring buffer would never reach
// the diagnostics copy (T2-009). Codes travel to the main thread as W.ERROR instead.
//
// Friend rooms (story 2-1): guest envelopes arrive as W.PEER_IN{conn, env: unknown} and are validated here
// (validateEnvelope 'to_host' — the trust boundary is the Worker, not the main thread); W.PEER_GONE / W.ONLINE
// become reducer inputs. Who a conn sees comes from the table (conns), so the room state is the only record of it.
// Every 1,000 ms each admitted conn gets H.HB{vs} (only the Worker knows vs, the s of its last H.VIEW).
// Arena (arena_start, PH-21): the first hand is dealt right after W.INIT; W.VISIBILITY becomes the VISIBILITY input.
import type { BotInput } from '@checky/analysis';
import type { HandState } from '@checky/engine';
import { projectView, verifyView } from '@checky/engine/projection';
import {
  MAX_ENVELOPE_BYTES,
  encodeEnvelope,
  envelope,
  isHostCommand,
  validateEnvelope,
  type Envelope,
  type ErrorCode,
  type HostIdentity,
  type PlayerView,
  type TableConfig,
  type WorkerOutbound,
} from '@checky/engine/protocol';
import { createTable, reduceTable, viewerOfConn, type BotMemory, type Clock, type Effect, type TableBotDecision, type TableInput, type TableState, type Viewer } from '@checky/engine/table';
import { defaults } from '@/config';
import { CheckyError, createSeededRng, type Rng } from '@checky/engine/util';
import { buildBotInput, decideInWorker, defaultBrain, parseLlmAnswer, resultCode, toMetricsLite, type BotBrain, type Project } from './bot-bridge';
import { createCryptoRng, randomBytes as cryptoRandomBytes } from './crypto-rng';
import { createSealer } from './seal';
import { createTimers, type TimerPort } from './timers';

export type Post = (msg: WorkerOutbound, transfer?: Transferable[]) => void;

export interface ShellOptions {
  post: Post;
  /** flags.E2E: only E2E builds honour W.INIT.testSeed (R10, api.config.v1 e2e_hooks). */
  acceptTestSeed: boolean;
  timers?: TimerPort;
  clock?: Clock;
  randomBytes?: (n: number) => Uint8Array;
  /** Test seam for a deterministic run without testSeed. */
  rng?: Rng;
  /** Test seam (T-003 mutation test). Production always uses projectView. */
  project?: Project;
  brain?: BotBrain;
}

export interface Shell {
  handle(msg: unknown): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Shell-owned timer id; reducer timer ids never start with 'shell:'. */
const HB_TIMER = 'shell:hb';

/** Codes that mean "this one message must not go out" rather than "the Worker is broken". */
const EXIT_BLOCKS: readonly ErrorCode[] = ['E-PROJ-LEAK-BLOCKED', 'E-PROJ-ARENA-DENIED'];

// ---------------------------------------------------------------------------------------------------------------
// The participant exit (D29, T-001, T2-007, T2-012)
// ---------------------------------------------------------------------------------------------------------------
export interface PeerExitOptions {
  post: Post;
  project: Project;
  table(): TableState | null;
  viewerOf(conn: string): Viewer | null;
  onError(code: ErrorCode): void;
}

/**
 * What may be sent to a guest. A view is {t:'H.VIEW'} — the exit projects it for that guest now — or a view the exit
 * already projected and verified for that guest (`projectFor`), held back by the shell's per-drain coalescing.
 */
export type PeerMessage = Exclude<Envelope, { t: 'H.VIEW' }> | { t: 'H.VIEW'; view?: PlayerView };

export interface PeerExit {
  /**
   * The ONLY way guest-bound data leaves the Worker: (for H.VIEW) projectView for that connection's viewer ->
   * verifyView -> encodeEnvelope -> an exact-length ArrayBuffer posted as W.OUT{to:[conn], bytes} with transfer.
   * One encoding and one W.OUT per connection, because Envelope.s is per connection (T2-007).
   */
  emitToPeer(conn: string, msg: PeerMessage): void;
  /** projectView -> verifyView for that conn's viewer now; null when it has none or the view was blocked (reported). */
  projectFor(conn: string): PlayerView | null;
  /** s of the last H.VIEW sent to `conn` (H.HB.vs). */
  lastViewSeq(conn: string): number;
  /** The next message to `conn` is s = 1 (H.WELCOME / H.REJECT — sequence_reset, T-007, T2-011). */
  reset(conn: string): void;
  /** Forget `conn` entirely (W.PEER_GONE). */
  forget(conn: string): void;
}

export function createPeerExit(o: PeerExitOptions): PeerExit {
  const seq = new Map<string, number>();
  const lastView = new Map<string, number>();
  const projectFor = (conn: string): PlayerView | null => {
    const table = o.table();
    const viewer = o.viewerOf(conn);
    if (table === null || viewer === null) return null;
    try {
      const view = o.project(table, viewer);
      verifyView(view, table, viewer);
      return view;
    } catch (e) {
      if (e instanceof CheckyError && EXIT_BLOCKS.includes(e.code)) {
        o.onError(e.code);
        return null;
      }
      throw e;
    }
  };
  return {
    projectFor,
    emitToPeer(conn, msg) {
      let out: Envelope;
      if (msg.t === 'H.VIEW') {
        const view = msg.view ?? projectFor(conn);
        if (view === null) return;
        out = envelope('H.VIEW', 0, { view });
      } else {
        out = msg;
      }
      const s = (seq.get(conn) ?? 0) + 1;
      const u8 = encodeEnvelope({ ...out, s } as Envelope);
      if (u8.byteLength > MAX_ENVELOPE_BYTES) {
        // Sender-side limit (T2-012): not sent, s not consumed, so H.HB.vs never points at a missing view.
        o.onError('E-PROTO-TOO-LARGE');
        return;
      }
      seq.set(conn, s);
      // Transfer needs a buffer of exactly the message length; copy only when the view does not own it whole.
      const bytes = u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : new Uint8Array(u8).buffer;
      o.post({ t: 'W.OUT', to: [conn], bytes }, [bytes]);
      if (out.t === 'H.VIEW') lastView.set(conn, s);
    },
    lastViewSeq: (conn) => lastView.get(conn) ?? 0,
    reset(conn) {
      seq.set(conn, 0);
      lastView.delete(conn);
    },
    forget(conn) {
      seq.delete(conn);
      lastView.delete(conn);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The shell
// ---------------------------------------------------------------------------------------------------------------
interface Sealed {
  hand: HandState | null;
  bots: BotMemory;
}

/** The sealed copy of the table between inputs holds no bot memory (D16); this is what it carries instead. */
const NO_BOTS: BotMemory = Object.freeze({ seats: Object.freeze({}), reveals: null }) as BotMemory;

/** An LLM request this room sent (W.BOT_REQ) and is still waiting for: its input feeds the rule bot if needed. */
interface LlmRequest {
  input: BotInput;
}
const llmTimerId = (reqId: string): string => `shell:llm:${reqId}`;

export function createShell(opts: ShellOptions): Shell {
  const post = opts.post;
  const timers = opts.timers ?? createTimers();
  const clock: Clock = opts.clock ?? { nowMs: () => performance.now() };
  const project: Project = opts.project ?? projectView;
  const brain = opts.brain ?? defaultBrain;
  const newSealer = () => createSealer(opts.randomBytes ?? cryptoRandomBytes);
  // A W.INIT testSeed replaces rng for its room only; every new room starts from this (crypto, or the test seam).
  const roomRng = (): Rng => opts.rng ?? createCryptoRng();
  // Who a conn sees is the table's record (conns); views are projected only while `current` is plain.
  const newExit = () =>
    createPeerExit({
      post,
      project,
      table: () => current,
      viewerOf: (conn) => (current === null ? null : viewerOfConn(current, conn)),
      onError: (code) => post({ t: 'W.ERROR', code }),
    });
  /** Admitted, not kicked: who gets views, 'all' messages and heartbeats. */
  const peersOf = (t: TableState): string[] => Object.keys(t.conns).filter((conn) => viewerOfConn(t, conn) !== null);

  // Room state: everything below is reset by resetRoom() (W.DISPOSE) and set again by the next W.INIT.
  let sealer = newSealer();
  let rng: Rng = roomRng();
  let table: TableState | null = null; // hand null and bots empty here; the real ones are sealed
  let sealed: Uint8Array | null = null;
  let current: TableState | null = null; // plain, only while one input is processed
  let localSeq = 0;
  let exit = newExit();
  const queue: TableInput[] = [];
  // reqId -> the LLM request out (R0-L12: this room's ids only). Its BotInput stays plain until the answer, the DV9
  // deadline, a cancel (cancelStaleLlm) or resetRoom: the one unsealed private value between inputs (seal.ts, D28).
  const llm = new Map<string, LlmRequest>();
  // view_coalescing: the views projected in this drain and not sent yet — the last one per recipient.
  let unsentLocal: PlayerView | null = null;
  const unsentPeers = new Map<string, PlayerView>();
  // Worker state, not reset per room: the queue loop guard, and `stopped` — set by W.FATAL only (a fatal Worker is
  // terminated by the main thread, never reused).
  let draining = false;
  let stopped = false;
  let handedOver = false; // a HANDOVER effect ran in this drain: the room ends after its views are flushed

  // A friend-room host without a seat watches (conn null = this device; the big-screen room, or after standing up).
  const localViewer = (t: TableState): Viewer | null =>
    t.hostSeat !== null
      ? { kind: 'seat', seat: t.hostSeat }
      : t.config.kind === 'arena'
        ? { kind: 'arena' }
        : t.config.kind === 'friend'
          ? { kind: 'watcher', conn: null }
          : null;

  const postLocal = (env: Envelope): void => {
    localSeq += 1;
    post({ t: 'W.OUT', to: 'local', env: { ...env, s: localSeq } as Envelope });
  };

  /** This device's view of `t`, projected and verified; null when there is no local viewer or it was blocked. */
  function localView(t: TableState): PlayerView | null {
    const viewer = localViewer(t);
    if (viewer === null) return null;
    try {
      const view = project(t, viewer);
      verifyView(view, t, viewer);
      return view;
    } catch (e) {
      if (e instanceof CheckyError && EXIT_BLOCKS.includes(e.code)) {
        post({ t: 'W.ERROR', code: e.code });
        return null;
      }
      throw e;
    }
  }

  // ---- view_coalescing (R1-L2): pending views go out before anything else to the same recipient, or at drain end ----
  // ponytail: coalescing is per drain only — no 16 ms window across inputs (ADR-0007; cross-input bursts measured at
  // 0.1-0.2 %, friend-bench); add the window if a 6-player Worker p95 > 20 ms is measured (friend-bench, CHECKY_BENCH=1).
  function flushLocal(): void {
    if (unsentLocal === null) return;
    const view = unsentLocal;
    unsentLocal = null;
    postLocal(envelope('H.VIEW', 0, { view }));
  }
  function flushPeer(conn: string): void {
    const view = unsentPeers.get(conn);
    if (view === undefined) return;
    unsentPeers.delete(conn);
    exit.emitToPeer(conn, { t: 'H.VIEW', view });
  }
  /** Drain end: guests first, then this device (the same order as an 'all' message). */
  function flushAll(): void {
    for (const conn of [...unsentPeers.keys()]) flushPeer(conn);
    flushLocal();
  }
  function queueViews(t: TableState): void {
    const mine = localView(t);
    if (mine !== null) unsentLocal = mine;
    for (const conn of peersOf(t)) {
      const view = exit.projectFor(conn);
      if (view !== null) unsentPeers.set(conn, view);
    }
  }

  function route(t: TableState, send: Effect & { t: 'SEND' }): void {
    const { to, env } = send;
    // The reducer never SENDs H.VIEW (views go through SEND_VIEWS); anything else is routed as is.
    if (env.t === 'H.VIEW') return;
    if (to === 'local') {
      flushLocal();
      postLocal(env);
      return;
    }
    if (to === 'all') {
      // Guests first, then this device: the host client gives the Worker back on its local H.CLOSED, and a
      // W.DISPOSE drops everything after it — so the guests' H.CLOSED bytes must already be out (story AC-20 ①).
      for (const conn of peersOf(t)) {
        flushPeer(conn);
        exit.emitToPeer(conn, env);
      }
      flushLocal();
      postLocal(env);
      return;
    }
    for (const conn of Array.isArray(to) ? to : [to]) {
      flushPeer(conn); // in the old count: before H.WELCOME / H.REJECT restart it
      if (env.t === 'H.WELCOME' || env.t === 'H.REJECT') exit.reset(conn);
      exit.emitToPeer(conn, env);
    }
  }

  /** H.HB to every admitted conn, between inputs (never during a step: `table` is the sealed copy, no hand). */
  function heartbeat(): void {
    if (table === null || stopped) return;
    for (const conn of peersOf(table)) {
      flushPeer(conn); // nothing is pending between drains; kept so the rule holds for every non-view message
      exit.emitToPeer(conn, envelope('H.HB', 0, { vs: exit.lastViewSeq(conn) }));
    }
    timers.start(HB_TIMER, defaults.heartbeatMs, heartbeat);
  }

  // ---- bots ----------------------------------------------------------------------------------------------------
  /** The rule bot's decision for a request, as a queued BOT_DECISION (a failure reports E-ACT-ILLEGAL). */
  function ruleDecision(reqId: string, input: BotInput | null, fallbackCode: ErrorCode | null): void {
    const decision = input === null ? null : decideInWorker(input, brain, rng, fallbackCode);
    if (input !== null && decision === null) post({ t: 'W.ERROR', code: 'E-ACT-ILLEGAL' });
    queue.push({ t: 'BOT_DECISION', reqId, decision, code: null });
  }

  function onBotRequest(t: TableState, reqId: string, seat: number, deadlineMs: number): void {
    let input: BotInput | null = null;
    try {
      input = buildBotInput(t, seat, project, brain, rng);
    } catch (e) {
      if (!(e instanceof CheckyError && EXIT_BLOCKS.includes(e.code))) throw e;
      post({ t: 'W.ERROR', code: e.code });
    }
    if (input !== null && t.seats[seat]?.bot?.engine === 'llm') {
      // Only an LLM bot's input leaves the Worker; the deadline is the Worker's, never the main thread's (DV9).
      llm.set(reqId, { input });
      post({ t: 'W.BOT_REQ', reqId, input, deadlineMs });
      timers.start(llmTimerId(reqId), deadlineMs, () => onLlmDeadline(reqId));
      return;
    }
    ruleDecision(reqId, input, null);
  }

  function onLlmDeadline(reqId: string): void {
    const req = llm.get(reqId);
    if (req === undefined || stopped) return;
    llm.delete(reqId);
    post({ t: 'W.BOT_CANCEL', reqId });
    ruleDecision(reqId, req.input, 'E-LLM-TIMEOUT');
    drain();
  }

  /**
   * W.BOT_RESULT{reqId, decision, code}. Only a request this room is waiting for (R0-L12 ①). code = the decider's
   * error -> the rule bot at once with that code; decision null and code null = no decider on this device (D-P11) -> the
   * rule bot as itself; a decision that fails the check -> the rule bot with E-LLM-PARSE.
   */
  function botResult(msg: Record<string, unknown>): void {
    const reqId = msg.reqId;
    if (typeof reqId !== 'string') {
      post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' }); // not a result at all
      return;
    }
    const code = resultCode(msg.code);
    const req = llm.get(reqId);
    if (req === undefined) {
      post({ t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' }); // late, repeated, replaced or another room's: silent
      return;
    }
    llm.delete(reqId);
    timers.cancel(llmTimerId(reqId));
    if (code === undefined) {
      post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
      ruleDecision(reqId, req.input, 'E-LLM-PARSE');
    } else if (code !== null) {
      ruleDecision(reqId, req.input, code);
    } else if (msg.decision === null) {
      ruleDecision(reqId, req.input, null);
    } else {
      const answer = parseLlmAnswer(msg.decision);
      if (answer === null) {
        ruleDecision(reqId, req.input, 'E-LLM-PARSE');
      } else {
        const decision: TableBotDecision = {
          action: answer.action,
          amount: answer.amount,
          thought: answer.reason,
          chat: answer.chat,
          metrics: toMetricsLite(req.input.metrics),
          fallbackCode: null,
        };
        queue.push({ t: 'BOT_DECISION', reqId, decision, code: null });
      }
    }
    drain();
  }

  /** An LLM request whose turn the table no longer waits for (close now, void, isolation): cancelled at once. */
  function cancelStaleLlm(t: TableState): void {
    for (const reqId of [...llm.keys()]) {
      if (t.pendingBot?.reqId === reqId && !t.pendingBot.arrived) continue;
      llm.delete(reqId);
      timers.cancel(llmTimerId(reqId));
      post({ t: 'W.BOT_CANCEL', reqId });
    }
  }

  function execute(t: TableState, effects: Effect[]): void {
    for (const e of effects) {
      switch (e.t) {
        case 'SEND_VIEWS':
          queueViews(t);
          break;
        case 'SEND':
          route(t, e);
          break;
        case 'TIMER_START':
          timers.start(e.id, e.ms, () => enqueue({ t: 'TIMER', id: e.id }));
          break;
        case 'TIMER_CANCEL':
          timers.cancel(e.id);
          break;
        case 'BOT_REQUEST':
          onBotRequest(t, e.reqId, e.seat, e.deadlineMs);
          break;
        case 'ERROR':
          post({ t: 'W.ERROR', code: e.code });
          break;
        case 'HANDOVER':
          // The room without cards goes to the main thread, which adds the signing key (never known here). This
          // room ends after the views of this drain: the new host goes on from `state`, or, when it never answers,
          // the main thread opens the room here again from the same `state` (W.INIT with config.resume).
          post({ t: 'W.HANDOVER', conn: e.conn, state: e.state });
          handedOver = true;
          break;
        case 'CLOSE_TRANSPORT':
          // Nothing to post: the room's H.CLOSED (to all, guests first) already told the main thread, which leaves
          // the transport after relaying it. Practice and arena have no transport.
          break;
      }
    }
  }

  function step(input: TableInput): void {
    if (table === null) return;
    const open = sealed === null ? { hand: null, bots: NO_BOTS } : (sealer.unseal(sealed) as Sealed);
    const plain: TableState = { ...table, hand: open.hand, bots: open.bots };
    const r = reduceTable(plain, input, { rng, clock });
    current = r.table;
    try {
      execute(current, r.effects);
      cancelStaleLlm(current);
    } finally {
      const next = current;
      sealed = next.hand === null ? null : sealer.seal({ hand: next.hand, bots: next.bots } satisfies Sealed, next.hand.handId);
      table = { ...next, hand: null, bots: NO_BOTS };
      current = null;
    }
  }

  /** Process the queue to the end (one drain), then send the views it left pending. */
  function drain(): void {
    if (draining || stopped) return;
    draining = true;
    try {
      while (queue.length > 0 && !stopped && !handedOver) step(queue.shift()!);
      if (!stopped) flushAll();
      if (handedOver) {
        handedOver = false;
        resetRoom(); // no timer of the handed-over room may deal here meanwhile
      }
    } catch {
      // An exception here is a bug with unknown state: the room cannot continue (E-WORKER-CRASH path).
      // No details are attached — they could contain state.
      fatal('E-WORKER-CRASH');
    } finally {
      draining = false;
    }
  }

  function enqueue(input: TableInput): void {
    if (stopped) return;
    queue.push(input);
    drain();
  }

  function fatal(code: ErrorCode): void {
    post({ t: 'W.FATAL', code });
    stopped = true;
    resetRoom();
  }

  /** Forget the room completely: a late timer, sealed hand, pad, seeded rng or peer sequence must not reach the next. */
  function resetRoom(): void {
    timers.cancelAll();
    queue.length = 0;
    table = null;
    sealed = null;
    current = null;
    llm.clear(); // the main thread aborts its decide() calls when it gives the lease back (session bridge)
    unsentLocal = null;
    unsentPeers.clear();
    localSeq = 0; // the next room's client store starts from s = 1, as with a fresh Worker
    sealer = newSealer();
    rng = roomRng();
    exit = newExit(); // per-conn sequences go with the room (the table's conns are already gone)
  }

  function init(msg: Record<string, unknown>): void {
    if (table !== null) {
      post({ t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' });
      return;
    }
    if (opts.acceptTestSeed && typeof msg.testSeed === 'string' && msg.testSeed !== '') rng = createSeededRng(msg.testSeed);
    try {
      table = createTable(msg.config as TableConfig, (msg.host ?? null) as HostIdentity | null);
    } catch (e) {
      fatal(e instanceof CheckyError ? e.code : 'E-ENG-INVALID-INIT');
      return;
    }
    const first = localView(table);
    if (first !== null) postLocal(envelope('H.VIEW', 0, { view: first }));
    if (table.config.kind === 'friend') timers.start(HB_TIMER, defaults.heartbeatMs, heartbeat);
    // arena_start (PH-21): no START command from the spectator — the room deals as soon as it exists.
    if (table.config.kind === 'arena') enqueue({ t: 'HOST_CMD', cmd: { t: 'START' } });
  }

  /** W.PEER_IN: the trust boundary for guest envelopes (trust_rules[3]). G.PROBE is answered on the main thread. */
  function peerIn(msg: Record<string, unknown>): void {
    if (typeof msg.conn !== 'string') {
      post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
      return;
    }
    let env: Envelope;
    try {
      env = validateEnvelope(msg.env, 'to_host');
    } catch (e) {
      post({ t: 'W.ERROR', code: e instanceof CheckyError ? e.code : 'E-PROTO-MALFORMED' });
      return;
    }
    if (env.t === 'G.PROBE') return; // never forwarded by the main thread; nothing for the room to do
    enqueue(env.t === 'G.HELLO' ? { t: 'PEER_HELLO', conn: msg.conn, hello: env.b } : { t: 'PEER_MSG', conn: msg.conn, env });
  }

  return {
    handle(msg) {
      if (stopped) return;
      if (!isObj(msg) || typeof msg.t !== 'string') {
        post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
        return;
      }
      switch (msg.t) {
        case 'W.INIT':
          init(msg);
          return;
        case 'W.CMD': {
          // A malformed command is dropped here: inside the reducer it could throw a TypeError, which the queue
          // treats as an unknown-state bug (W.FATAL E-WORKER-CRASH) and the room would end (R0 m3).
          const cmd = msg.cmd;
          if (!isHostCommand(cmd)) {
            post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
            // A W.CMD with c is always answered (protocol.worker.v1), or the caller's Promise<Ack> never settles.
            if (Number.isInteger(msg.c)) {
              flushLocal();
              postLocal(envelope('H.NACK', 0, { c: msg.c as number, code: 'E-PROTO-MALFORMED' }));
            }
            return;
          }
          enqueue(Number.isInteger(msg.c) ? { t: 'HOST_CMD', cmd, c: msg.c as number } : { t: 'HOST_CMD', cmd });
          return;
        }
        case 'W.DISPOSE':
          // Always answered, even with no room open: the main thread counts W.DISPOSE against W.DISPOSED to find
          // the boundary between the old room's late messages and the next room (FIFO in both directions).
          resetRoom();
          post({ t: 'W.DISPOSED' });
          return;
        case 'W.PEER_IN':
          peerIn(msg);
          return;
        case 'W.PEER_GONE':
          if (typeof msg.conn !== 'string') {
            post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
            return;
          }
          exit.forget(msg.conn); // its sequence restarts with the next H.WELCOME anyway (sequence_reset)
          enqueue({ t: 'PEER_GONE', conn: msg.conn });
          return;
        case 'W.ONLINE':
          if (typeof msg.online !== 'boolean') {
            post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
            return;
          }
          enqueue({ t: 'ONLINE', online: msg.online });
          return;
        case 'W.BOT_RESULT':
          if (table === null) {
            post({ t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' });
            return;
          }
          botResult(msg);
          return;
        case 'W.VISIBILITY':
          if (typeof msg.hidden !== 'boolean') {
            post({ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' });
            return;
          }
          enqueue({ t: 'VISIBILITY', hidden: msg.hidden }); // the reducer drops it outside the arena
          return;
        default:
          // W.TICK (reserved — off until the lead approves it, PH-07) and anything unknown.
          post({ t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' });
      }
    },
  };
}
