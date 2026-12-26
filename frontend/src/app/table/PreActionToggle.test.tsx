// PreActionToggle (SS9 rule 4, US8 AC5, play comfort 7): one pick of Check/Fold, Check or Call N; sent once on my turn;
// Check is dropped by a bet, Call N by any price change; reset every hand; never bets or raises.
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LegalActions } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { checkOrFold, preActionFor, PreActionToggle, usePreAction, type PreChoice, type PreActionProps } from './PreActionToggle';

afterEach(cleanup);

const CHECKABLE: LegalActions = { fold: true, check: true, call: null, bet: { min: 100, max: 500 }, raise: null, allIn: { to: 500 }, reopened: true };
const FACING: LegalActions = { fold: true, check: false, call: { amount: 100, to: 100 }, bet: null, raise: null, allIn: { to: 500 }, reopened: true };
const FACING_300: LegalActions = { ...FACING, call: { amount: 300, to: 300 } };

type P = Pick<PreActionProps, 'legal' | 'turnKey' | 'toCall'> & { handId?: string };
function setup(initial: P) {
  const onAct = vi.fn();
  const hook = renderHook((p: P) => usePreAction({ handId: p.handId ?? 'h1', seat: 1, onAct, ...p }), { initialProps: initial });
  return { onAct, ...hook };
}

describe('pre-actions', () => {
  it('checkOrFold picks check when legal, fold otherwise', () => {
    expect(checkOrFold(CHECKABLE, 1)).toEqual({ seat: 1, type: 'check' });
    expect(checkOrFold(FACING, 1)).toEqual({ seat: 1, type: 'fold' });
  });

  it('preActionFor never bets or raises and drops picks that no longer fit', () => {
    const picks: PreChoice[] = [{ kind: 'checkFold' }, { kind: 'check' }, { kind: 'call', amount: 100 }];
    for (const legal of [CHECKABLE, FACING, FACING_300]) {
      for (const p of picks) expect(['check', 'fold', 'call', undefined]).toContain(preActionFor(p, legal, 1)?.type);
    }
    expect(preActionFor({ kind: 'check' }, FACING, 1)).toBeNull();
    expect(preActionFor({ kind: 'call', amount: 100 }, FACING_300, 1)).toBeNull();
    expect(preActionFor({ kind: 'call', amount: 100 }, FACING, 1)).toEqual({ seat: 1, type: 'call' });
  });

  it('Check/Fold fires once when my turn arrives, then switches itself off', () => {
    const { result, rerender, onAct } = setup({ legal: null, turnKey: 'h1:1', toCall: 100 });
    act(() => result.current[1]({ kind: 'checkFold' }));
    expect(onAct).not.toHaveBeenCalled();
    rerender({ legal: FACING, turnKey: 'h1:2', toCall: 100 });
    expect(onAct).toHaveBeenCalledTimes(1);
    expect(onAct).toHaveBeenCalledWith({ seat: 1, type: 'fold' });
    expect(result.current[0]).toBeNull();
    rerender({ legal: FACING, turnKey: 'h1:2', toCall: 100 });
    expect(onAct).toHaveBeenCalledTimes(1);
  });

  it('Call N calls when the price is still N', () => {
    const { result, rerender, onAct } = setup({ legal: null, turnKey: 'k1', toCall: 100 });
    act(() => result.current[1]({ kind: 'call', amount: 100 }));
    rerender({ legal: FACING, turnKey: 'k2', toCall: 100 });
    expect(onAct).toHaveBeenCalledWith({ seat: 1, type: 'call' });
  });

  it('Call N is cancelled when the price changes while I wait', () => {
    const { result, rerender, onAct } = setup({ legal: null, turnKey: 'k1', toCall: 100 });
    act(() => result.current[1]({ kind: 'call', amount: 100 }));
    rerender({ legal: null, turnKey: 'k1', toCall: 300 });
    expect(result.current[0]).toBeNull();
    rerender({ legal: FACING_300, turnKey: 'k2', toCall: 300 });
    expect(onAct).not.toHaveBeenCalled();
  });

  it('Check is cancelled when a bet comes', () => {
    const { result, rerender, onAct } = setup({ legal: null, turnKey: 'k1', toCall: 0 });
    act(() => result.current[1]({ kind: 'check' }));
    rerender({ legal: null, turnKey: 'k1', toCall: 100 });
    expect(result.current[0]).toBeNull();
    rerender({ legal: FACING, turnKey: 'k2', toCall: 100 });
    expect(onAct).not.toHaveBeenCalled();
  });

  it('Check sends check when nobody bet', () => {
    const { result, rerender, onAct } = setup({ legal: null, turnKey: 'k1', toCall: 0 });
    act(() => result.current[1]({ kind: 'check' }));
    rerender({ legal: CHECKABLE, turnKey: 'k2', toCall: 0 });
    expect(onAct).toHaveBeenCalledWith({ seat: 1, type: 'check' });
  });

  it('resets on a new hand', () => {
    const { result, rerender } = setup({ legal: null, turnKey: 'k', toCall: 0, handId: 'h1' });
    act(() => result.current[1]({ kind: 'checkFold' }));
    expect(result.current[0]).toEqual({ kind: 'checkFold' });
    rerender({ legal: null, turnKey: 'k', toCall: 0, handId: 'h2' });
    expect(result.current[0]).toBeNull();
  });

  it('shows Check/Fold + Check when free, Check/Fold + Call N when facing a bet; one pick at a time, press again clears', () => {
    const onChange = vi.fn();
    const { rerender } = renderI18n(<PreActionToggle choice={null} toCall={0} onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Before my turn' })).toBeTruthy();
    expect(screen.getByTestId('T-01.preCheckFold')).toBeTruthy();
    expect(screen.getByTestId('T-01.preCheck')).toBeTruthy();
    expect(screen.queryByTestId('T-01.preCall')).toBeNull();
    fireEvent.click(screen.getByTestId('T-01.preCheck'));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'check' });
    rerender(<PreActionToggle choice={{ kind: 'call', amount: 200 }} toCall={200} onChange={onChange} />);
    const call = screen.getByTestId('T-01.preCall');
    expect(call.textContent).toContain('200');
    expect(call.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('T-01.preCheckFold').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(call);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
