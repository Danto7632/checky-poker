// ux37 items 13, 14 at the table: the reaction button is drawn for people who only watch (a guest without a seat and
// a host without a seat), sends client.react(); Show my cards calls client.showCards(); none of it in practice.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import type { FakeClient, HostTableClient } from '@/session';
import { renderI18n } from '../testing/render';
import { editedClient } from '../testing/table-fixtures';
import { TableScreen } from './TableScreen';

afterEach(cleanup);

function show(client: FakeClient, role: 'host' | 'guest') {
  const room = { role, host: role === 'host' ? (client as unknown as HostTableClient) : null, onCloseRoom: vi.fn(), onCancelWait: vi.fn() };
  renderI18n(<TableScreen client={client} room={room} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
  return (method: string) => client.calls.filter((c) => c.method === method);
}

/** The host's view with no seat of their own (big screen / stood up). */
function hostWatching(v: PlayerView): PlayerView {
  return {
    ...v,
    me: { ...v.me, seat: null, status: null, holeCards: null, legal: null },
    room: { ...v.room, hostSeat: null },
    seats: v.seats.map((s) => (s.occupant?.isMe ? { ...s, occupant: null } : s)),
  } as PlayerView;
}

describe('TableScreen modes', () => {
  it('a guest who only watches has the reaction button; a pick calls react()', () => {
    const calls = show(editedClient('watching', (s) => s), 'guest');
    fireEvent.click(screen.getByTestId('T-01.react'));
    fireEvent.click(screen.getByTestId('T-01.react-party'));
    expect(calls('react').map((c) => c.args)).toEqual([['party']]);
  });

  it('a host without a seat has the reaction button too', () => {
    show(editedClient('watchers', (s) => ({ ...s, view: s.view === null ? null : hostWatching(s.view) })), 'host');
    expect(screen.getByTestId('T-01.react')).toBeTruthy();
  });

  it('Show my cards between hands calls showCards()', () => {
    const calls = show(editedClient('can-show', (s) => s), 'host');
    fireEvent.click(screen.getByTestId('T-01.showCards'));
    expect(calls('showCards')).toHaveLength(1);
  });
});
