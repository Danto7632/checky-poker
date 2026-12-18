// Rule-bot simulation driver (MS-R0-2; projection path since story 2-2 AC-15, lead R0 review 3.2 m5).
//
// `simulate` plays a real practice table: createTable + reduceTable (A-TBL-CREATE / A-TBL-REDUCE), the bots seated
// with ADD_BOT and dealt with START. Every bot input is built from projectView(table, {kind: 'bot', seat}) and
// checked by verifyView, the path the host Worker's bot bridge takes (frontend host/bot-bridge.ts buildBotInput,
// which analysis may not import), so the run sees exactly the view a bot gets in the product. The test plays the
// shell: a simulated clock, TIMER_START effects fed back as TIMER inputs in deadline order, and rule-bot decisions
// answered at once with BOT_DECISION, as the Worker does. Table rules apply as in the product: the button moves
// clockwise among dealable seats and a bot busted to 0 is refilled at hand end (D-P4).
//
// Legality is judged twice and never corrected here: `illegalReason` against the LegalActions in the bot's own
// view, and the engine through the table. The table plays every bot decision through nearestLegal (story 3-1,
// bot.io.v1 worker_rules) and logs only the corrected action, so the engine check is "no error effect, and the
// action-log entry the table wrote for that turn is the decision itself". Every miss is recorded with its hand
// number and seat (the test prints the seed), and the table plays on.
//
// `spotView` serves the fixed-spot tests (rule-bot shape, perf bench): reduceTable cannot reach a hand with chosen
// stacks and actions, so an engine-dealt HandState is placed in a practice TableState and the view still comes from
// projectView + verifyView. Only plain table data is written here, no visibility rule. The hand's seats are marked as
// dealt and as bots (`TableSeat.dealt`, `TableState.handBots`, story 3-1 R2-N1), as startHand would: projection gives a
// seat its part of the hand (cards, bets, in-hand state) only when its occupant was dealt into it, so without the flags
// the bot view has no hole cards and no opponents (computeMetrics: "no opponent left in the hand").
import type { HandState } from '@checky/engine';
import { projectView, verifyView } from '@checky/engine/projection';
import type {
  ActionLogEntry,
  BotSpec,
  BotStyle,
  ErrorCode,
  LegalActions,
  PlayerView,
  Street,
  TableConfig,
} from '@checky/engine/protocol';
import { createTable, reduceTable, type ReduceCtx, type TableInput, type TableState, type Viewer } from '@checky/engine/table';
import { CheckyError, createSeededRng, type Rng } from '@checky/engine/util';
import type { BotDecision, BotInput } from '../../src/bot/contract';
import { decideRuleBot } from '../../src/bot/rule-bot';
import { computeMetrics } from '../../src/metrics/metrics';

export const SB = 50;
export const BB = 100;
export const START = 10_000;

/**
 * Practice table config with the contract default literals (the engine never reads config itself). No turn limit
 * (practice turnSeconds null), so no human timer exists; the bot thinking delay only moves the simulated clock.
 */
export function practiceConfig(seatCount: number): TableConfig {
  return {
    kind: 'practice',
    transport: 'none',
    settings: { seatCount, sb: SB, bb: BB, startStack: START, turnSeconds: null, liveEquity: true, botChatter: true },
    lang: 'en',
    nextHandDelayMs: 5000,
    nextHandDelayWithRevealMs: 8000,
    maxTimeoutStrikes: 3,
    hostReconnectWaitMs: 30000,
    botThinkMs: [800, 1500],
    llmDecisionTimeoutMs: 10000,
    chatMaxLen: 200,
    chatPerSec: 1,
    botChatMaxLen: 120,
    thoughtMaxLen: 200,
    botChatTail: 10,
  };
}

const ruleBot = (style: BotStyle, seat: number): BotSpec => ({ engine: 'rule', style, provider: null, model: null, label: `Bot ${seat}` });

/** null when legal; otherwise why not. Mirrors the engine's LegalActions reading (backend.md 0.1). */
export function illegalReason(d: BotDecision, legal: LegalActions): string | null {
  const int = (x: number | null): x is number => x !== null && Number.isInteger(x);
  switch (d.action) {
    case 'fold':
      return legal.fold ? null : 'fold not allowed';
    case 'check':
      return legal.check ? null : 'check not allowed';
    case 'call':
      return legal.call !== null && (d.amount === null || d.amount === legal.call.to) ? null : 'call not allowed';
    case 'bet':
      return legal.bet !== null && int(d.amount) && d.amount >= legal.bet.min && d.amount <= legal.bet.max ? null : 'bet out of range';
    case 'raise':
      return legal.raise !== null && int(d.amount) && d.amount >= legal.raise.minTo && d.amount <= legal.raise.maxTo ? null : 'raise out of range';
    case 'allin': {
      // The engine needs `to` and takes exactly allIn.to; more than the call needs raising open (R4).
      const isCall = legal.call !== null && legal.allIn.to <= legal.call.to;
      return d.amount === legal.allIn.to && (legal.reopened || isCall) ? null : 'all-in not allowed';
    }
  }
}

/**
 * True when `e` is the decision as given, not the nearest legal action the table plays in its place.
 * The logged type can differ from the decision ('call' that spends the last chip is logged 'allin', an 'allin'
 * capped at the call is logged 'call'), so amounts are compared through `to`, the street total.
 */
function appliedAs(e: ActionLogEntry | undefined, seat: number, d: BotDecision, legal: LegalActions): boolean {
  if (e === undefined || e.seat !== seat || e.auto !== undefined) return false;
  switch (d.action) {
    case 'fold':
      return e.type === 'fold';
    case 'check':
      return e.type === 'check';
    case 'call':
      return e.type !== 'fold' && e.to === legal.call?.to;
    default:
      return e.type !== 'fold' && e.to === d.amount;
  }
}

/** The bot view of `seat` for an engine-dealt hand in progress (fixed spots), through projectView + verifyView. */
export function spotView(state: HandState, seat: number, seatCount = 6): PlayerView {
  const table: TableState = {
    ...createTable(practiceConfig(seatCount), null),
    phase: 'IN_HAND',
    seats: Array.from({ length: seatCount }, (_, s) => {
      const start = state.startStacks.find((x) => x.seat === s);
      if (start === undefined) return null;
      // Table seats keep the start-of-hand stack while a hand runs; projectView reads chips behind from the hand.
      return {
        seat: s,
        kind: 'bot' as const,
        rpk: null,
        nick: `Bot ${s}`,
        avatarSeed: s,
        isHost: false,
        status: 'ACTIVE' as const,
        stack: start.stack,
        strikes: 0,
        sitOutReason: null,
        connected: true,
        bot: ruleBot('balanced', s),
        dealt: true as const,
      };
    }),
    buttonSeat: state.buttonSeat,
    handNo: 1,
    hand: state,
    handBots: state.seats.map((p) => p.seat),
  };
  const viewer: Viewer = { kind: 'bot', seat };
  const view = projectView(table, viewer);
  verifyView(view, table, viewer);
  return view;
}

export interface DecisionRecord {
  /** HandView.no of the hand (1-based). */
  hand: number;
  seat: number;
  style: BotStyle;
  street: Street;
  /** The projected bot view the decision was made from. */
  view: PlayerView;
  decision: BotDecision;
  legal: LegalActions;
}

export interface Failure {
  hand: number;
  /** -1 when no bot turn is involved (a stalled table). */
  seat: number;
  reason: string;
  decision: BotDecision | null;
  legal: LegalActions | null;
}

export interface SimResult {
  /** Hands that reached COMPLETE (equals the requested count unless the table stalled). */
  hands: number;
  decisions: number;
  /** Bot views that passed verifyView (one per decision). */
  views: number;
  failures: Failure[];
  /** Per seat: hands dealt in, hands with a voluntary preflop call/bet/raise/allin. */
  dealt: number[];
  vpip: number[];
}

export interface SimOpts {
  seed: string;
  hands: number;
  /** One rule bot per seat, seat i gets styles[i] (2..6 seats). */
  styles: readonly BotStyle[];
  onDecision?: (r: DecisionRecord) => void;
  /** Replaces decideRuleBot; tests use it to prove that a refused decision is reported, not hidden. */
  decide?: (input: BotInput, rng: Rng) => BotDecision;
}

/**
 * Plays `hands` hands. `seed` drives the table (deal, first button, bot request ids and thinking delays) and,
 * through a second stream, every bot decision and Monte Carlo sample, so a run is reproducible from the seed alone.
 */
export function simulate(opts: SimOpts): SimResult {
  const seatCount = opts.styles.length;
  const botRng: Rng = createSeededRng(`${opts.seed}/bots`);
  const decide = opts.decide ?? decideRuleBot;
  let now = 0;
  const ctx: ReduceCtx = { rng: createSeededRng(`${opts.seed}/table`), clock: { nowMs: () => now } };
  const timers = new Map<string, number>();
  let table = createTable(practiceConfig(seatCount), null);

  const dealt = Array.from({ length: seatCount }, () => 0);
  const vpip = Array.from({ length: seatCount }, () => 0);
  const failures: Failure[] = [];
  let decisions = 0;
  let views = 0;
  let handId: string | null = null;
  let counted = 0;
  let voluntary = new Set<number>();
  // The decision waiting for its thinking timer; the table applies it when that timer fires (TableState.pendingBot).
  let waiting: { handId: string; seat: number; logAt: number; street: Street; decision: BotDecision; legal: LegalActions } | null = null;

  const fail = (seat: number, reason: string, decision: BotDecision | null = null, legal: LegalActions | null = null): void => {
    failures.push({ hand: table.handNo, seat, reason, decision, legal });
  };

  const answer = (reqId: string, seat: number): void => {
    const viewer: Viewer = { kind: 'bot', seat };
    const view = projectView(table, viewer);
    try {
      verifyView(view, table, viewer);
      views += 1;
    } catch (e) {
      fail(seat, e instanceof CheckyError ? e.code : String(e));
    }
    const spec = table.seats[seat]?.bot;
    const legal = view.me.legal;
    const hand = table.hand;
    if (legal === null || spec === null || spec === undefined || hand === null) {
      fail(seat, 'bot request without a bot on turn');
      input({ t: 'BOT_DECISION', reqId, decision: null, code: null });
      return;
    }
    const botInput: BotInput = {
      v: 1,
      seat,
      view,
      legal,
      metrics: computeMetrics(view, { precision: 'bot', rng: botRng }),
      style: spec.style,
      lang: table.config.lang,
      name: spec.label,
      model: null,
      chatTail: [],
      myPriorThoughts: [],
    };
    const decision = decide(botInput, botRng);
    decisions += 1;
    opts.onDecision?.({ hand: table.handNo, seat, style: spec.style, street: hand.street, view, decision, legal });
    const why = illegalReason(decision, legal);
    if (why !== null) fail(seat, why, decision, legal);
    waiting = { handId: hand.handId, seat, logAt: hand.actions.length, street: hand.street, decision, legal };
    input({ t: 'BOT_DECISION', reqId, decision: { action: decision.action, amount: decision.amount }, code: null });
  };

  function input(i: TableInput): void {
    const r = reduceTable(table, i, ctx);
    table = r.table;
    const asks: { reqId: string; seat: number }[] = [];
    const errors: ErrorCode[] = [];
    for (const e of r.effects) {
      if (e.t === 'TIMER_START') {
        timers.delete(e.id); // a restarted id moves to the back of the tie order
        timers.set(e.id, now + e.ms);
      } else if (e.t === 'TIMER_CANCEL') timers.delete(e.id);
      else if (e.t === 'ERROR') errors.push(e.code);
      else if (e.t === 'BOT_REQUEST') asks.push({ reqId: e.reqId, seat: e.seat });
    }
    const w = waiting;
    for (const code of errors) fail(w?.seat ?? -1, code, w?.decision ?? null, w?.legal ?? null);
    const hand = table.hand;
    // The first entry logged after the decision is that bot's turn: the table has applied (or replaced) it.
    if (w !== null && hand !== null && hand.handId === w.handId && hand.actions.length > w.logAt) {
      if (!appliedAs(hand.actions[w.logAt], w.seat, w.decision, w.legal)) fail(w.seat, 'the table did not apply the decision as given', w.decision, w.legal);
      else if (w.street === 'PREFLOP' && w.decision.action !== 'fold' && w.decision.action !== 'check') voluntary.add(w.seat);
      waiting = null;
    }
    if (table.handsPlayed > counted) {
      for (const s of voluntary) vpip[s]! += 1;
      counted = table.handsPlayed;
    }
    if (hand !== null && hand.handId !== handId) {
      handId = hand.handId;
      voluntary = new Set();
      for (const p of hand.seats) dealt[p.seat]! += 1;
    }
    for (const a of asks) answer(a.reqId, a.seat);
  }

  opts.styles.forEach((style, seat) => input({ t: 'HOST_CMD', cmd: { t: 'ADD_BOT', seat, bot: ruleBot(style, seat) } }));
  input({ t: 'HOST_CMD', cmd: { t: 'START' } });
  while (table.handsPlayed < opts.hands) {
    // Earliest deadline first; a tie keeps insertion order (the scan keeps the first minimum).
    let next: [string, number] | null = null;
    for (const t of timers) if (next === null || t[1] < next[1]) next = t;
    if (next === null) {
      fail(-1, `stalled in ${table.phase} with no timer`);
      break;
    }
    timers.delete(next[0]);
    now = next[1];
    input({ t: 'TIMER', id: next[0] });
  }
  return { hands: table.handsPlayed, decisions, views, failures, dealt, vpip };
}
