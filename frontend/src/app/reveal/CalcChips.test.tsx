// CalcChips (components.md 5.3) — the SC4 render table, one place for every screen that reuses it (3-3 reveal, arena
// feed; 4-3 review; 5-3 demo): MS-R2-5 / C12 "no estimated win chance without its badge". en and ja.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MetricsLite } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { CalcChips } from './CalcChips';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const BASE: MetricsLite = {
  equity: 0.241,
  opponents: 2,
  method: 'mc',
  samples: 1000,
  halfWidth95: 0.0237,
  exact: false,
  potOdds: [550, 300],
  required: 0.353,
  spr: 4.25,
  position: 'BTN',
  inPosition: true,
};
const T = 'calc';
const value = () => screen.getByTestId(`${T}Win`).textContent;
const badge = () => screen.queryByTestId(`${T}WinBadge`)?.textContent ?? null;
const chips = () => [...screen.getByTestId(T).children].map((li) => li.textContent);
const hidden = () => screen.getByTestId(T).querySelector('.sr-only')?.textContent;

describe.each([
  ['en', { estimate: 'Estimate ±2.4%', noHw: 'Estimate', vs: 'vs 2 random hands', win: 'Win chance', srMc: 'Win chance about 24.1 percent, estimate, usually within 2.4 points', srExact: 'Win chance 41.2 percent, exact', srNoHw: 'Win chance about 24.1 percent, estimate' }],
  ['ja', { estimate: '推定 ±2.4%', noHw: '推定', vs: 'ランダムな2つの手札に対して', win: '勝率', srMc: '勝率 約24.1パーセント、推定値、誤差はおおむね2.4ポイント以内', srExact: '勝率 41.2パーセント、正確な値', srNoHw: '勝率 約24.1パーセント、推定値' }],
] as const)('CalcChips SC4 renders (%s)', (lang, w) => {
  it('mc 0.241 ±0.0237 -> "≈24.1%" + "Estimate ±2.4%"; the value and badge are hidden from AT, one sentence is read', () => {
    renderI18n(<CalcChips metrics={BASE} testId={T} />, lang);
    expect(value()).toBe('≈24.1%');
    expect(badge()).toBe(w.estimate);
    expect(screen.getByTestId(`${T}Win`).getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByTestId(`${T}WinBadge`).getAttribute('aria-hidden')).toBe('true');
    expect(hidden()).toBe(w.srMc);
    expect(chips()[0]).toContain(w.win); // the Win chip is always there (C12)
  });

  it('exact -> the value alone: no "≈", no badge, no tooltip', () => {
    renderI18n(<CalcChips metrics={{ ...BASE, method: 'exact', exact: true, equity: 0.412, samples: null, halfWidth95: null }} testId={T} />, lang);
    expect(value()).toBe('41.2%');
    expect(screen.getByTestId(T).textContent).not.toContain('≈');
    expect(badge()).toBeNull();
    expect(screen.queryByTestId(`${T}WinTip`)).toBeNull();
    expect(hidden()).toBe(w.srExact);
  });

  it('halfWidth95 null -> "Estimate" without ±', () => {
    renderI18n(<CalcChips metrics={{ ...BASE, halfWidth95: null }} testId={T} />, lang);
    expect(value()).toBe('≈24.1%');
    expect(badge()).toBe(w.noHw);
    expect(screen.getByTestId(T).textContent).not.toContain('±');
    expect(hidden()).toBe(w.srNoHw);
  });

  it('no `method` (an old record) -> drawn as an estimate', () => {
    const { method: _m, ...old } = BASE;
    renderI18n(<CalcChips metrics={old as MetricsLite} testId={T} />, lang);
    expect(value()).toBe('≈24.1%');
    expect(badge()).toBe(w.estimate);
  });

  it('"vs {n} random hands" uses metrics.opponents (F-JN-01), every chip in order', () => {
    renderI18n(<CalcChips metrics={BASE} testId={T} />, lang);
    expect(chips()[1]).toBe(w.vs);
    expect(chips()).toHaveLength(6); // win · vs · pot odds · needed · SPR · position
    expect(chips()[2]).toContain('1.8 : 1');
    expect(chips()[3]).toContain('35.3%');
    expect(chips()[4]).toContain('4.3');
    expect(chips()[5]).toContain('BTN');
  });
});

describe('CalcChips details', () => {
  it('estimate tooltip only when `samples` is known (samples 1000 -> tip; null -> none)', () => {
    vi.useFakeTimers();
    renderI18n(<CalcChips metrics={BASE} testId={T} />);
    const tip = screen.getByTestId(`${T}WinTip`);
    fireEvent.pointerMove(tip, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getAllByText('Estimated from 1,000 random boards — usually within ±2.4 points.').length).toBeGreaterThan(0);
    cleanup();
    renderI18n(<CalcChips metrics={{ ...BASE, samples: null }} testId={T} />);
    expect(screen.queryByTestId(`${T}WinTip`)).toBeNull();
    expect(badge()).toBe('Estimate ±2.4%');
  });

  it('null pot odds / needed / SPR are left out; position without in/out is the label alone', () => {
    renderI18n(<CalcChips metrics={{ ...BASE, potOdds: null, required: null, spr: null, inPosition: null }} testId={T} />);
    expect(chips()).toEqual(['Win chance≈24.1%Estimate ±2.4%Win chance about 24.1 percent, estimate, usually within 2.4 points', 'vs 2 random hands', 'BTN']);
  });

  it('compact (arena feed): Win and "vs n" only — mc keeps "≈" and the badge', () => {
    renderI18n(<CalcChips metrics={BASE} compact testId={T} />);
    expect(chips()).toHaveLength(2);
    expect(value()).toBe('≈24.1%');
    expect(badge()).toBe('Estimate ±2.4%');
  });
});
