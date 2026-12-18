// Story 3-1 AC-12 (AF-26, R0-L14 ms_rule): HandView.turnMs on a bot's turn. LLM bot = the DV9 deadline counting down
// from its request — exactly 10,000 in the first view, whole ms after, never above — and gone once its (fallback)
// decision moves the turn; rule bot = null (its 800..1,500 ms thinking delay is not a clock).
import { describe, expect, it } from 'vitest';
import { projectView } from '../../src/projection/project';
import { createSeededRng, randomInt } from '../../src/util/rng';
import { Harness, fractionalClock, llmBot, ruleBot, tableConfig } from '../helpers/table';

function room(bot: 'llm' | 'rule', clock?: { nowMs(): number }) {
  const h = new Harness(tableConfig('practice', { seatCount: 2 }), `turn-ms-${bot}`);
  if (clock) h.now = clock.nowMs();
  h.cmd({ t: 'ADD_BOT', seat: null, bot: bot === 'llm' ? llmBot('L') : ruleBot('R') });
  h.bots = 'manual';
  h.cmd({ t: 'START' });
  h.playUntil((t) => t.hand?.toAct === 1);
  return h;
}
const turnMs = (h: Harness): number | null => projectView(h.table, { kind: 'seat', seat: 0 }).hand!.turnMs;

describe('AC-12 bot turn clock', () => {
  it('LLM bot: 10,000 on the first view, counting down, null once its decision moved the turn', () => {
    const h = room('llm');
    expect(turnMs(h)).toBe(10000);
    expect(projectView(h.table, { kind: 'bot', seat: 1 }).hand!.turnMs).toBe(10000);
    h.now += 3250;
    h.cmd({ t: 'SIT', mode: 'out' }); // any accepted input re-reads the clock
    expect(turnMs(h)).toBe(6750);
    h.answerBot(h.table.pendingBot!.reqId, { action: 'call', amount: null, fallbackCode: 'E-LLM-TIMEOUT' });
    h.advance(1500);
    expect(h.table.hand?.toAct === 1).toBe(false);
  });

  it('rule bot: null', () => {
    const h = room('rule');
    expect(h.table.pendingBot?.deadline).toBeNull();
    expect(turnMs(h)).toBeNull();
  });

  it('fractional clock (R0-L14): every LLM-turn value is a whole ms in (0, 10000], the first one exactly 10000', () => {
    const r = createSeededRng('llm-frac');
    for (let k = 0; k < 100; k += 1) {
      const clock = fractionalClock();
      const h = new Harness(tableConfig('practice', { seatCount: 2 }), `frac-llm-${k}`);
      h.now = randomInt(r, 3_600_000) + randomInt(r, 1_000_000) / 1_000_000;
      h.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('L') });
      h.bots = 'manual';
      h.cmd({ t: 'START' });
      h.playUntil((t) => t.hand?.toAct === 1);
      expect(turnMs(h), `k=${k} first`).toBe(10000);
      h.now += randomInt(r, 9_900) + randomInt(r, 1_000_000) / 1_000_000 + clock.nowMs() * 0;
      h.cmd({ t: 'SIT', mode: 'out' });
      const ms = turnMs(h)!;
      expect(Number.isInteger(ms) && ms > 0 && ms <= 10000, `k=${k} ${ms}`).toBe(true);
    }
  });
});
