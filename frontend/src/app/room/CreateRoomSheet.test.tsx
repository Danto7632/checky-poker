// R-01 (AC-3, US4 AC2/AC6): DV defaults, friend turn times 15/30/60 only (no "No limit"), prefill = same values +
// "Same settings as the last room" (null turn -> 30), Open room -> "Opening…" until it settles.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSettings } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { choiceFrom, CreateRoomSheet, settingsFrom } from './CreateRoomSheet';

afterEach(cleanup);

const checked = (prefix: string) => screen.getAllByRole('radio').find((r) => r.dataset.testid?.startsWith(prefix) && r.getAttribute('aria-checked') === 'true')?.dataset.testid;

function show(prefill: RoomSettings | null = null, onOpen = vi.fn(() => Promise.resolve())) {
  renderI18n(<CreateRoomSheet open onOpenChange={vi.fn()} prefill={prefill} onOpen={onOpen} error={null} />);
  return onOpen;
}

describe('CreateRoomSheet (R-01)', () => {
  it('defaults: 6 seats, 50/100, 100 BB = 10,000 chips, 30 s; the keep-open banner', () => {
    show();
    expect([checked('R-01.seats'), checked('R-01.blinds'), checked('R-01.stack'), checked('R-01.turn')]).toEqual(['R-01.seats6', 'R-01.blinds100', 'R-01.stack100', 'R-01.turn30']);
    expect(screen.getByTestId('R-01.stackHelp').textContent).toBe('= 10,000 chips');
    expect(screen.getByText(/Keep this window open/)).toBeTruthy();
    expect(screen.queryByTestId('R-01.same')).toBeNull();
  });

  it('time per turn is 15 / 30 / 60 only, each named in full ("30 seconds"); no "No limit"', () => {
    show();
    const turns = screen.getAllByRole('radio').filter((r) => r.dataset.testid?.startsWith('R-01.turn'));
    expect(turns.map((r) => r.getAttribute('aria-label'))).toEqual(['15 seconds', '30 seconds', '60 seconds']);
    expect(screen.queryByText('No limit')).toBeNull();
  });

  it('Open room sends the chosen settings and shows "Opening…" until it settles', async () => {
    let settle: () => void = () => undefined;
    const onOpen = show(null, vi.fn(() => new Promise<void>((r) => (settle = r))));
    fireEvent.click(screen.getByTestId('R-01.seats4'));
    fireEvent.click(screen.getByTestId('R-01.blinds200'));
    fireEvent.click(screen.getByTestId('R-01.stack200'));
    fireEvent.click(screen.getByTestId('R-01.turn60'));
    expect(screen.getByTestId('R-01.stackHelp').textContent).toBe('= 40,000 chips');
    fireEvent.click(screen.getByTestId('R-01.open'));
    expect(onOpen).toHaveBeenCalledWith(
      { seatCount: 4, sb: 100, bb: 200, startStack: 40000, turnSeconds: 60, liveEquity: false, botChatter: true, spectatorCards: 'after' },
      { watch: false },
    );
    expect(screen.getByTestId('R-01.open').textContent).toBe('Opening…');
    expect(screen.getByTestId('R-01.open').getAttribute('aria-busy')).toBe('true');
    fireEvent.click(screen.getByTestId('R-01.open'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    await act(async () => settle());
    expect(screen.getByTestId('R-01.open').textContent).toBe('Open room');
  });

  it('a prefill shows its values and "Same settings as the last room"; turnSeconds null becomes 30 (AF-01)', () => {
    const prefill: RoomSettings = { seatCount: 3, sb: 250, bb: 500, startStack: 25000, turnSeconds: null, liveEquity: true, botChatter: false };
    show(prefill);
    expect(screen.getByTestId('R-01.same').textContent).toBe('Same settings as the last room');
    expect([checked('R-01.seats'), checked('R-01.blinds'), checked('R-01.stack'), checked('R-01.turn')]).toEqual(['R-01.seats3', 'R-01.blinds500', 'R-01.stack50', 'R-01.turn30']);
  });

  it('values the sheet does not offer fall back to the defaults; the sheet never produces turnSeconds null', () => {
    const odd: RoomSettings = { seatCount: 9, sb: 30, bb: 60, startStack: 777, turnSeconds: null, liveEquity: false, botChatter: true };
    expect(settingsFrom(choiceFrom(odd))).toEqual({ seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: false, botChatter: true, spectatorCards: 'after' });
  });

  it('ja labels', () => {
    renderI18n(<CreateRoomSheet open onOpenChange={vi.fn()} prefill={null} onOpen={vi.fn(() => Promise.resolve())} error={null} />, 'ja');
    expect(screen.getByRole('dialog', { name: 'ルームを作る' })).toBeTruthy();
    expect(screen.getByTestId('R-01.stackHelp').textContent).toBe('= 10,000チップ');
  });

  it('modes: tournament shows minutes per level (default 5) and watchers see live cards unless the host picks', () => {
    const onOpen = show();
    expect(screen.queryByTestId('R-01.level5')).toBeNull();
    expect(checked('R-01.watch')).toBe('R-01.watchAfter');
    fireEvent.click(screen.getByTestId('R-01.gameTournament'));
    expect(checked('R-01.level')).toBe('R-01.level5');
    expect(checked('R-01.watch')).toBe('R-01.watchLive');
    fireEvent.click(screen.getByTestId('R-01.level10'));
    fireEvent.click(screen.getByTestId('R-01.watchHidden'));
    fireEvent.click(screen.getByTestId('R-01.bigScreen'));
    fireEvent.click(screen.getByTestId('R-01.open'));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ tournamentMinutes: 10, spectatorCards: 'hidden' }), { watch: true });
  });

  it('modes: a remembered tournament comes back with its minutes and watcher choice', () => {
    const last: RoomSettings = { seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: false, botChatter: true, tournamentMinutes: 15, spectatorCards: 'after' };
    expect(settingsFrom(choiceFrom(last))).toEqual(last);
    const { tournamentMinutes: _m, spectatorCards: _c, ...plain } = last;
    const normal = settingsFrom(choiceFrom(plain));
    expect(normal.tournamentMinutes).toBeUndefined();
    expect(normal.spectatorCards).toBe('after');
  });
});
