// Story 4-2 AC-1 (SS20, US33 AC1) and AC-4 (US33 AC3): metricsAt rebuilds my view right before one of my actions
// from a hand record and runs the same computeMetrics.
//
// - The 31 SS20 spots (helpers/metric-rows.ts, hand-worked values) are replayed as records in three modes
//   (practice, friend, shared — a shared record has seats renumbered 0..k-1 and seatCount = k), so the expected
//   numbers are the same hand-written ones the view path is held to. Each record is also compared field by field
//   with computeMetrics on the spot's own view under the same seed: one function, two entry points.
// - Information from after the decision (showdown, bot reveals, later actions, later board) is stripped, then
//   swapped for different cards and actions; the result must not move.
// - Verdict (AC-4): only where I actually called or folded facing a price. A call that puts my last chip in is
//   logged by the engine as 'allin' (engine hand/apply.ts); it is still that call and gets the verdict (fix round M3).
import { applyAction, createHand, legalActions } from '@checky/engine';
import type { EngineActionType } from '@checky/engine/protocol';
import type { RecordMode } from '@checky/engine/record';
import { createSeededRng } from '@checky/engine/util';
import { describe, expect, it } from 'vitest';
import { computeMetrics, metricsAt } from '../src/metrics/metrics';
import { ROWS, type Row } from './helpers/metric-rows';
import { buildSpot, type SpotSpec } from './helpers/spot';
import { poisonFuture, spotRecord, withoutFuture } from './helpers/spot-record';

const seeded = (row: Row) => createSeededRng(`at:${row.name}`);

/** A shared record renumbers seats 0..k-1; spots with empty seats in between stay friend records. */
function asMode(row: Row, i: number): { spec: SpotSpec; mode: RecordMode } {
  const dealt = Object.keys(row.spec.stacks).map(Number);
  const contiguous = dealt.every((s) => s < dealt.length);
  const mode: RecordMode = (['practice', 'friend', 'shared'] as const)[i % 3]!;
  if (mode === 'shared' && !contiguous) return { spec: row.spec, mode: 'friend' };
  return { spec: mode === 'shared' ? { ...row.spec, seatCount: dealt.length } : row.spec, mode };
}

const CASES = ROWS.map((row, i) => {
  const { spec, mode } = asMode(row, i);
  const mine: EngineActionType = row.potOdds === null ? 'check' : 'call';
  return { row, spec, mode, mine, ...spotRecord(spec, mine, mode) };
});

describe('metricsAt — fixed records (AC-1)', () => {
  it('covers >= 20 records: practice, friend and shared; preflop to river; calls and checks', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(CASES.map((c) => c.mode))).toEqual(new Set(['practice', 'friend', 'shared']));
    expect(new Set(CASES.map((c) => c.record.actions[c.at]!.street))).toEqual(new Set(['PREFLOP', 'FLOP', 'TURN', 'RIVER']));
    expect(CASES.filter((c) => c.mode === 'shared').every((c) => c.record.table.seatCount === c.record.seats.length)).toBe(true);
  });

  it.each(CASES)('$row.name ($mode): the hand-worked SS20 values', ({ row, record, at }) => {
    const m = metricsAt(record, at, seeded(row));
    expect(m.potOdds).toEqual(row.potOdds);
    if (row.required === null) expect(m.requiredEquity).toBeNull();
    else expect(m.requiredEquity).toBeCloseTo(row.required, 12);
    expect(m.effectiveStack).toBe(row.effective);
    if (row.spr === null) expect(m.spr).toBeNull();
    else expect(m.spr).toBeCloseTo(row.spr, 12);
    expect(m.position).toEqual(row.position);
    expect(m.verdict).toBe(row.verdict);
    expect(m.basis).toBe('vs_random_hands');
    expect(m.equity.opponents).toBe(row.opponents);
    // Display precision carries the badge data (SC4): exact -> no sample metadata, Monte Carlo -> n >= 9,604.
    if (m.equity.method === 'exact') expect([m.equity.samples, m.equity.halfWidth95]).toEqual([null, null]);
    else expect(m.equity.samples!).toBeGreaterThanOrEqual(9604);
  });

  it.each(CASES)('$row.name ($mode): equals computeMetrics on the live view under the same seed', ({ row, spec, record, at }) => {
    const live = computeMetrics(buildSpot(spec).view, { precision: 'display', rng: seeded(row) });
    expect(metricsAt(record, at, seeded(row))).toEqual(live);
  });

  it.each(CASES)('$row.name ($mode): nothing from after the decision changes the result', (c) => {
    const m = metricsAt(c.record, c.at, seeded(c.row));
    expect(metricsAt(withoutFuture(c), c.at, seeded(c.row))).toEqual(m);
    expect(metricsAt(poisonFuture(c), c.at, seeded(c.row))).toEqual(m);
  });

  it('the exactLimit knob only moves an exact spot to Monte Carlo (E-ANL-SLOW path)', () => {
    const c = CASES.find((x) => x.row.name === 'rv HU vs check-raise')!;
    expect(metricsAt(c.record, c.at, seeded(c.row)).equity.method).toBe('exact');
    const mc = metricsAt(c.record, c.at, seeded(c.row), { exactLimit: 0 });
    expect(mc.equity.method).toBe('mc');
    expect(mc.equity.samples).toBe(10000);
  });
});

describe('metricsAt — verdict only on my calls and folds (AC-4)', () => {
  const facing = ROWS.filter((r) => r.potOdds !== null && r.verdict !== null);
  const open = ROWS.filter((r) => r.potOdds === null);

  it('covers >= 10 spots facing a price; every all-in in the SS20 table is a shove (short-stack calls are the test below)', () => {
    expect(facing.length).toBeGreaterThanOrEqual(10);
    const allInCalls = facing.filter((row) => {
      const built = buildSpot(row.spec).legal;
      return built.allIn.to <= built.call!.to;
    });
    expect(allInCalls.map((row) => row.name)).toEqual([]);
  });

  // One test per spot: the whole table in one test once passed the 5 s default on CI (5.4 s).
  it.each(facing)('$name: a call or a fold facing a price gets the call_ok / call_short verdict; a raise or a shove over the price gets none', (row) => {
    const built = buildSpot(row.spec).legal;
    // My all-in is a call when it puts in no more than the price (my stack does not cover the bet I face).
    const allInIsCall = built.allIn.to <= built.call!.to;
    for (const [mine, verdict] of [
      ['call', row.verdict],
      ['fold', row.verdict],
      ['raise', null],
      ['allin', allInIsCall ? row.verdict : null],
    ] as const) {
      if (mine === 'raise' && built.raise === null) continue; // the bet I face is at least my whole stack
      const { record, at } = spotRecord(row.spec, mine);
      const m = metricsAt(record, at, seeded(row));
      expect(m.verdict, `${row.name} ${mine}`).toBe(verdict);
      expect(m.potOdds, `${row.name} ${mine}`).toEqual(row.potOdds); // the price is still shown
    }
  });

  // Spots where the bet I face covers my whole stack, so my all-in is my call: it must get the call's verdict.
  const SHORT: readonly SpotSpec[] = [
    // Heads-up preflop: the button shoves 10,000, I (BB) have 1,000 behind my 100.
    { button: 0, me: 1, hole: ['7c', '2d'], stacks: { 0: 10000, 1: 1000 }, actions: [{ seat: 0, type: 'allin' }] },
    // 3-way flop: the SB bets 1,000, I (BB) have 700 left.
    {
      button: 0,
      me: 2,
      hole: ['Ah', 'Kh'],
      stacks: { 0: 10000, 1: 10000, 2: 800 },
      board: ['2c', '7d', '9s'],
      actions: [{ seat: 0, type: 'call' }, { seat: 1, type: 'call' }, { seat: 2, type: 'check' }, { seat: 1, type: 'bet', to: 1000, street: 'FLOP' }],
    },
  ];

  it.each(SHORT.map((spec, k) => [k, spec] as const))('short stack %i: an all-in for no more than the price gets the same verdict as a call', (k, spec) => {
    const built = buildSpot(spec).legal;
    expect(built.allIn.to).toBeLessThanOrEqual(built.call!.to);
    const seed = () => createSeededRng(`at:short:${k}`);
    const call = spotRecord(spec, 'call');
    const allin = spotRecord(spec, 'allin');
    expect(allin.record.actions[allin.at]).toMatchObject({ type: 'allin', added: built.call!.amount });
    const c = metricsAt(call.record, call.at, seed());
    expect(c.verdict).not.toBeNull();
    expect(metricsAt(allin.record, allin.at, seed())).toEqual(c);
  });

  // Thomas M3 repro, on the engine itself: heads-up 50/100, seat 0 has 10,000, seat 1 (me) 1,000. Seat 0 shoves; I
  // press Call. My call is my last 900 chips, so the engine logs it as 'allin' with added 900.
  it('a pressed Call that puts me all-in (logged allin, added <= price) gets the verdict; the price is capped at my stack', () => {
    const start = createHand({ handId: 'h-allin-call', seats: [{ seat: 0, stack: 10000 }, { seat: 1, stack: 1000 }], buttonSeat: 0, sb: 50, bb: 100 }, createSeededRng('allin-call'));
    const shoved = applyAction(start, { seat: 0, type: 'allin', to: 10000 }).state;
    expect(legalActions(shoved, 1)?.call).toEqual({ amount: 900, to: 1000 });
    const called = applyAction(shoved, { seat: 1, type: 'call' }).state;
    const at = called.actions.length - 1;
    expect(called.actions[at]).toMatchObject({ seat: 1, type: 'allin', to: 1000, added: 900 });
    const record = {
      table: { seatCount: 2, buttonSeat: 0 },
      seats: [{ seat: 0, startStack: 10000 }, { seat: 1, startStack: 1000 }],
      me: { seat: 1, holeCards: ['7c', '2d'] as const },
      actions: called.actions,
      board: [],
    };
    const m = metricsAt(record, at, createSeededRng('at:allin-call'));
    expect(m.potOdds).toEqual({ pot: 10100, call: 900 }); // 900, not the 9,900 price: my stack caps the call
    expect(m.requiredEquity).toBeCloseTo(900 / 11000, 12);
    expect(m.equity.value).toBeGreaterThan(m.requiredEquity!); // 72o heads-up is ~35% against a 8.2% price
    expect(m.verdict).toBe('call_ok');
    // The same seat shoving 1,000 into a 100 big blind (added 950 > the 50 price) is a raise: no verdict.
    const open = createHand({ handId: 'h-shove', seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 10000 }], buttonSeat: 0, sb: 50, bb: 100 }, createSeededRng('shove'));
    const shove = applyAction(open, { seat: 0, type: 'allin', to: 1000 }).state;
    const s = shove.actions.length - 1;
    expect(shove.actions[s]).toMatchObject({ type: 'allin', added: 950 });
    const shoveRecord = { ...record, seats: [{ seat: 0, startStack: 1000 }, { seat: 1, startStack: 10000 }], me: { seat: 0, holeCards: ['7c', '2d'] as const }, actions: shove.actions };
    const sm = metricsAt(shoveRecord, s, createSeededRng('at:shove'));
    expect(sm.potOdds).toEqual({ pot: 150, call: 50 });
    expect(sm.verdict).toBeNull();
  });

  it('covers >= 8 spots with nothing to call', () => {
    expect(open.length).toBeGreaterThanOrEqual(8);
  });

  it.each(open)('$name: a check, a bet (a raise of the big blind preflop), or a fold with nothing to call gets none', (row) => {
    const aggressive = buildSpot(row.spec).legal.bet === null ? 'raise' : 'bet';
    for (const mine of ['check', aggressive, 'fold'] as const) {
      const { record, at } = spotRecord(row.spec, mine);
      const m = metricsAt(record, at, seeded(row));
      expect(m.verdict, `${row.name} ${mine}`).toBeNull();
      expect(m.requiredEquity, `${row.name} ${mine}`).toBeNull();
    }
  });

  it('verdict follows equity against the required equity (the call_ok / call_short boundary)', () => {
    const row = ROWS.find((r) => r.name === 'rv board plays vs bet')!; // exact 0.5 vs 600/2350
    const { record, at } = spotRecord(row.spec, 'call');
    const m = metricsAt(record, at, seeded(row));
    expect(m.equity).toMatchObject({ value: 0.5, method: 'exact' });
    expect(m.verdict).toBe(0.5 >= 600 / 2350 ? 'call_ok' : 'call_short');
    const short = ROWS.find((r) => r.name === 'pf BTN vs UTG open')!; // 72o vs 0.4 required
    const s = spotRecord(short.spec, 'fold');
    expect(metricsAt(s.record, s.at, seeded(short)).verdict).toBe('call_short');
  });
});

describe('metricsAt — not one of my decisions (caller bug: plain Error)', () => {
  const c = CASES.find((x) => x.row.name === 'fl HU IP vs bet')!;

  it.each([
    ['an arena or spectator record (me.seat null)', { ...c.record, me: { seat: null, holeCards: null } }, c.at],
    ['my blind post', c.record, 0],
    ["another seat's action", c.record, c.at + 1],
    ['an index past the log', c.record, c.record.actions.length],
    ['a negative index', c.record, -1],
  ] as const)('%s', (_name, record, at) => {
    expect(() => metricsAt(record, at, createSeededRng(1))).toThrow(Error);
  });

  it('an action of mine after I folded', () => {
    const record = { ...c.record, actions: [...c.record.actions.slice(0, c.at), { ...c.record.actions[c.at]!, type: 'fold' as const }, { ...c.record.actions[c.at]!, i: c.at + 1 }] };
    expect(() => metricsAt(record, c.at + 1, createSeededRng(1))).toThrow('already folded');
  });

  it('an action on a street whose board was not dealt in the record', () => {
    const record = { ...c.record, board: c.record.board.slice(0, 2) };
    expect(() => metricsAt(record, c.at, createSeededRng(1))).toThrow('dealt betting street');
  });
});
