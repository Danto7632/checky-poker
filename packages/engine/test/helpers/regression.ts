// Test helper (story 4-1 AC-7/AC-11 and the storage import/export tests): about 100 real hand records made by the
// production path — table reducer -> projectView -> RecordBuilder, nothing hand-written — with the variety the
// regression asks for: practice, friend (host's and a guest's device), arena (every bot's cards), side pots of three
// levels, returned chips, split pots, showdowns, bot reveals with LLM thoughts + MetricsLite and bot chat, and the two
// R2-N1 shapes (a spectator record of a guest seated between hands; a bot removed mid-hand, filled from its reveal).
//
// Players and bots play a seeded random, often aggressive policy so all-ins with different stacks happen. Each record
// comes with `seen`: every card the recording viewer was shown in that hand (the allowed set for collectCardLeaks).
// Deterministic for a seed. storage tests import it by relative path (storage may not import table/projection).
//
// boundaryRecords (story 4-1 fix, Thomas R3 M-1) is the same production path with every text field at its
// RECORD_LIMITS cap, and every view and chat line checked by the protocol validator first — the values a real device
// can store, for the "an export of what the app recorded always imports" regression.
import { legalActions } from '../../src/hand/legal';
import type { PlayerView } from '../../src/projection/brand';
import { projectView } from '../../src/projection/project';
import { envelope } from '../../src/protocol/envelope';
import { validateEnvelope } from '../../src/protocol/validate';
import { createRecordBuilder, type RecordBuilder } from '../../src/record/builder';
import { RECORD_LIMITS } from '../../src/record/limits';
import type { HandRecordV1 } from '../../src/record/types';
import type { LegalActions, MetricsLite, RecordMode } from '../../src/protocol/view-types';
import type { TableBotDecision, Viewer } from '../../src/table/state';
import { createSeededRng, randomInt, type Rng } from '../../src/util/rng';
import { cardsInFields } from './card-leak';
import { Friend } from './friend';
import { Harness, arenaConfig, llmBot, ruleBot, tableConfig } from './table';

export interface RegressionRecord {
  rec: HandRecordV1;
  /** Cards the recording viewer was shown during that hand. */
  seen: Set<string>;
  /** Which scenario made it (for coverage assertions). */
  source: 'practice' | 'friend-host' | 'friend-guest' | 'arena' | 'spectator' | 'removed-bot';
}

type Choice = { type: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'; to?: number };

/** A legal action, aggressive about a third of the time (all-ins with uneven stacks make side pots). */
function randomChoice(rng: Rng, l: LegalActions): Choice {
  const r = randomInt(rng, 100);
  const span = (lo: number, hi: number): number => lo + randomInt(rng, Math.max(1, hi - lo + 1));
  if (r < 10) return { type: 'allin', to: l.allIn.to };
  if (r < 30 && l.raise !== null) return { type: 'raise', to: span(l.raise.minTo, l.raise.maxTo) };
  if (r < 30 && l.bet !== null) return { type: 'bet', to: span(l.bet.min, l.bet.max) };
  if (r < 42 && !l.check) return { type: 'fold' };
  return l.check ? { type: 'check' } : l.call !== null ? { type: 'call' } : { type: 'fold' };
}

function metrics(rng: Rng, opponents: number): MetricsLite {
  const exact = randomInt(rng, 2) === 0;
  return {
    equity: randomInt(rng, 1001) / 1000,
    opponents: Math.min(5, Math.max(1, opponents)),
    method: exact ? 'exact' : 'mc',
    samples: exact ? null : 2000,
    halfWidth95: exact ? null : 0.02,
    exact,
    potOdds: [1, 2 + randomInt(rng, 4)],
    required: 0.25,
    spr: 3.5,
    position: 'BTN',
    inPosition: randomInt(rng, 2) === 0,
  };
}

/** A bot decision: the random choice, plus an LLM-style thought/metrics/chat for LLM seats. */
function botDecision(rng: Rng, l: LegalActions, llm: boolean, opponents: number): TableBotDecision {
  const c = randomChoice(rng, l);
  const base: TableBotDecision = { action: c.type, amount: c.to ?? null };
  if (!llm) return base;
  return {
    ...base,
    thought: randomInt(rng, 3) === 0 ? '相手のレンジは広い。ここはプレッシャーをかける。' : `Pot odds look fine at ${randomInt(rng, 90)}%.`,
    metrics: metrics(rng, opponents),
    chat: randomInt(rng, 4) === 0 ? 'Nice hand!' : null,
  };
}

/** Records one viewer's device: feeds the builder every view and bot chat line, as the session client does. */
class Device {
  readonly builder: RecordBuilder;
  readonly out: RegressionRecord[] = [];
  private seen = new Map<string, Set<string>>();

  /** `wire`: pass every view and chat line through validateEnvelope('to_guest') first, as a real device receives them. */
  constructor(
    mode: RecordMode,
    private readonly viewer: () => Viewer | null,
    private readonly source: RegressionRecord['source'],
    private readonly wire = false,
  ) {
    this.builder = createRecordBuilder({ mode, appVersion: 'test-sha' });
  }

  observe(h: Harness, fromLog: number): void {
    for (const effects of h.log.slice(fromLog)) {
      for (const e of effects) {
        if (e.t !== 'SEND' || e.env.t !== 'H.CHAT') continue;
        if (this.wire) validateEnvelope(e.env, 'to_guest');
        this.builder.onChat(e.env.b.line);
      }
    }
    const viewer = this.viewer();
    if (viewer === null) return;
    const v: PlayerView = projectView(h.table, viewer);
    if (this.wire) validateEnvelope(envelope('H.VIEW', 1, { view: v }), 'to_guest');
    if (v.hand !== null) {
      const set = this.seen.get(v.hand.handId) ?? new Set<string>();
      for (const c of cardsInFields(v)) set.add(c);
      this.seen.set(v.hand.handId, set);
    }
    const rec = this.builder.onView(v);
    if (rec !== null) this.out.push({ rec, seen: this.seen.get(rec.id)!, source: this.source });
  }
}

/** Drives a harness until `count` records are made on `devices[0]` (or the step budget runs out). */
function drive(
  h: Harness,
  rng: Rng,
  devices: Device[],
  count: number,
  humans: (seat: number) => ((c: Choice) => void) | null,
  decide: typeof botDecision = botDecision,
): void {
  const llmSeats = new Set(h.table.seats.flatMap((s) => (s?.kind === 'bot' && s.bot?.engine === 'llm' ? [s.seat] : [])));
  for (let step = 0; step < 40_000 && devices[0]!.out.length < count; step += 1) {
    const mark = h.log.length;
    const t = h.table;
    const hand = t.hand;
    const pending = t.pendingBot;
    const live = t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';
    const human = live && hand !== null && hand.toAct !== null ? humans(hand.toAct) : null;
    if (human !== null) {
      human(randomChoice(rng, legalActions(hand!, hand!.toAct!)!));
    } else if (live && pending !== null && !pending.arrived && hand !== null && hand.toAct === pending.seat) {
      const opponents = hand.seats.filter((p) => !p.folded && p.seat !== pending.seat).length;
      h.answerBot(pending.reqId, decide(rng, legalActions(hand, pending.seat)!, llmSeats.has(pending.seat), opponents));
    } else if (t.phase === 'PAUSED') {
      h.resume();
    } else {
      const next = [...h.timers.values()].sort((a, b) => a - b)[0];
      if (next === undefined) break;
      h.advance(next - h.now);
    }
    for (const d of devices) d.observe(h, mark);
  }
}

function practiceSource(seed: string, count: number): RegressionRecord[] {
  const h = new Harness(tableConfig('practice', { seatCount: 6, startStack: 3000 }), `${seed}-practice`);
  for (const [i, bot] of [ruleBot('Ada'), llmBot('Claude'), ruleBot('Rex'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Bo')].entries()) {
    h.cmd({ t: 'ADD_BOT', seat: i + 1, bot });
  }
  h.bots = 'manual';
  const me = new Device('practice', () => ({ kind: 'seat', seat: 0 }), 'practice');
  h.cmd({ t: 'START' });
  const rng = createSeededRng(`${seed}-practice-play`);
  drive(h, rng, [me], count, (seat) => (seat === 0 ? (c) => h.act(c.type, c.to) : null));
  return me.out;
}

function friendSource(seed: string, count: number): RegressionRecord[] {
  const f = new Friend({ seatCount: 6, startStack: 4000 }, `${seed}-friend`);
  f.hello('c1');
  f.hello('c2');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Claude') });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.bots = 'manual';
  const host = new Device('friend', () => ({ kind: 'seat', seat: 0 }), 'friend-host');
  const guest = new Device('friend', () => ({ kind: 'seat', seat: f.seatOf('c1') ?? 1 }), 'friend-guest');
  const rng = createSeededRng(`${seed}-friend-play`);
  const conns = ['c1', 'c2'];
  f.cmd({ t: 'START' });
  // Busted people refill and sit back in between hands, so the table keeps playing.
  const refill = (): void => {
    if (f.table.phase !== 'BETWEEN_HANDS') return;
    if (f.table.seats[0]?.stack === 0) {
      f.cmd({ t: 'REFILL' });
      f.cmd({ t: 'SIT', mode: 'in' });
    }
    for (const c of conns) {
      const seat = f.seatOf(c);
      if (seat !== null && f.table.seats[seat]?.stack === 0) {
        f.msg(c, 'G.REFILL', {});
        f.msg(c, 'G.SIT', { mode: 'in' });
      }
    }
  };
  for (let round = 0; round < 200 && host.out.length < count; round += 1) {
    drive(f, rng, [host, guest], Math.min(count, host.out.length + 1), (seat) => {
      if (seat === 0) return (c) => f.act(c.type, c.to);
      const conn = conns.find((c) => f.seatOf(c) === seat);
      return conn === undefined ? null : (c) => f.guestAct(conn, c.type, c.to);
    });
    refill();
  }
  return [...host.out, ...guest.out];
}

function arenaSource(seed: string, count: number): RegressionRecord[] {
  const bots = [llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada'), ruleBot('Rex'), llmBot('Gem', { provider: 'gemini', model: 'gemini-3-flash' })];
  const h = new Harness(arenaConfig(bots, { startStack: 2500 }), `${seed}-arena`, null);
  h.bots = 'manual';
  const spectator = new Device('arena', () => ({ kind: 'arena' }), 'arena');
  h.cmd({ t: 'START' });
  drive(h, createSeededRng(`${seed}-arena-play`), [spectator], count, () => null);
  return spectator.out;
}

/** R2-N1 ①: c1 folds and leaves between hands, c2 is seated in that seat and is shown the finished hand. */
function spectatorRecord(seed: string): RegressionRecord {
  const f = new Friend({ seatCount: 4 }, `${seed}-spectator`);
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.cmd({ t: 'START' });
  f.playUntil((t) => t.hand?.toAct === 1);
  f.guestAct('c1', 'fold');
  f.playUntil((t) => t.phase !== 'IN_HAND');
  f.msg('c1', 'G.LEAVE', {});
  f.hello('c2');
  const view = projectView(f.table, { kind: 'seat', seat: f.seatOf('c2')! });
  const rec = createRecordBuilder({ mode: 'friend', appVersion: 'test-sha' }).onView(view);
  if (rec === null || rec.me.seat !== null) throw new Error('spectator scenario did not produce a spectator record');
  return { rec, seen: cardsInFields(view), source: 'spectator' };
}

/** R2-N1 ②: an LLM bot removed mid-hand (its request in flight) folds; the host's record fills its seat from the reveal. */
function removedBotRecord(seed: string): RegressionRecord {
  const f = new Friend({ seatCount: 5 }, `${seed}-removed`);
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Claude') });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.hello('c1');
  f.bots = 'manual';
  const host = new Device('friend', () => ({ kind: 'seat', seat: 0 }), 'removed-bot');
  f.cmd({ t: 'START' });
  const { handId } = f.table.hand!;
  let removed = false;
  for (let g = 0; g < 400 && host.out.length === 0; g += 1) {
    const mark = f.log.length;
    const hand = f.table.hand!;
    const pending = f.table.pendingBot;
    const owes = (seat: number): boolean => hand.currentBet > hand.seats.find((p) => p.seat === seat)!.bet;
    if (hand.handId === handId && hand.toAct === 0) f.act(owes(0) ? 'call' : 'check');
    else if (hand.handId === handId && hand.toAct !== null && hand.toAct === f.seatOf('c1')) f.guestAct('c1', owes(hand.toAct) ? 'call' : 'check');
    else if (pending !== null && !pending.arrived) {
      if (pending.seat === 1 && !removed) {
        f.cmd({ t: 'REMOVE_BOT', seat: 1 });
        f.answerBot(pending.reqId, { action: 'fold', amount: null, thought: 'leaving' });
        removed = true;
      } else f.answerBot(pending.reqId);
    } else f.advance(1500);
    host.observe(f, mark);
  }
  const out = host.out[0];
  if (out === undefined || !removed || out.rec.seats.find((s) => s.seat === 1)?.kind !== 'bot') throw new Error('removed-bot scenario failed');
  return out;
}

/**
 * 102 records (40 practice, 20 friend host + the same 20 hands on its guest's device, 20 arena, the two R2-N1 shapes).
 * Deterministic. The sources are interleaved (practice, friend host, friend guest, arena, practice, ...) so that any
 * prefix — a caller taking the first N — already mixes every mode.
 */
export function regressionRecords(seed = 'regression'): RegressionRecord[] {
  const friend = friendSource(seed, 20);
  const lanes = [practiceSource(seed, 40), friend.filter((x) => x.source === 'friend-host'), friend.filter((x) => x.source === 'friend-guest'), arenaSource(seed, 20)];
  const out: RegressionRecord[] = [];
  for (let i = 0; lanes.some((l) => i < l.length); i += 1) for (const l of lanes) if (i < l.length) out.push(l[i]!);
  return [...out, spectatorRecord(seed), removedBotRecord(seed)];
}

/** The first `n` code points of `unit` repeated (a non-BMP unit makes code points and UTF-16 length differ on purpose). */
export function codePoints(unit: string, n: number): string {
  return [...unit.repeat(n)].slice(0, n).join('');
}

const FINE_TUNED = 'ft:gpt-4o-mini-2024-07-18:acme-poker-lab:coach-v2-experiment:AbC123xy'; // Thomas R3 P4 (69 chars)

/**
 * What boundaryRecords' bot is given. `model` and `label` are exactly at their caps (what "Other model…" accepts);
 * `thought` and `chat` are longer than theirs, so the reducer's cut decides what is stored (200 and 120 code points).
 */
export const BOUNDARY_TEXT = {
  /** A fine-tuned model id padded to exactly RECORD_LIMITS.model (100) ASCII characters. */
  model: `${FINE_TUNED}:${'v'.repeat(RECORD_LIMITS.model - FINE_TUNED.length - 1)}`,
  /** 24 code points, 32 UTF-16 units. */
  label: codePoints('コーチ🂡', RECORD_LIMITS.name),
  thought: codePoints('相手は広い🂡 ', RECORD_LIMITS.thought + 40),
  chat: codePoints('Nice hand 🂡 ', RECORD_LIMITS.botChat + 30),
  /** MetricsLite.position at the protocol's strMax(16). */
  position: 'UTG+1 (straddle)',
} as const;

/**
 * Story 4-1 fix (Thomas R3 M-1): `count` hands of a friend room recorded on the host's device and on a guest's, with
 * an LLM bot whose model id and label sit exactly at their caps and whose every decision thinks, chats and reports a
 * position at or past theirs. Made like the rest of this file (reducer -> projectView -> RecordBuilder), and every view
 * and bot chat line a device records from first passes validateEnvelope('to_guest') — so each value is one the
 * protocol lets onto a real device. Throws if no record reaches every cap (it would then stop testing the boundary).
 */
export function boundaryRecords(seed = 'boundary', count = 4): RegressionRecord[] {
  const f = new Friend({ seatCount: 3, startStack: 2000 }, `${seed}-friend`);
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot(BOUNDARY_TEXT.label, { provider: 'openai', model: BOUNDARY_TEXT.model }) });
  f.bots = 'manual';
  const host = new Device('friend', () => ({ kind: 'seat', seat: 0 }), 'friend-host', true);
  const guest = new Device('friend', () => ({ kind: 'seat', seat: f.seatOf('c1') ?? 1 }), 'friend-guest', true);
  const decide: typeof botDecision = (rng, l, llm, opponents) => {
    const d = botDecision(rng, l, llm, opponents);
    return llm ? { ...d, thought: BOUNDARY_TEXT.thought, chat: BOUNDARY_TEXT.chat, metrics: { ...metrics(rng, opponents), position: BOUNDARY_TEXT.position } } : d;
  };
  f.cmd({ t: 'START' });
  const rng = createSeededRng(`${seed}-friend-play`);
  for (let round = 0; round < 50 && host.out.length < count; round += 1) {
    drive(f, rng, [host, guest], Math.min(count, host.out.length + 1), (seat) => {
      if (seat === 0) return (c) => f.act(c.type, c.to);
      return seat === f.seatOf('c1') ? (c) => f.guestAct('c1', c.type, c.to) : null;
    }, decide);
    if (f.table.phase === 'BETWEEN_HANDS' && f.table.seats.some((s) => s?.kind === 'human' && s.stack === 0)) break; // no refills here
  }
  const out = [...host.out, ...guest.out];
  const len = (s: string | null | undefined): number => [...(s ?? '')].length;
  const reached = {
    model: out.some((x) => x.rec.seats.some((s) => s.bot?.model === BOUNDARY_TEXT.model) && x.rec.botReveals.some((b) => b.model === BOUNDARY_TEXT.model)),
    name: out.some((x) => x.rec.seats.some((s) => len(s.name) === RECORD_LIMITS.name && len(s.bot?.label) === RECORD_LIMITS.name)),
    thought: out.some((x) => x.rec.botReveals.some((b) => b.decisions.some((d) => len(d.thought) === RECORD_LIMITS.thought))),
    revealChat: out.some((x) => x.rec.botReveals.some((b) => b.chat.some((c) => len(c.text) === RECORD_LIMITS.botChat))),
    botChat: out.some((x) => x.rec.botChat.some((c) => len(c.text) === RECORD_LIMITS.botChat)),
    position: out.some((x) => x.rec.botReveals.some((b) => b.decisions.some((d) => d.metrics?.position === BOUNDARY_TEXT.position))),
    guest: guest.out.length > 0,
  };
  if (!Object.values(reached).every(Boolean)) throw new Error(`boundary records miss a cap: ${JSON.stringify(reached)}`);
  return out;
}

/** A copy of `r` under a new id (and handId) and time — bulk data for size/performance tests. */
export function cloneRecord(r: HandRecordV1, n: number, at: number): HandRecordV1 {
  const id = `${r.mode === 'shared' ? 'shared:' : ''}clone${String(n).padStart(17, '0')}`;
  return { ...(JSON.parse(JSON.stringify(r)) as HandRecordV1), id, handId: id, playedAt: new Date(at).toISOString() };
}


export type HostPoison = 'control' | 'endStacks' | 'handNo' | 'smallBlind' | 'humanBotInfo';

/**
 * Lead R3-L1 (SEC-R3-02, Phillip R3 fix-round-1 probe in backend.md §23.5): what a modified friend-room host can make
 * a guest's device record. The guest's COMPLETE view of a finished hand, changed four ways that the protocol validator
 * still accepts (validateEnvelope 'to_guest' — checked here, so the case stays real) but whose record the storage
 * import refuses, plus the view unchanged ('control'). Each record comes from a fresh RecordBuilder, as on a device
 * that joined for that hand; playedAt is '' (the session's record sink stamps it). `refusedAt` is the import's path.
 */
export function hostPoisonRecords(seed = 'poison'): { name: HostPoison; rec: HandRecordV1; refusedAt: string | null }[] {
  const f = new Friend({ seatCount: 3 }, `${seed}-poison`);
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.cmd({ t: 'START' });
  f.playUntil((t) => t.hand?.street === 'COMPLETE');
  const complete = projectView(f.table, { kind: 'seat', seat: f.seatOf('c1')! });
  type V = typeof complete;
  const tampers: [HostPoison, (v: V) => V, string | null][] = [
    ['control', (v) => v, null],
    ['endStacks', (v) => ({ ...v, result: { ...v.result!, endStacks: v.result!.endStacks.map((x, i) => (i === 0 ? { ...x, stack: x.stack + 1 } : x)) } }), 'record.replay'],
    ['handNo', (v) => ({ ...v, hand: { ...v.hand!, no: 0 } }), 'record.no'],
    ['smallBlind', (v) => ({ ...v, room: { ...v.room, settings: { ...v.room.settings, sb: 0 } } }), 'record.table.bb'],
    [
      'humanBotInfo',
      (v) => ({ ...v, seats: v.seats.map((s) => (s.seat === 0 && s.occupant ? { ...s, occupant: { ...s.occupant, bot: { engine: 'rule', provider: null, model: null, label: 'x', style: 'balanced' } } } : s)) }),
      'record.seats[0].bot',
    ],
  ];
  return tampers.map(([name, tamper, refusedAt]) => {
    const view = tamper(complete);
    validateEnvelope(envelope('H.VIEW', 1, { view }), 'to_guest'); // throws if the protocol stops accepting this case
    const rec = createRecordBuilder({ mode: 'friend', appVersion: 'test-sha' }).onView(view as PlayerView);
    if (rec === null) throw new Error(`host poison ${name}: no record`);
    return { name, rec, refusedAt };
  });
}
