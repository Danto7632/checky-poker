// Story 3-1 AC-9 engine part (SS30-AC1/AC3/AC4, US47 AC1/AC2/AC5/AC6, pause_rule.arena F-JN-02, arena_start PH-21):
// the arena projection is allowed only when all four conditions hold — kind arena, transport none, no human seat, the
// one spectator (no host seat) — and otherwise throws E-PROJ-ARENA-DENIED with no data (kept even if US47 is cut).
// The arena table deals from its arenaSeats, shows every bot's cards and thoughts (with metrics) as they happen,
// refills busted bots, drops seat commands, and pauses before the next bot decision (manual or hidden tab).
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import type { MetricsLite } from '../../src/protocol/view-types';
import { createRecordBuilder } from '../../src/record/builder';
import type { TableState } from '../../src/table/state';
import { CheckyError } from '../../src/util/checky-error';
import { Harness, REVEAL_COUNTDOWN_MS, arenaConfig, llmBot, ruleBot, tableConfig } from '../helpers/table';

const ARENA = { kind: 'arena' } as const;
const METRICS: MetricsLite = { equity: 0.5, opponents: 3, method: 'mc', samples: 1000, halfWidth95: 0.031, exact: false, potOdds: null, required: null, spr: null, position: 'BTN', inPosition: null };

/** An arena of 4 bots (2 LLM + 2 rule), the first hand dealt (the shell sends START right after W.INIT). */
function arena(seed = 'arena', manual = false): Harness {
  const h = new Harness(arenaConfig([llmBot('Claude'), llmBot('GPT', { provider: 'openai', model: 'gpt-5-mini' }), ruleBot('Ada'), ruleBot('Rex')]), seed, null);
  if (manual) h.bots = 'manual';
  h.cmd({ t: 'START' });
  return h;
}
const view = (h: Harness) => projectView(h.table, ARENA);
const denied = (t: TableState): unknown => {
  try {
    return projectView(t, ARENA);
  } catch (e) {
    return e instanceof CheckyError ? e.code : e;
  }
};
/** Answer the bot on turn with a thought and metrics, and let its thinking delay pass. */
function answer(h: Harness, thought = 'thinking'): void {
  h.answerBot(h.table.pendingBot!.reqId, { action: 'call', amount: null, thought, metrics: METRICS });
  h.advance(1500);
}

describe('AC-9 arena projection conditions (SS7-AC2 / SS30-AC1)', () => {
  it('allowed arena: spectator, every dealt bot\'s cards, verifyView passes', () => {
    const h = arena();
    const v = view(h);
    expect(v.me).toMatchObject({ role: 'spectator', seat: null, holeCards: null, legal: null });
    expect(v.arena!.bots.map((b) => b.holeCards)).toEqual(h.table.hand!.seats.map((p) => p.hole.map(cardString)));
    expect(() => verifyView(v, h.table, ARENA)).not.toThrow();
  });

  it.each([
    ['kind practice', (t: TableState): TableState => ({ ...t, config: { ...t.config, kind: 'practice' } })],
    ['kind friend', (t: TableState): TableState => ({ ...t, config: { ...t.config, kind: 'friend' } })],
    ['transport p2p', (t: TableState): TableState => ({ ...t, config: { ...t.config, transport: 'p2p' } })],
    ['a human seat', (t: TableState): TableState => ({ ...t, seats: t.seats.map((s, i) => (i === 2 && s ? { ...s, kind: 'human' as const, bot: null } : s)) })],
    ['a host seat (a second viewer)', (t: TableState): TableState => ({ ...t, hostSeat: 0 })],
  ])('%s -> E-PROJ-ARENA-DENIED, nothing returned', (_name, mutate) => {
    expect(denied(mutate(arena().table))).toBe('E-PROJ-ARENA-DENIED');
  });

  it('createTable refuses an arena with a host, a transport, fewer than 2 bots, or arenaSeats on another kind', () => {
    const code = (fn: () => unknown): string | null => {
      try {
        fn();
        return null;
      } catch (e) {
        return e instanceof CheckyError ? e.code : 'other';
      }
    };
    const two = arenaConfig([ruleBot('A'), ruleBot('B')]);
    expect(code(() => new Harness(two, 'x', null))).toBeNull();
    expect(code(() => new Harness(two, 'x'))).toBe('E-ENG-INVALID-INIT'); // a host
    expect(code(() => new Harness({ ...two, transport: 'p2p' }, 'x', null))).toBe('E-ENG-INVALID-INIT');
    expect(code(() => new Harness(arenaConfig([ruleBot('A')]), 'x', null))).toBe('E-ENG-INVALID-INIT');
    expect(code(() => new Harness({ ...arenaConfig([ruleBot('A'), ruleBot('B')]), kind: 'practice' }))).toBe('E-ENG-INVALID-INIT');
    expect(code(() => new Harness(arenaConfig([ruleBot('A'), { ...ruleBot('B'), label: '' }]), 'x', null))).toBe('E-ENG-INVALID-INIT');
  });
});

describe('AC-9 arena table (US47, pause_rule.arena)', () => {
  it('thoughts appear as bots decide, with the metrics they were given; nobody sees them outside the arena view', () => {
    const h = arena('thoughts', true);
    const seats: number[] = [];
    for (let k = 0; k < 3 && h.table.phase === 'IN_HAND' && h.table.hand!.street !== 'RUNOUT'; k += 1) {
      seats.push(h.table.hand!.toAct!);
      answer(h, `thought ${k}`);
    }
    const thoughts = view(h).arena!.bots.flatMap((b) => b.thoughts.map((t) => ({ seat: b.seat, ...t })));
    expect(thoughts.map((t) => t.text).sort()).toEqual(['thought 0', 'thought 1', 'thought 2'].slice(0, seats.length));
    for (const t of thoughts) expect(t).toMatchObject({ fallback: false, metrics: METRICS });
    // A bot's own input view has no other bot's thought (SS30-AC5 — the bot viewer is a seat view).
    expect(JSON.stringify(projectView(h.table, { kind: 'bot', seat: h.table.hand!.toAct! }))).not.toContain('thought');
  });

  it('PAUSE mid-hand: the request out is applied, then PAUSED instead of the next request (hand kept); RESUME asks that bot', () => {
    const h = arena('pause', true);
    const req = h.table.pendingBot!;
    h.cmd({ t: 'PAUSE' });
    expect(h.table).toMatchObject({ phase: 'IN_HAND', paused: true });
    expect(view(h).room).toMatchObject({ phase: 'IN_HAND', paused: true }); // "pausing" (SpectatorBar)
    const before = h.table.hand!.actions.length;
    h.answerBot(req.reqId, { action: 'call', amount: null, thought: 'last one' });
    h.advance(1500);
    expect(h.table.hand!.actions.length).toBe(before + 1); // applied
    expect(h.table.phase).toBe('PAUSED');
    expect(h.notices()).toEqual(['N-PAUSED']);
    expect(h.table.pendingBot).toBeNull();
    expect(h.effects().some((e) => e.t === 'BOT_REQUEST')).toBe(false);
    const paused = view(h);
    expect(paused.hand!.street).not.toBe('COMPLETE');
    expect(paused.hand!.turnMs).toBeNull();
    expect(paused.seats.map((s) => s.occupant!.stack)).toEqual(h.table.hand!.seats.map((p) => p.stack)); // stacks of the live hand
    h.advance(60_000);
    expect(h.table.phase).toBe('PAUSED'); // no timer runs while paused
    const toAct = h.table.hand!.toAct;
    h.cmd({ t: 'RESUME' });
    expect(h.table.phase).toBe('IN_HAND');
    expect(h.notices()).toEqual(['N-RESUMED']);
    expect(h.effects()).toContainEqual(expect.objectContaining({ t: 'BOT_REQUEST', seat: toAct }));
  });

  it('VISIBILITY{hidden:true} stops at the same point; hidden:false and a non-arena room change nothing; RESUME while pending cancels', () => {
    const h = arena('hidden', true);
    const req = h.table.pendingBot!;
    h.input({ t: 'VISIBILITY', hidden: true });
    expect(h.table.paused).toBe(true);
    const again = h.table;
    expect(h.input({ t: 'VISIBILITY', hidden: true }).table).toBe(again);
    expect(h.input({ t: 'VISIBILITY', hidden: false }).table).toBe(again); // no auto resume
    h.answerBot(req.reqId);
    h.advance(1500);
    expect(h.table.phase).toBe('PAUSED');
    const p = new Harness(arenaConfig([ruleBot('A'), ruleBot('B')]), 'cancel', null);
    p.bots = 'manual';
    p.cmd({ t: 'START' });
    p.cmd({ t: 'PAUSE' });
    p.cmd({ t: 'RESUME' });
    expect(p.table).toMatchObject({ phase: 'IN_HAND', paused: false });
    const practiceRoom = new Harness(tableConfig('practice', { seatCount: 2 }), 'pr');
    const t = practiceRoom.table;
    expect(practiceRoom.input({ t: 'VISIBILITY', hidden: true }).table).toBe(t);
  });

  it('PAUSE between hands keeps the countdown left; RESUME continues it; a pause pending at hand end keeps the whole countdown', () => {
    const h = arena('between');
    h.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    h.advance(3000);
    h.cmd({ t: 'PAUSE' });
    expect(h.table.phase).toBe('PAUSED');
    expect(view(h).result).not.toBeNull(); // the finished hand and its reveal stay (R0-L1)
    h.advance(60_000);
    expect(h.table.handNo).toBe(1);
    h.cmd({ t: 'RESUME' });
    expect(view(h).room).toMatchObject({ phase: 'BETWEEN_HANDS', countdownMs: REVEAL_COUNTDOWN_MS - 3000 });
    h.advance(REVEAL_COUNTDOWN_MS - 3001);
    expect(h.table.handNo).toBe(1);
    h.advance(1);
    expect(h.table.handNo).toBe(2);
  });

  it('a pause pending when the last decision ends the hand: PAUSED at hand end with the whole countdown kept', () => {
    const h = arena('hand-end', true);
    // Four bots preflop: three folds end the hand; pause while the third (last) decision is out.
    for (let k = 0; k < 2; k += 1) {
      h.answerBot(h.table.pendingBot!.reqId, { action: 'fold', amount: null });
      h.advance(1500);
    }
    h.cmd({ t: 'PAUSE' });
    h.answerBot(h.table.pendingBot!.reqId, { action: 'fold', amount: null });
    h.advance(1500);
    expect(h.table.phase).toBe('PAUSED');
    expect(h.table.hand!.street).toBe('COMPLETE');
    expect(view(h).result!.botReveals).toHaveLength(4);
    h.advance(60_000);
    h.cmd({ t: 'RESUME' });
    expect(view(h).room).toMatchObject({ phase: 'BETWEEN_HANDS', countdownMs: REVEAL_COUNTDOWN_MS });
  });

  it('after an E-ENG-INVARIANT (hand voided, PAUSED with the alert), RESUME deals the next hand (MA-R1-06)', () => {
    const h = arena('invariant');
    const voided = { ...h.table.hand!, street: 'VOIDED' as const, toAct: null };
    // The state invariantFailure leaves behind: the hand voided, PAUSED, no countdown kept.
    h.table = { ...h.table, phase: 'PAUSED', paused: true, hand: voided, pendingBot: null, voidedHandId: voided.handId };
    expect(view(h).hand!.street).toBe('VOIDED');
    h.cmd({ t: 'RESUME' });
    expect(h.table.phase).toBe('IN_HAND');
    expect(h.table.handNo).toBe(2);
    expect(h.notices()).toEqual(['N-RESUMED']);
  });

  it('seat commands are dropped in an arena (its seats are fixed, nobody sits)', () => {
    const h = arena('commands');
    const t = h.table;
    for (const cmd of [
      { t: 'ADD_BOT', seat: null, bot: ruleBot('X') },
      { t: 'UPDATE_BOT', seat: 0, bot: ruleBot('Y') },
      { t: 'REMOVE_BOT', seat: 0 },
      { t: 'SIT', mode: 'out' },
      { t: 'REFILL' },
      { t: 'CHAT', text: 'hi' },
      { t: 'SET_OPTION', botChatter: false },
    ] as const) {
      expect(h.cmd(cmd).table).toBe(t);
    }
  });

  it('a bot that busts in a hand plays the next one with the start stack', () => {
    const h = arena('bust');
    for (let k = 0; k < 40; k += 1) {
      h.playUntil((t) => t.phase === 'BETWEEN_HANDS');
      const busted = h.table.hand!.result!.endStacks.filter((x) => x.stack === 0).map((x) => x.seat);
      if (busted.length > 0) {
        for (const seat of busted) expect(h.table.seats[seat]!.stack).toBe(10000);
        return;
      }
      // Make the next hand an all-in so someone busts soon.
      h.table = { ...h.table, seats: h.table.seats.map((s, i) => (s && i === 0 ? { ...s, stack: 100 } : s)) };
      h.advance(REVEAL_COUNTDOWN_MS);
    }
    throw new Error('no bot busted in 40 hands');
  });

  it('CLOSE now while paused mid-hand voids that hand; the record of an arena hand has mode arena and me.seat null', () => {
    const h = arena('close', true);
    h.cmd({ t: 'PAUSE' });
    h.answerBot(h.table.pendingBot!.reqId);
    h.advance(1500);
    h.cmd({ t: 'CLOSE', mode: 'now' });
    expect(h.table.phase).toBe('CLOSED');
    expect(h.table.hand!.street).toBe('VOIDED');
    const closed = h.effects().find((e) => e.t === 'SEND' && e.env.t === 'H.CLOSED');
    expect(closed).toMatchObject({ env: { b: { summary: { reason: 'host_closed_now' } } } });

    const r = arena('record');
    const builder = createRecordBuilder({ mode: 'arena', appVersion: 't' });
    let rec = null;
    for (let k = 0; k < 400 && rec === null; k += 1) {
      rec = builder.onView(view(r));
      const next = [...r.timers.values()].sort((a, b) => a - b)[0];
      if (next === undefined) break;
      r.advance(next - r.now);
    }
    expect(rec).not.toBeNull();
    expect(rec!.mode).toBe('arena');
    expect(rec!.me).toEqual({ seat: null, holeCards: null });
    expect(rec!.botReveals.length).toBeGreaterThanOrEqual(2);
  });
});
