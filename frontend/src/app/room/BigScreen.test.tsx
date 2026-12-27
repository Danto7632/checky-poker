// Big screen view (ux37 item 12): the room code is always on it, and no hole card is ever drawn, even for a view that
// carries every seat's cards (spectatorCards 'live').
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { fakeView, renderWithActions, stubActions } from '../testing/table-fixtures';
import { BigScreen } from './BigScreen';

const INVITE = { code: 'K7M2Q9XRT4', display: 'K7M2Q-9XRT4', link: 'https://checkypoker.pages.dev/join#K7M2Q9XRT4' };

describe('BigScreen', () => {
  afterEach(cleanup);
  it('shows the room code, its QR and the link, and no hidden card even when the view carries every card', () => {
    const view = { ...fakeView('showdown'), result: null } as ReturnType<typeof fakeView>; // a live watcher's view mid-hand
    const withCards = view.seats.filter((s) => (s.occupant?.inHand?.cards ?? null) !== null).length;
    expect(withCards).toBeGreaterThan(0);
    renderWithActions(<BigScreen view={view} invite={INVITE} onOpenMenu={() => undefined} />, stubActions({ role: 'guest' }));
    expect(screen.getByTestId('T-09.screen')).toBeTruthy();
    expect(screen.getByTestId('T-09.code').textContent).toBe('K7M2Q-9XRT4');
    expect(screen.getByTestId('T-09.screen').textContent).toContain(INVITE.link);
    expect(screen.getByTestId('T-09.qr')).toBeTruthy();
    // Face-up cards carry data-state (PlayingCard); the board's cards are in the centre, not on the seats.
    for (const s of view.seats) expect(screen.getByTestId(`T-01.place${s.seat}`).querySelector('span[role="img"][data-state]')).toBeNull();
  });

  it('after the hand: the showdown cards everybody saw, and nothing of the others', () => {
    const view = fakeView('showdown');
    const open = new Set([...view.result!.showdown.map((x) => x.seat), ...view.result!.botReveals.map((x) => x.seat)]);
    renderWithActions(<BigScreen view={view} invite={INVITE} onOpenMenu={() => undefined} />, stubActions({ role: 'guest' }));
    expect(open.size).toBeGreaterThan(0);
    for (const s of view.seats) expect(screen.getByTestId(`T-01.place${s.seat}`).querySelector('span[role="img"][data-state]') !== null).toBe(open.has(s.seat));
  });

  it('a tournament: its level while it runs; when it is over the host can start the next one although one player is left', () => {
    const base = fakeView('my-turn');
    const tour = { running: true, finished: false, level: 2, next: { sb: 150, bb: 300 }, levelMs: 60_000, entrants: 2, places: [] };
    const start = vi.fn();
    const running = { ...base, room: { ...base.room, tournament: tour } } as ReturnType<typeof fakeView>;
    const { unmount } = renderWithActions(<BigScreen view={running} invite={INVITE} onOpenMenu={() => undefined} start={start} />, stubActions({ role: 'host' }));
    expect(screen.getByTestId('T-10.strip').textContent).toContain('2');
    unmount();
    const over = { ...running, seats: base.seats.map((x, i) => (i === 0 ? x : { ...x, occupant: null })), room: { ...running.room, phase: 'WAITING', tournament: { ...tour, running: false, finished: true, next: null, levelMs: null } } } as ReturnType<typeof fakeView>;
    renderWithActions(<BigScreen view={over} invite={INVITE} onOpenMenu={() => undefined} start={start} />, stubActions({ role: 'host' }));
    fireEvent.click(screen.getByTestId('R-02.start'));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('scales the table to fill the free box (ResizeObserver), seats and board together', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    // The layout size is set before the effect measures: patch the prototype getters for this render.
    const ow = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    const oh = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(560);
    const cw = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1500);
    const ch = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
    renderWithActions(<BigScreen view={fakeView('my-turn')} invite={INVITE} onOpenMenu={() => undefined} />, stubActions({ role: 'guest' }));
    // min(1500 / 1000, 1000 / 560) = 1.5: the width is the limit, nothing is cut off.
    expect(screen.getByTestId('T-09.table').firstElementChild?.getAttribute('data-scale')).toBe('1.5');
    for (const m of [ow, oh, cw, ch]) m.mockRestore();
    vi.unstubAllGlobals();
  });
});
