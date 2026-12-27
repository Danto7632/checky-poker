// Play comfort 1, 2, 3, 8, 9: turn alert (title + chime), wake lock, Deal now, the free-check question, hand ranks.
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LegalActions, PlayerView } from '@checky/engine/protocol';
import type { ReactNode } from 'react';
import * as sounds from '../audio/sounds';
import { I18nProvider } from '../i18n/useT';
import { renderI18n } from '../testing/render';
import { fakeView, renderWithActions, stubActions } from '../testing/table-fixtures';
import { SpectatorBar } from '../arena/SpectatorBar';
import { ActionBar } from './ActionBar';
import { BottomSlot } from './BottomSlot';
import { HandResult } from './HandResult';
import { BetweenHandsCountdown } from './BetweenHandsCountdown';
import { HAND_RANKS, HandRanksEntry } from './HandRanks';
import { useTurnAlert, useWakeLock } from './usePlayComfort';
import { editedClient, patchView } from '../testing/table-fixtures';
import { TableScreen } from './TableScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sounds.resetEffectsForTest();
});

const CHECKABLE: LegalActions = { fold: true, check: true, call: null, bet: { min: 100, max: 500 }, raise: null, allIn: { to: 500 }, reopened: true };
const FACING: LegalActions = { fold: true, check: false, call: { amount: 100, to: 100 }, bet: null, raise: null, allIn: { to: 500 }, reopened: true };

function bar(legal: LegalActions, onAct = vi.fn(() => Promise.resolve({ ok: true as const }))) {
  renderWithActions(<ActionBar legal={legal} seat={0} pot={300} myBet={0} bb={100} turn={null} turnKey="k" onAct={onAct} />);
  return onAct;
}

describe('8 free-check question', () => {
  it('asks before folding when checking is free; Check checks', () => {
    const onAct = bar(CHECKABLE);
    fireEvent.click(screen.getByTestId('T-01.fold'));
    expect(onAct).not.toHaveBeenCalled();
    expect(screen.getByText('You can check for free')).toBeTruthy();
    fireEvent.click(screen.getByTestId('T-12.check'));
    expect(onAct).toHaveBeenCalledWith({ seat: 0, type: 'check' });
  });

  it('Fold anyway folds', () => {
    const onAct = bar(CHECKABLE);
    fireEvent.click(screen.getByTestId('T-01.fold'));
    fireEvent.click(screen.getByTestId('T-12.fold'));
    expect(onAct).toHaveBeenCalledWith({ seat: 0, type: 'fold' });
  });

  it('the fold shortcut asks too', () => {
    const onAct = bar(CHECKABLE);
    fireEvent.keyDown(window, { key: 'f' });
    expect(onAct).not.toHaveBeenCalledWith({ seat: 0, type: 'fold' });
  });

  it('facing a bet, fold goes at once', () => {
    const onAct = bar(FACING);
    fireEvent.click(screen.getByTestId('T-01.fold'));
    expect(screen.queryByTestId('T-12.dialog')).toBeNull();
    expect(onAct).toHaveBeenCalledWith({ seat: 0, type: 'fold' });
  });
});

function betweenHands(): PlayerView {
  const v = fakeView('practice-my-turn');
  return { ...v, room: { ...v.room, phase: 'BETWEEN_HANDS', paused: false, countdownMs: 5000 } };
}

describe('3 Deal now', () => {
  it('is beside the countdown for practice / host and calls dealNow', () => {
    const dealNow = vi.fn();
    renderWithActions(<BetweenHandsCountdown view={betweenHands()} />, { ...stubActions(), dealNow });
    fireEvent.click(screen.getByTestId('T-01.dealNow'));
    expect(dealNow).toHaveBeenCalledTimes(1);
  });

  it('is not offered to a guest or without the command', () => {
    renderWithActions(<BetweenHandsCountdown view={betweenHands()} />, { ...stubActions({ role: 'guest' }), dealNow: vi.fn() });
    expect(screen.queryByTestId('T-01.dealNow')).toBeNull();
    cleanup();
    renderWithActions(<BetweenHandsCountdown view={betweenHands()} />);
    expect(screen.queryByTestId('T-01.dealNow')).toBeNull();
  });
});

describe('9 Hand ranks', () => {
  it('lists the nine hands best first, five cards each', () => {
    renderI18n(<HandRanksEntry />);
    fireEvent.click(screen.getByTestId('T-05.handRanks'));
    const sheet = screen.getByTestId('T-13.sheet');
    const rows = sheet.querySelectorAll('[data-testid="T-13.rank"]');
    expect(rows).toHaveLength(9);
    expect(rows[0]!.textContent).toContain('Straight flush');
    expect(rows[8]!.textContent).toContain('High card');
    expect(HAND_RANKS.every((r) => r.cards.length === 5)).toBe(true);
  });
});

describe('1 turn alert', () => {
  it('sets the title on my turn, restores it after, chimes once per turn', () => {
    const chime = vi.spyOn(sounds, 'playTurnChime');
    document.title = 'Checky Poker';
    const { rerender } = renderHook((p: { mine: boolean; key: string }) => useTurnAlert(p.mine, p.key), {
      initialProps: { mine: false, key: 'a' },
      wrapper: ({ children }: { children: ReactNode }) => <I18nProvider lang="en">{children}</I18nProvider>,
    });
    expect(document.title).toBe('Checky Poker');
    rerender({ mine: true, key: 'b' });
    expect(document.title).toBe('Your turn · Checky Poker');
    expect(chime).toHaveBeenCalledTimes(1);
    rerender({ mine: false, key: 'b' });
    expect(document.title).toBe('Checky Poker');
    rerender({ mine: true, key: 'c' });
    expect(chime).toHaveBeenCalledTimes(2);
  });

  it('the chime is silent while muted and never throws without WebAudio', () => {
    expect(() => sounds.playTurnChime()).not.toThrow();
  });

  // iOS: a context runs only once resume() was called inside a gesture; until then resume() stays pending.
  describe('on iOS', () => {
    let inGesture = false;
    let rung = 0;
    class IosContext {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      waiting: (() => void)[] = [];
      resume() {
        if (!inGesture) return new Promise<void>((done) => this.waiting.push(done));
        this.state = 'running';
        for (const done of this.waiting.splice(0)) done();
        return Promise.resolve();
      }
      /** What is started while the context waits is heard when it runs at last. */
      sound(play: () => void) {
        if (this.state === 'running') play();
        else this.waiting.push(play);
      }
      createGain() {
        return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: (x: unknown) => x };
      }
      createOscillator() {
        return { frequency: { value: 0 }, connect: (x: unknown) => x, start: () => this.sound(() => (rung += 1)), stop: vi.fn() };
      }
    }
    const tap = () => {
      inGesture = true;
      sounds.unlockEffects();
      inGesture = false;
    };
    beforeEach(() => {
      rung = 0;
      sounds.resetEffectsForTest();
      vi.stubGlobal('AudioContext', IosContext);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      sounds.resetEffectsForTest();
    });

    it('a tap long before the turn is enough for the chime to be heard', () => {
      sounds.setEffectsLevel(1);
      tap();
      sounds.playTurnChime();
      expect(rung).toBe(2);
    });

    it('a chime that was held back is not rung at the tap that comes after the turn', async () => {
      vi.useFakeTimers();
      sounds.setEffectsLevel(1);
      sounds.playTurnChime();
      vi.setSystemTime(Date.now() + 5000);
      tap();
      await vi.advanceTimersByTimeAsync(0);
      expect(rung).toBe(0);
      sounds.playTurnChime();
      expect(rung).toBe(2);
    });

    it('muted: a tap makes no context', () => {
      const made = vi.fn();
      vi.stubGlobal('AudioContext', class { constructor() { made(); } });
      tap();
      expect(made).not.toHaveBeenCalled();
    });
  });
});

describe('2 wake lock', () => {
  const show = (state: DocumentVisibilityState) => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const lock = (request: () => Promise<unknown>) => Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('requests the screen lock while running, again when the tab comes back, releases on stop', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ release }));
    lock(request);
    const { rerender } = renderHook((p: { on: boolean }) => useWakeLock(p.on), { initialProps: { on: true } });
    await act(async () => undefined);
    expect(request).toHaveBeenCalledWith('screen');
    show('hidden');
    show('visible');
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(2);
    rerender({ on: false });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('refused without a tap (iOS): the next tap asks again, once, and a held lock is not asked for again', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn<() => Promise<unknown>>(() => Promise.reject(new DOMException('no tap', 'NotAllowedError')));
    lock(request);
    const { unmount } = renderHook(() => useWakeLock(true));
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockImplementation(() => Promise.resolve({ release }));
    fireEvent.pointerUp(document.body);
    fireEvent.click(document.body);
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(2);
    fireEvent.click(document.body);
    await act(async () => undefined);
    expect(request).toHaveBeenCalledTimes(2);
    unmount();
    expect(release).toHaveBeenCalledTimes(1);
    fireEvent.click(document.body);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('is silent when unsupported', () => {
    expect(() => renderHook(() => useWakeLock(true))).not.toThrow();
  });
});

describe('3 Deal now (arena)', () => {
  it('the spectator bar offers it between hands only', () => {
    const v = fakeView('arena');
    const onDealNow = vi.fn();
    const cb = { onPause: vi.fn(), onResume: vi.fn(), onLeave: vi.fn(), onDealNow };
    const { rerender } = renderI18n(<SpectatorBar view={v} away={false} {...cb} />);
    expect(screen.queryByTestId('T-01.dealNow')).toBeNull();
    rerender(<SpectatorBar view={{ ...v, room: { ...v.room, phase: 'BETWEEN_HANDS', paused: false, countdownMs: 5000 } }} away={false} {...cb} />);
    fireEvent.click(screen.getByTestId('T-01.dealNow'));
    expect(onDealNow).toHaveBeenCalledTimes(1);
  });
});

describe('4 Skip to the end', () => {
  it('the bottom slot shows the skip button where nothing else is', () => {
    const v = fakeView('practice-my-turn');
    const onSkip = vi.fn();
    renderWithActions(<BottomSlot view={v} notices={[]} act={null} pre={null} skip={<button type="button" onClick={onSkip} data-testid="T-01.fastForward">skip</button>} />);
    expect(screen.getByTestId('T-01.slot').dataset.mode).toBe('next');
    fireEvent.click(screen.getByTestId('T-01.fastForward'));
    expect(onSkip).toHaveBeenCalled();
  });

  it('the Check/Fold row wins over it', () => {
    renderWithActions(<BottomSlot view={fakeView('practice-my-turn')} notices={[]} act={null} pre={<span data-testid="pre" />} skip={<span data-testid="T-01.fastForward" />} />);
    expect(screen.queryByTestId('T-01.fastForward')).toBeNull();
  });
});

describe('5 compact result on phones', () => {
  it('the live result is compact with a chevron that opens the details', () => {
    const v = fakeView('practice-busted');
    expect(v.result).not.toBeNull();
    renderWithActions(<HandResult view={v} />);
    const panel = screen.getByTestId('T-02.result');
    expect(panel.dataset.compact).toBe('true');
    const more = screen.getByTestId('T-02.resultMore');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(screen.getByTestId('T-02.resultMore').getAttribute('aria-expanded')).toBe('true');
    expect(panel.dataset.compact).toBe('false');
  });
});

describe('TableScreen wiring', () => {
  const common = { computeMetrics: undefined, liveOdds: false, onLiveOdds: vi.fn(), onLeave: vi.fn(), onRestart: vi.fn() };

  it('practice between hands: Deal now -> client.dealNow()', () => {
    const client = editedClient('practice-my-turn', (snap) => ({ ...snap, view: patchView(betweenHands(), { me: { legal: null }, result: null }) }));
    renderI18n(<TableScreen client={client} {...common} />);
    fireEvent.click(screen.getByTestId('T-01.dealNow'));
    expect(client.calls.filter((c) => c.method === 'dealNow')).toHaveLength(1);
  });

  it('practice, I folded while the hand runs: Skip to the end -> client.fastForward()', () => {
    const client = editedClient('practice-my-turn', (snap) => {
      const v = snap.view!;
      const seats = v.seats.map((s) => (s.occupant?.isMe && s.occupant.inHand ? { ...s, occupant: { ...s.occupant, inHand: { ...s.occupant.inHand, folded: true } } } : s));
      return { ...snap, view: patchView(v, { seats, me: { legal: null, holeCards: null } }) };
    });
    renderI18n(<TableScreen client={client} {...common} />);
    fireEvent.click(screen.getByTestId('T-01.fastForward'));
    expect(client.calls.filter((c) => c.method === 'fastForward')).toHaveLength(1);
  });

  it('the menu sheet is titled "Table menu" and lists Hand ranks', async () => {
    const client = editedClient('practice-my-turn', (snap) => snap);
    renderI18n(<TableScreen client={client} {...common} />);
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(sheet.textContent).toContain('Table menu');
    expect(screen.getByTestId('T-05.handRanks')).toBeTruthy();
  });
});
