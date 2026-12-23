// Story 5-2 AC-8 (R3-L6 coaching cap, Michael R3 I-1): the main-thread time of one coach() call at its worst — the
// full 40 decisions, each a preflop Monte Carlo spot against five opponents (6-handed, nobody folds), which is the
// most expensive metricsAt there is. Everything but the stubbed fetch is the product path (metricsAt display
// precision with createDecisionRng, prompt fit, filter). The line "coach worst: ..." is the measurement ml.md R4
// records; `coach.ts`'s main-thread `ponytail:` quotes it. One run normally, 5 with CHECKY_BENCH=1 (as the other bench
// tests); no time is asserted — the cap is the contract, the time is a record (test runtime, not a phone).
import type { Card } from '@checky/engine/protocol';
import type { HandRecordV1 } from '@checky/engine/record';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replyBody } from '../bot/__tests__/bot-inputs';
import { keys } from '../keys/key-store';
import { coach, COACH_DECISIONS_MAX, COACH_PROMPT_MAX, myDecisions } from './coach';
import { REC } from './__tests__/coach-record';

const RUNS = import.meta.env.CHECKY_BENCH === '1' ? 5 : 1;

/** Six seats, everybody min-raising in turn preflop until I (seat 0) have made 45 decisions, then all-in and calls. */
function sixWayWar(): HandRecordV1 {
  type Entry = HandRecordV1['actions'][number];
  const stack = 40_000;
  const actions: Entry[] = [
    { i: 0, street: 'PREFLOP', seat: 1, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 2, type: 'post_bb', to: 100, added: 100 },
  ];
  const bet = [0, 50, 100, 0, 0, 0];
  let to = 100;
  let seat = 3;
  let mine = 0;
  while (mine < 45) {
    to += 100;
    actions.push({ i: actions.length, street: 'PREFLOP', seat, type: 'raise', to, added: to - bet[seat]! });
    bet[seat] = to;
    if (seat === 0) mine += 1;
    seat = (seat + 1) % 6;
  }
  for (let k = 0; k < 6; k += 1) {
    actions.push({ i: actions.length, street: 'PREFLOP', seat, type: 'allin', to: stack, added: stack - bet[seat]! });
    seat = (seat + 1) % 6;
  }
  const holes: [Card, Card][] = [['Qc', 'Qh'], ['Ad', 'Kd'], ['9s', '9h'], ['Jc', 'Tc'], ['7d', '6d'], ['5s', '4s']];
  return {
    ...REC,
    id: 'coach-bench-six',
    handId: 'coach-bench-six',
    mode: 'practice',
    table: { seatCount: 6, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 1, bbSeat: 2 },
    seats: Array.from({ length: 6 }, (_, s) =>
      s === 0
        ? { seat: 0, kind: 'me' as const, name: 'Mina', bot: null, startStack: stack }
        : { seat: s, kind: 'bot' as const, name: `House ${s + 1}`, bot: { engine: 'rule' as const, provider: null, model: null, label: `House ${s + 1}`, style: 'aggressive' as const }, startStack: stack },
    ),
    me: { seat: 0, holeCards: holes[0]! },
    actions,
    board: ['3h', '8c', 'Ts', '4d', '2s'],
    showdown: holes.map((cards, s) => ({ seat: s, cards, rank: s === 0 ? 'pair' : 'high_card' })),
    pots: [{ kind: 'main', amount: 6 * stack, eligible: [0, 1, 2, 3, 4, 5], winners: [0], shares: [6 * stack] }],
    returned: [],
    endStacks: Array.from({ length: 6 }, (_, s) => ({ seat: s, stack: s === 0 ? 6 * stack : 0 })),
    botReveals: [],
    botChat: [],
  };
}

afterEach(() => {
  keys.wipeAll();
  vi.unstubAllGlobals();
});

describe('coach worst-case main thread (AC-8, I-1)', () => {
  it('40 six-handed preflop Monte Carlo decisions in one call', { timeout: 120_000 }, async () => {
    const rec = sixWayWar();
    expect(myDecisions(rec).length).toBeGreaterThan(COACH_DECISIONS_MAX);
    keys.set('openai', `sk-TEST-${'b3nc'.repeat(6)}`, { remember: false });
    let userLength = 0;
    let decisions = 0;
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      const content = (JSON.parse(init.body as string) as { messages: { role: string; content: string }[] }).messages.find((m) => m.role === 'user')!.content;
      const user = JSON.parse(content) as { decisions: { actionIndex: number; winChance: string }[] };
      userLength = content.length;
      decisions = user.decisions.length;
      const items = user.decisions.map((d) => ({ actionIndex: d.actionIndex, text: `Your win chance was ${d.winChance.split(' ')[0]}.` }));
      return Promise.resolve(new Response(JSON.stringify(replyBody('openai', JSON.stringify({ items }))), { status: 200 }));
    });
    const ms: number[] = [];
    let last = await coach(rec, { provider: 'openai', model: 'gpt-test', lang: 'en' });
    for (let i = 0; i < RUNS; i += 1) {
      const t0 = performance.now();
      last = await coach(rec, { provider: 'openai', model: 'gpt-test', lang: 'en' });
      ms.push(performance.now() - t0);
    }
    expect(decisions).toBe(COACH_DECISIONS_MAX);
    expect(userLength).toBeLessThanOrEqual(COACH_PROMPT_MAX);
    expect('items' in last && last.limited).toEqual({ covered: COACH_DECISIONS_MAX, total: myDecisions(rec).length });
    const sorted = [...ms].sort((a, b) => a - b);
    console.log(
      `coach worst: seats=6 opponents=5 decisions=${decisions} actions=${rec.actions.length} user=${userLength} runs=${RUNS} p50=${sorted[sorted.length >> 1]!.toFixed(0)}ms max=${sorted.at(-1)!.toFixed(0)}ms | ${navigator.userAgent}`,
    );
  });
});
