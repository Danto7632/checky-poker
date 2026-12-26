// ux37 rules 1-3 on screen: empty seats are "Sit here" while I watch, the next-hand / big-blind question appears only
// once a game runs, stand up asks first when it folds, the watchers chip and its plain cards sentence, WAITING_BB plates.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { Occupant, PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type TableClient } from '@/session';
import { fakeView, patchView, renderWithActions, stubActions } from '../testing/table-fixtures';
import { renderI18n } from '../testing/render';
import { SeatEmpty } from '../table/SeatEmpty';
import { seatVisualState } from '../table/format';
import { WatchersChip, watchCardsKey } from '../table/WatchersChip';
import { gameStarted, standUpCost, useSeatChoice } from './SeatChoice';

function watchingView(over: Parameters<typeof patchView>[1] = {}): PlayerView {
  const v = fakeView('watching');
  return patchView(v, over);
}

describe('SeatEmpty (ux37)', () => {
  afterEach(cleanup);
  it('is a Sit here button while I watch and seats are open', () => {
    const actions = { ...stubActions({ role: 'guest' }), sitAt: vi.fn() };
    renderWithActions(<SeatEmpty seat={3} canSit />, actions);
    fireEvent.click(screen.getByTestId('T-01.sit3'));
    expect(actions.sitAt).toHaveBeenCalledWith(3);
    expect(screen.queryByTestId('T-01.addSeat3')).toBeNull();
  });
  it('offers both sitting and a bot to a host without a seat', () => {
    const actions = { ...stubActions({ role: 'host' }), sitAt: vi.fn() };
    renderWithActions(<SeatEmpty seat={1} canSit />, actions);
    expect(screen.getByTestId('T-01.sit1')).toBeTruthy();
    expect(screen.getByTestId('T-01.addSeat1')).toBeTruthy();
  });
  it('stays a plain open seat when sitting is not possible', () => {
    renderWithActions(<SeatEmpty seat={2} canSit={false} />, { ...stubActions({ role: 'guest' }), sitAt: vi.fn() } as never);
    expect(screen.queryByTestId('T-01.sit2')).toBeNull();
  });
});

describe('gameStarted / standUpCost', () => {
  it('a room without a hand and without played hands has not started', () => {
    const v = watchingView({ hand: null, room: { handsPlayed: 0 } });
    expect(gameStarted(v)).toBe(false);
    expect(gameStarted(patchView(v, { room: { handsPlayed: 3 } }))).toBe(true);
  });
  it('a running tournament always costs the tournament', () => {
    const v = fakeView('tournament');
    if (v.room.tournament?.running === true) expect(standUpCost(v)).toBe('tournament');
    expect(standUpCost(watchingView({ hand: null, room: { tournament: null } }))).toBe('none');
  });
});

function Harness({ client, view, seat }: { client: TableClient; view: PlayerView; seat: number }) {
  const c = useSeatChoice(client, view);
  return (
    <>
      <button type="button" onClick={() => c.sitAt(seat)}>
        sit
      </button>
      <button type="button" onClick={c.standUp}>
        stand
      </button>
      {c.line}
      {c.layers}
    </>
  );
}

function clientWith(view: PlayerView) {
  const client = createFakeClient('watching');
  const snap = { ...client.getSnapshot(), view };
  vi.spyOn(client, 'getSnapshot').mockReturnValue(snap);
  const takeSeat = vi.spyOn(client, 'takeSeat').mockResolvedValue({ ok: true });
  const standUp = vi.spyOn(client, 'standUp').mockImplementation(() => undefined);
  return { client, takeSeat, standUp };
}

describe('useSeatChoice', () => {
  afterEach(cleanup);
  it('takes the seat at once before the game starts', async () => {
    const view = watchingView({ hand: null, room: { handsPlayed: 0 } });
    const { client, takeSeat } = clientWith(view);
    renderI18n(<Harness client={client} view={view} seat={4} />);
    await act(async () => fireEvent.click(screen.getByText('sit')));
    expect(takeSeat).toHaveBeenCalledWith(4, 'now');
    expect(screen.queryByTestId('T-08.now')).toBeNull();
  });
  it('asks next hand or big blind once a game runs', async () => {
    const view = watchingView({ hand: null, room: { handsPlayed: 2 } });
    const { client, takeSeat } = clientWith(view);
    renderI18n(<Harness client={client} view={view} seat={5} />);
    await act(async () => fireEvent.click(screen.getByText('sit')));
    expect(takeSeat).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(await screen.findByTestId('T-08.nextBb')));
    expect(takeSeat).toHaveBeenCalledWith(5, 'next_bb');
  });
  it('shows the watching line while I have no seat', () => {
    const view = watchingView({ room: { seatsOpen: true } });
    const { client } = clientWith(view);
    renderI18n(<Harness client={client} view={view} seat={0} />);
    expect(screen.getByTestId('T-01.watching').textContent).toMatch(/watching/i);
  });
  it('stands up at once between hands, asks first in a live hand', async () => {
    const seated = fakeView('my-turn');
    const { client, standUp } = clientWith(seated);
    renderI18n(<Harness client={client} view={seated} seat={0} />);
    expect(screen.queryByTestId('T-01.watching')).toBeNull();
    await act(async () => fireEvent.click(screen.getByText('stand')));
    if (standUpCost(seated) === 'none') expect(standUp).toHaveBeenCalled();
    else {
      expect(standUp).not.toHaveBeenCalled();
      await act(async () => fireEvent.click(await screen.findByTestId('T-05.standUpConfirm')));
      expect(standUp).toHaveBeenCalledTimes(1);
    }
  });
});

describe('watchers chip', () => {
  afterEach(cleanup);
  it('names the watchers and says when they see cards', () => {
    renderI18n(<WatchersChip list={[{ name: 'Mika', avatarSeed: 1, isMe: false, isHost: true }]} cards="live" />);
    const chip = screen.getByTestId('T-01.watchers');
    expect(chip.getAttribute('aria-label')).toMatch(/can see all cards/);
    fireEvent.click(chip);
    expect(screen.getByTestId('T-01.watchCardsList').textContent).toBe('People watching can see all cards');
    expect(screen.getByTestId('T-01.watcherList').textContent).toContain('Mika');
  });
  it('maps the setting to its sentence', () => {
    expect(watchCardsKey('after')).toBe('watch.cardsAfter');
    expect(watchCardsKey('hidden')).toBeNull();
  });
});

describe('WAITING_BB plate', () => {
  it('reads Waiting for the big blind', () => {
    const occ = { status: 'WAITING_BB', connected: true, inHand: null, kind: 'human' } as unknown as Occupant;
    expect(seatVisualState(occ, false, true)).toBe('waitingBB');
  });
});
