// Story 3-1 AC-2 (SS16-AC1, US27 AC1-AC5 engine part, SC4): the after-hand bot reveal assembled from the sealed bot
// memory. A friend room — host (seat 0), guest c1 (seat 1), LLM bots at seats 2 and 3 — where bot 2 folds preflop and
// the guest folds: every bot dealt in is revealed (folded ones too), no human ever, the same array for every viewer,
// nothing while the hand runs, nothing for a voided hand, and the next countdown is 8,000 ms (DV5).
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import type { MetricsLite } from '../../src/protocol/view-types';
import type { TableBotDecision, Viewer } from '../../src/table/state';
import { collectCardLeaks } from '../helpers/card-leak';
import { Friend } from '../helpers/friend';
import { REVEAL_COUNTDOWN_MS, llmBot, practice } from '../helpers/table';
import { legalActions } from '../../src/hand/legal';

const METRICS: MetricsLite = { equity: 0.41, opponents: 3, method: 'mc', samples: 1000, halfWidth95: 0.03, exact: false, potOdds: [150, 100], required: 0.4, spr: null, position: 'BTN', inPosition: null };

/** Host + c1 + two LLM bots; bots answer from `script`, humans fold (c1) or check/call (host). */
function room(script: (seat: number, n: number) => TableBotDecision) {
  const f = new Friend({ seatCount: 4 }, 'reveal');
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Claude') });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Gemini', { provider: 'gemini', model: 'gemini-3.8-flash', style: 'tight' }) });
  f.bots = 'manual';
  f.cmd({ t: 'START' });
  const count = new Map<number, number>();
  const step = (): void => {
    const hand = f.table.hand!;
    const seat = hand.toAct!;
    if (seat === 0) f.act(legalActions(hand, 0)!.check ? 'check' : 'call');
    else if (seat === 1) f.guestAct('c1', 'fold');
    else {
      const n = (count.get(seat) ?? 0) + 1;
      count.set(seat, n);
      f.answerBot(f.table.pendingBot!.reqId, script(seat, n));
      f.advance(1500); // the thinking delay (DV25)
    }
  };
  return { f, step };
}

const script = (seat: number, n: number): TableBotDecision =>
  seat === 2
    ? { action: 'fold', amount: null, thought: 'Too weak to continue.', metrics: METRICS, chat: null }
    : { action: 'call', amount: null, thought: `Calling, step ${n}.`, metrics: { ...METRICS, method: 'exact', samples: null, halfWidth95: null, exact: true }, chat: n === 1 ? 'I am in.' : null };

describe('AC-2 bot reveal at hand end (D16)', () => {
  it('every bot dealt in is revealed (the preflop folder too), humans never; same reveal for every viewer; nothing mid-hand', () => {
    const { f, step } = room(script);
    const viewers: Viewer[] = [{ kind: 'seat', seat: 0 }, { kind: 'seat', seat: 1 }, { kind: 'bot', seat: 3 }];
    for (let guard = 0; guard < 60 && f.table.phase === 'IN_HAND'; guard += 1) {
      for (const v of viewers) {
        const view = projectView(f.table, v);
        expect(view.result).toBeNull(); // no reveal while the hand is played (US27 AC3)
        expect(JSON.stringify(view)).not.toContain('Calling, step'); // no thought either
      }
      if (f.table.hand!.street === 'RUNOUT') f.advance(1000);
      else step();
    }
    expect(f.table.phase).toBe('BETWEEN_HANDS');
    const hand = f.table.hand!;
    const reveals = projectView(f.table, viewers[0]!).result!.botReveals;
    expect(reveals.map((r) => r.seat)).toEqual([2, 3]);
    for (const v of viewers) expect(projectView(f.table, v).result!.botReveals).toEqual(reveals);
    const cardsOf = (seat: number) => hand.seats.find((p) => p.seat === seat)!.hole.map(cardString);
    expect(reveals[0]).toMatchObject({ seat: 2, name: 'Claude', engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', style: 'balanced', holeCards: cardsOf(2), chat: [] });
    expect(reveals[0]!.decisions).toEqual([
      { actionIndex: hand.actions.find((a) => a.seat === 2 && a.type === 'fold')!.i, street: 'PREFLOP', action: 'fold', amount: expect.any(Number), thought: 'Too weak to continue.', metrics: METRICS, fallback: false, fallbackCode: null },
    ]);
    const d3 = reveals[1]!.decisions;
    expect(d3.length).toBeGreaterThanOrEqual(1);
    expect(d3.map((d) => d.actionIndex)).toEqual(hand.actions.filter((a) => a.seat === 3 && a.type !== 'post_sb' && a.type !== 'post_bb').map((a) => a.i));
    for (const d of d3) expect(d.metrics).toMatchObject({ method: 'exact', exact: true, samples: null, halfWidth95: null });
    expect(reveals[1]!.chat).toEqual([{ actionIndex: d3[0]!.actionIndex, text: 'I am in.' }]);
    // The folded human's cards are in no view, reveal or result (SC4).
    for (const v of viewers) {
      const view = projectView(f.table, v);
      expect(() => verifyView(view, f.table, v)).not.toThrow();
      const shown = hand.result!.showdown.flatMap((x) => cardsOf(x.seat)); // a showdown shows the live hands (R12)
      expect(hand.result!.showdown.map((x) => x.seat)).not.toContain(1);
      const allowed = new Set([...hand.board.map(cardString), ...cardsOf(2), ...cardsOf(3), ...shown, ...(v.kind === 'seat' ? cardsOf(v.seat) : [])]);
      expect(collectCardLeaks(view, allowed)).toEqual([]);
    }
    expect(projectView(f.table, viewers[0]!).room.countdownMs).toBe(REVEAL_COUNTDOWN_MS); // DV5 with reveals
  });

  it('the memory is emptied when the next hand starts; a hand voided by close now reveals nothing', () => {
    const { f, step } = room(script);
    for (let guard = 0; guard < 60 && f.table.phase === 'IN_HAND'; guard += 1) (f.table.hand!.street === 'RUNOUT' ? f.advance(1000) : step());
    f.advance(REVEAL_COUNTDOWN_MS);
    expect(f.table.phase).toBe('IN_HAND');
    expect(f.table.bots).toEqual({ seats: {}, reveals: null });
    step(); // one more decision in the new hand
    f.cmd({ t: 'CLOSE', mode: 'now' });
    expect(f.table.phase).toBe('CLOSED');
    expect(f.table.hand!.street).toBe('VOIDED');
    expect(f.table.bots.reveals).toBeNull();
    expect(projectView(f.table, { kind: 'seat', seat: 0 }).result).toBeNull();
  });

  it('rule bots (no key) are revealed in the same shape, and a room without bots keeps the 5,000 ms countdown', () => {
    const p = practice(2, { seatCount: 3 }, 'rule-reveal');
    p.cmd({ t: 'START' });
    p.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    const reveals = projectView(p.table, { kind: 'seat', seat: 0 }).result!.botReveals;
    expect(reveals.map((r) => r.seat)).toEqual([1, 2]);
    for (const r of reveals) expect(r).toMatchObject({ engine: 'rule', provider: null, model: null, decisions: expect.any(Array), chat: [] });
    expect(projectView(p.table, { kind: 'seat', seat: 0 }).room.countdownMs).toBe(REVEAL_COUNTDOWN_MS);
    const humans = new Friend({ seatCount: 2 }, 'no-bots');
    humans.hello('c1');
    humans.cmd({ t: 'START' });
    for (let guard = 0; guard < 20 && humans.table.phase === 'IN_HAND'; guard += 1) {
      const toAct = humans.table.hand!.toAct;
      if (toAct === 0) humans.act('fold');
      else humans.guestAct('c1', 'fold');
    }
    const v = projectView(humans.table, { kind: 'seat', seat: 0 });
    expect(v.result!.botReveals).toEqual([]);
    expect(v.room.countdownMs).toBe(5000);
  });

  // Thomas R2 m-3: W.BOT_RESULT.reason reaches the table uncut (parseLlmAnswer does not check its length), so this cut
  // is the only one. Without it a 300-code-point thought would make every guest reject the whole end view
  // (validateEnvelope: thought <= 200).
  it('a thought longer than thoughtMaxLen is kept as its first 200 code points (a surrogate pair never split)', () => {
    const long = `${'思'.repeat(150)}${'😀'.repeat(150)}`; // 300 code points, 450 UTF-16 units
    const { f, step } = room((seat, n) => ({ ...script(seat, n), thought: long }));
    for (let guard = 0; guard < 60 && f.table.phase === 'IN_HAND'; guard += 1) {
      if (f.table.hand!.street === 'RUNOUT') f.advance(1000);
      else step();
    }
    const thoughts = projectView(f.table, { kind: 'seat', seat: 1 }).result!.botReveals.flatMap((r) => r.decisions.map((d) => d.thought));
    expect(thoughts.length).toBeGreaterThan(0);
    for (const t of thoughts) expect(t).toBe(`${'思'.repeat(150)}${'😀'.repeat(50)}`);
  });

  // Michael R2 SEC-R2-06: verifyView walks cards only, so a thought could leave inside a reveal before the hand ends
  // or inside an ArenaView sent to a player. Each reveal/arena below holds only cards the viewer may see (its own), so
  // only the shape checks can stop them.
  it('verifyView blocks bot thoughts outside their two carriers: a reveal mid-hand, an ArenaView for a player', () => {
    const { f } = room(script);
    const viewer: Viewer = { kind: 'seat', seat: 0 };
    const view = projectView(f.table, viewer);
    expect(f.table.hand!.street).toBe('PREFLOP');
    verifyView(view, f.table, viewer);
    const own = view.me.holeCards!;
    const reveal = { seat: 0, name: 'x', engine: 'llm', provider: null, model: null, style: 'balanced', holeCards: own, decisions: [{ actionIndex: 0, street: 'PREFLOP', action: 'call', amount: 100, thought: 'my secret plan', metrics: null, fallback: false, fallbackCode: null }], chat: [] };
    const early = { ...view, result: { handId: view.hand!.handId, pots: [], returned: [], showdown: [], endStacks: [], botReveals: [reveal] } } as unknown as typeof view;
    expect(() => verifyView(early, f.table, viewer)).toThrowError(expect.objectContaining({ code: 'E-PROJ-LEAK-BLOCKED' }));
    const arena = { ...view, arena: { bots: [{ seat: 0, holeCards: own, thoughts: [{ actionIndex: 0, street: 'PREFLOP', text: 'my secret plan', fallback: false, metrics: null }] }] } } as unknown as typeof view;
    expect(() => verifyView(arena, f.table, viewer)).toThrowError(expect.objectContaining({ code: 'E-PROJ-LEAK-BLOCKED' }));
  });
});
