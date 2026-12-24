// Reveal display summaries (components 5.2): the result chip per revealed bot — won / split / lost / folded (and on
// which street) — and the M-REVEAL total time from the motion tokens (motion-spec 3: <= 1,400 ms with 3 bots, <= 1,540
// with 4, <= 1,600 with 5 or more; reduced motion = 140 ms fades, no stagger).
import { describe, expect, it } from 'vitest';
import type { ActionLogEntry, HandResult } from '@checky/engine/protocol';
import { readRepoFile } from '../testing/node-fs';
import { translate } from '../i18n/useT';
import { chipFormatter } from '../table/format';
import { outcomesFromResult, outcomeText } from './format';
import { revealTotalMs, type MotionTokens } from './timeline';

const log = (seat: number, type: ActionLogEntry['type'], street: ActionLogEntry['street']): ActionLogEntry => ({ i: 0, street, seat, type, to: 0, added: 0 });
const pots = (list: { winners: number[]; shares: number[] }[]): Pick<HandResult, 'pots'> => ({ pots: list.map((p) => ({ kind: 'main', amount: 0, eligible: [], ...p })) });

describe('outcomesFromResult', () => {
  it('won (sum of shares) · split (a shared pot) · lost · folded with the street of the first fold', () => {
    const result = pots([
      { winners: [1, 3], shares: [500, 500] },
      { winners: [3], shares: [800] },
      { winners: [5], shares: [1200] },
    ]);
    const actions = [log(4, 'fold', 'PREFLOP'), log(2, 'call', 'FLOP'), log(6, 'fold', 'TURN'), log(6, 'fold', 'RIVER')];
    expect(outcomesFromResult(result, actions, [2, 3, 4, 5, 6])).toEqual({
      2: { kind: 'lost' },
      3: { kind: 'split', amount: 1300 },
      4: { kind: 'folded', foldedOn: 'PREFLOP' },
      5: { kind: 'won', amount: 1200 },
      6: { kind: 'folded', foldedOn: 'TURN' },
    });
  });

  it('only the seats asked for (people are never in the map)', () => {
    expect(Object.keys(outcomesFromResult(pots([{ winners: [1], shares: [100] }]), [], [3]))).toEqual(['3']);
  });
});

describe('outcomeText (en / ja)', () => {
  const t = (lang: 'en' | 'ja') => (key: Parameters<typeof translate>[1], vars?: Record<string, string>) => translate(lang, key, vars);
  it.each([
    [{ kind: 'won', amount: 2400 } as const, 'Won 2,400', '2,400獲得'],
    [{ kind: 'split', amount: 600 } as const, 'Won 600', '600獲得'],
    [{ kind: 'lost' } as const, 'Lost at showdown', 'ショーダウンで負け'],
    [{ kind: 'folded', foldedOn: 'PREFLOP' } as const, 'Folded before the flop', 'プリフロップでフォールド'],
    [{ kind: 'folded', foldedOn: 'TURN' } as const, 'Folded on the turn', 'ターンでフォールド'],
  ])('%o', (o, en, ja) => {
    expect(outcomeText(o, t('en'), 'en', chipFormatter('chips', null, 'en'))).toBe(en);
    expect(outcomeText(o, t('ja'), 'ja', chipFormatter('chips', null, 'ja'))).toBe(ja);
  });
});

/** The motion tokens as tokens.css declares them, normal and under prefers-reduced-motion. */
function tokens(): { normal: MotionTokens; reduced: MotionTokens } {
  const css = readRepoFile('frontend/src/styles/tokens.css');
  const ms = (block: string, name: string) => Number(new RegExp(`--${name}:\\s*(\\d+)ms`).exec(block)?.[1]);
  const reducedBlock = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const normal = { base: ms(css, 'dur-base'), reveal: ms(css, 'dur-reveal'), slow: ms(css, 'dur-slow'), stagger: ms(css, 'stagger') };
  const pick = (name: keyof MotionTokens, token: string) => (new RegExp(`--${token}:`).test(reducedBlock) ? ms(reducedBlock, token) : normal[name]);
  return { normal, reduced: { base: pick('base', 'dur-base'), reveal: pick('reveal', 'dur-reveal'), slow: pick('slow', 'dur-slow'), stagger: pick('stagger', 'stagger') } };
}

describe('M-REVEAL total time from the tokens (motion-spec 3)', () => {
  const { normal, reduced } = tokens();
  it('reads the tokens (220 / 480 / 320 / 90; reduced 140 / 140 / 140 / 0)', () => {
    expect(normal).toEqual({ base: 220, reveal: 480, slow: 320, stagger: 90 });
    expect(reduced).toEqual({ base: 140, reveal: 140, slow: 140, stagger: 0 });
  });
  it.each([
    [1, 1400],
    [2, 1400],
    [3, 1400],
    [4, 1540],
    [5, 1600],
    [6, 1600],
  ])('%i bots: done by %i ms', (bots, budget) => {
    expect(revealTotalMs(bots, normal)).toBeLessThanOrEqual(budget);
  });
  it('reduced motion: fades only, no stagger — the same short total whatever the count', () => {
    expect(revealTotalMs(3, reduced)).toBe(420);
    expect(revealTotalMs(6, reduced)).toBe(420);
  });
});
