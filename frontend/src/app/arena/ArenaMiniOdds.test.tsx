// ArenaMiniOdds (3-3 AC-15, Q2-009, C12): the bot's last decision's win chance — the three SC4 badge cases (the
// margin only in the hidden sentence and the tooltip), and a dash when there is no decision yet or the decision has no metrics.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MetricsLite, PlayerView } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { fakeView } from '../testing/table-fixtures';
import { ArenaMiniOdds } from './ArenaMiniOdds';

afterEach(cleanup);

const M: MetricsLite = { equity: 0.241, opponents: 2, method: 'mc', samples: 1000, halfWidth95: 0.0237, exact: false, potOdds: null, required: null, spr: null, position: 'BTN', inPosition: null };
const base = fakeView('arena');
/** The fake arena view with seat 2's thoughts replaced (one decision with `metrics`, or none). */
const arena = (metrics: MetricsLite | null, thoughts = true): PlayerView => ({
  ...base,
  arena: { bots: [{ seat: 2, holeCards: ['Ah', 'Kd'], thoughts: thoughts ? [{ actionIndex: 3, street: 'FLOP', text: 'x', fallback: metrics === null, metrics }] : [] }] },
});
const value = () => screen.getByTestId('A-02.oddsValue2').textContent;
const badge = () => screen.queryByTestId('A-02.oddsValue2Badge')?.textContent ?? null;

describe('ArenaMiniOdds (C12 badge cases)', () => {
  it.each([
    ['en', 'Estimate', 'about 24.1 percent, estimate, usually within 2.4 points', '41.2 percent, exact'],
    ['ja', '推定', '約24.1パーセント、推定値、誤差はおおむね2.4ポイント以内', '41.2パーセント、正確な値'],
  ] as const)('%s: mc -> "≈24.1%" + "Estimate", its margin read out · exact -> value only · hw null -> no margin at all', (lang, est, srMc, srExact) => {
    renderI18n(<ArenaMiniOdds view={arena(M)} seat={2} />, lang);
    expect(value()).toBe('≈24.1%');
    expect(badge()).toBe(est);
    expect(screen.getByTestId('A-02.odds2').textContent).toContain(srMc);
    cleanup();
    renderI18n(<ArenaMiniOdds view={arena({ ...M, method: 'exact', exact: true, equity: 0.412, samples: null, halfWidth95: null })} seat={2} />, lang);
    expect(value()).toBe('41.2%');
    expect(screen.getByTestId('A-02.odds2').textContent).not.toContain('≈');
    expect(badge()).toBeNull();
    expect(screen.getByTestId('A-02.odds2').textContent).toContain(srExact);
    cleanup();
    renderI18n(<ArenaMiniOdds view={arena({ ...M, halfWidth95: null })} seat={2} />, lang);
    expect(badge()).toBe(est);
    expect(screen.getByTestId('A-02.odds2').textContent).not.toContain('±');
  });

  it('a dash as tall as the line before the first decision and for one without metrics, so the plate never changes height', () => {
    renderI18n(<ArenaMiniOdds view={arena(M)} seat={2} />);
    const line = screen.getByTestId('A-02.odds2').className;
    for (const view of [arena(M, false), arena(null)]) {
      cleanup();
      const { container } = renderI18n(<ArenaMiniOdds view={view} seat={2} />);
      expect(screen.queryByTestId('A-02.odds2')).toBeNull();
      const dash = container.querySelector('[aria-hidden="true"]')!;
      expect(dash.textContent).toBe('—');
      expect(dash.className).toContain(line);
    }
  });

  // Lead R2-L2: at COMPLETE the arena field is empty and the hand's decisions are in result.botReveals; the panel keeps
  // the bot's last decision through the hand's end instead of blanking.
  it('hand end (arena thoughts empty, decisions in result.botReveals): the last decision\'s value stays', () => {
    const done: PlayerView = {
      ...arena(null, false),
      result: {
        handId: base.hand!.handId,
        pots: [],
        returned: [],
        showdown: [],
        endStacks: [],
        botReveals: [
          {
            seat: 2,
            name: 'Sora',
            engine: 'rule',
            provider: null,
            model: null,
            style: 'balanced',
            holeCards: ['Ah', 'Kd'],
            decisions: [
              { actionIndex: 3, street: 'FLOP', action: 'check', amount: 0, thought: 'a', metrics: { ...M, equity: 0.1 }, fallback: false, fallbackCode: null },
              { actionIndex: 9, street: 'RIVER', action: 'call', amount: 400, thought: 'b', metrics: M, fallback: false, fallbackCode: null },
            ],
            chat: [],
          },
        ],
      },
    };
    renderI18n(<ArenaMiniOdds view={done} seat={2} />);
    expect(value()).toBe('≈24.1%');
  });
});
