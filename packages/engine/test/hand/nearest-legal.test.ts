// Story 3-1 AC-3 (SS15-AC3, US28 AC1·AC2): nearestLegal(decision, legal) — the correction every bot decision goes
// through before applyAction. A table over hand-built legal sets (each request x each legal shape), three engine
// situations from the story ("raise 1", raise after an under-raise all-in, a short-stacked call), and a seeded
// property: for random reachable hand states, every request type with hostile amounts is accepted by applyAction.
import { describe, expect, it } from 'vitest';
import { applyAction } from '../../src/hand/apply';
import { createHand } from '../../src/hand/create';
import { legalActions, nearestLegal, type BotChoice } from '../../src/hand/legal';
import { advanceRunout } from '../../src/hand/runout';
import type { HandState } from '../../src/hand/state';
import type { LegalActions } from '../../src/protocol/view-types';
import { createSeededRng, randomInt } from '../../src/util/rng';
import { act, newHand } from '../helpers/hand';

const legal = (over: Partial<LegalActions>): LegalActions => ({
  fold: true,
  check: false,
  call: null,
  bet: null,
  raise: null,
  allIn: { to: 1000 },
  reopened: true,
  ...over,
});
// Facing 200 with 1000 behind, BB 100: call to 200, raise 300..1000.
const FACING = legal({ call: { amount: 200, to: 200 }, raise: { minTo: 300, maxTo: 1000 }, allIn: { to: 1000 } });
// Nothing to call: check, bet 100..1000.
const FREE = legal({ check: true, bet: { min: 100, max: 1000 }, allIn: { to: 1000 } });
// Raising closed after an under-raise all-in (B-E6): call or fold only, all-in capped at the call (P-M2).
const CLOSED = legal({ call: { amount: 200, to: 200 }, reopened: false, allIn: { to: 200 } });
// Facing 200 with 150 behind: the call is an all-in call, no raise.
const SHORT = legal({ call: { amount: 150, to: 150 }, allIn: { to: 150 } });
// Nothing to call, 60 behind with BB 100: no bet object, but the all-in still bets (reopened).
const TINY = legal({ check: true, allIn: { to: 60 } });

const d = (action: string, amount: number | null = null): BotChoice => ({ action, amount });

describe('AC-3 nearestLegal — the correction table', () => {
  it.each([
    // [request, legal, expected]
    ['fold free -> check', d('fold'), FREE, { type: 'check' }],
    ['fold facing -> fold', d('fold'), FACING, { type: 'fold' }],
    ['check facing -> call', d('check'), FACING, { type: 'call' }],
    ['check free -> check', d('check'), FREE, { type: 'check' }],
    ['check short -> the all-in call', d('check'), SHORT, { type: 'call' }],
    ['call free -> check', d('call'), FREE, { type: 'check' }],
    ['call facing -> call', d('call'), FACING, { type: 'call' }],
    ['raise 1 -> raise minTo (SS15-AC3)', d('raise', 1), FACING, { type: 'raise', to: 300 }],
    ['raise null -> raise minTo', d('raise', null), FACING, { type: 'raise', to: 300 }],
    ['raise NaN -> raise minTo', d('raise', Number.NaN), FACING, { type: 'raise', to: 300 }],
    ['raise 450.9 -> floor 450', d('raise', 450.9), FACING, { type: 'raise', to: 450 }],
    ['raise above the stack -> all-in', d('raise', 99_999), FACING, { type: 'allin', to: 1000 }],
    ['raise exactly the stack -> all-in', d('raise', 1000), FACING, { type: 'allin', to: 1000 }],
    ['raise with nothing to call -> bet', d('raise', 250), FREE, { type: 'bet', to: 250 }],
    ['bet facing a bet -> raise', d('bet', 250), FACING, { type: 'raise', to: 300 }],
    ['bet 1 -> bet min', d('bet', 1), FREE, { type: 'bet', to: 100 }],
    ['bet Infinity -> bet min (non-finite = missing)', d('bet', Number.POSITIVE_INFINITY), FREE, { type: 'bet', to: 100 }],
    ['bet to the stack -> all-in', d('bet', 1000), FREE, { type: 'allin', to: 1000 }],
    ['raise when raising is closed (B-E6) -> call', d('raise', 500), CLOSED, { type: 'call' }],
    ['bet when raising is closed -> call', d('bet', 500), CLOSED, { type: 'call' }],
    ['allin when raising is closed -> capped all-in (logged as call, P-M2)', d('allin'), CLOSED, { type: 'allin', to: 200 }],
    ['raise short -> the all-in call (no raise left)', d('raise', 500), SHORT, { type: 'call' }],
    ['bet below BB with chips -> all-in (it still bets)', d('bet', 100), TINY, { type: 'allin', to: 60 }],
    ['allin -> all-in at allIn.to', d('allin', 5), FACING, { type: 'allin', to: 1000 }],
    ['unknown action free -> check', d('shove', 900), FREE, { type: 'check' }],
    ['unknown action facing -> fold', d('', null), FACING, { type: 'fold' }],
  ] as const)('%s', (_name, decision, l, expected) => {
    expect(nearestLegal(decision, l)).toEqual(expected);
  });
});

/** Every voluntary decision a bot could send, with amounts that are too small, too large or not numbers. */
const HOSTILE: BotChoice[] = ['fold', 'check', 'call', 'bet', 'raise', 'allin', 'other'].flatMap((action) =>
  [null, -5, 0, 1, 99, 150.5, 1e9, Number.NaN].map((amount) => ({ action, amount })),
);

describe('AC-3 nearestLegal — engine situations', () => {
  it('"raise 1" preflop is a raise to legal.raise.minTo and is accepted; the log has no correction trace', () => {
    const s = newHand({ 0: 1000, 1: 1000, 2: 1000 }, 0);
    const l = legalActions(s, s.toAct!)!;
    const a = nearestLegal({ action: 'raise', amount: 1 }, l);
    expect(a).toEqual({ type: 'raise', to: l.raise!.minTo });
    const after = applyAction(s, { seat: s.toAct!, ...a }).state;
    const entry = after.actions.at(-1)!;
    expect(entry).toEqual({ i: entry.i, street: 'PREFLOP', seat: s.toAct, type: 'raise', to: 200, added: 200 });
  });

  it('after an under-raise all-in that does not reopen: raise -> call, allin -> the capped all-in logged as call', () => {
    // 0 BTN raises to 300, 1 SB folds, 2 BB (350 behind) shoves to 350: +50 is not a full raise, so 0 may only call.
    let s = newHand({ 0: 5000, 1: 5000, 2: 350 }, 0);
    s = act(s, 0, 'raise', 300);
    s = act(s, 1, 'fold');
    s = act(s, 2, 'allin', 350);
    const l = legalActions(s, 0)!;
    expect(l.reopened).toBe(false);
    expect(nearestLegal({ action: 'raise', amount: 2000 }, l)).toEqual({ type: 'call' });
    const capped = nearestLegal({ action: 'allin', amount: null }, l);
    expect(capped).toEqual({ type: 'allin', to: 350 });
    expect(applyAction(s, { seat: 0, ...capped }).state.actions.at(-1)!.type).toBe('call');
  });

  it('a call with fewer chips than the price is the all-in call (logged allin)', () => {
    let s = newHand({ 0: 5000, 1: 5000, 2: 150 }, 0); // 2 = BB with 50 behind after posting
    s = act(s, 0, 'raise', 400);
    s = act(s, 1, 'fold');
    const l = legalActions(s, 2)!;
    const a = nearestLegal({ action: 'check', amount: null }, l);
    expect(a).toEqual({ type: 'call' });
    expect(applyAction(s, { seat: 2, ...a }).state.actions.at(-1)!.type).toBe('allin');
  });

  it('property: over 1,000 seeded random hands every hostile decision is corrected into an accepted action', () => {
    const rng = createSeededRng('nearest-legal');
    let checked = 0;
    const rejected: string[] = [];
    for (let h = 0; h < 1000; h += 1) {
      const n = 2 + randomInt(rng, 5);
      const seats = Array.from({ length: n }, (_, seat) => ({ seat, stack: 1 + randomInt(rng, 3000) }));
      let s: HandState = createHand({ handId: `n${h}`, seats, buttonSeat: randomInt(rng, n), sb: 10, bb: 20 }, rng);
      for (let guard = 0; guard < 60 && s.street !== 'COMPLETE'; guard += 1) {
        if (s.street === 'RUNOUT') {
          s = advanceRunout(s).state;
          continue;
        }
        const seat = s.toAct!;
        const l = legalActions(s, seat)!;
        for (const decision of HOSTILE) {
          const a = nearestLegal(decision, l);
          try {
            applyAction(s, { seat, ...a });
          } catch {
            rejected.push(`${JSON.stringify(decision)} -> ${JSON.stringify(a)} with ${JSON.stringify(l)}`);
          }
          checked += 1;
        }
        s = applyAction(s, { seat, ...nearestLegal(HOSTILE[randomInt(rng, HOSTILE.length)]!, l) }).state;
      }
    }
    expect(rejected.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(50_000);
  });
});
