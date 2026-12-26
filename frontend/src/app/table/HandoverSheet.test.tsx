// ux37 item 18: the handover sheet lists connected guests with a seat, sends handover(seat, {leave}), says it waits
// for the hand to end, and shows a refusal.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type HostTableClient } from '@/session';
import { renderI18n } from '../testing/render';
import { HandoverSheet, handoverCandidates } from './HandoverSheet';

afterEach(cleanup);

function friendView(): PlayerView {
  const v = createFakeClient('my-turn').getSnapshot().view;
  if (v === null) throw new Error('no view');
  return v;
}

describe('HandoverSheet', () => {
  it('candidates: people on a seat, not me, not bots, connected', () => {
    const v = friendView();
    const list = handoverCandidates(v);
    for (const g of list) {
      const o = v.seats.find((s) => s.seat === g.seat)?.occupant;
      expect(o?.kind).toBe('human');
      expect(o?.isMe).toBe(false);
      expect(o?.status).not.toBe('DISCONNECTED');
    }
  });

  it('pick a guest, Hand over and leave -> handover(seat, {leave: true}); a refusal is shown', async () => {
    const v = friendView();
    const guests = handoverCandidates(v);
    expect(guests.length).toBeGreaterThan(0);
    const first = guests[0]!;
    const handover = vi.fn(() => Promise.resolve({ ok: false as const, error: 'E-HANDOVER' }));
    const host = { handover } as unknown as HostTableClient;
    renderI18n(<HandoverSheet open onOpenChange={vi.fn()} view={v} host={host} />);
    const confirm = screen.getByTestId('T-11.confirm');
    expect(confirm.hasAttribute('disabled') || confirm.getAttribute('aria-disabled') === 'true').toBe(true);
    fireEvent.click(screen.getByTestId(`T-11.guest${first.seat}`));
    fireEvent.click(screen.getByTestId('T-11.leave'));
    await act(async () => fireEvent.click(screen.getByTestId('T-11.confirm')));
    expect(handover).toHaveBeenCalledWith(first.seat, { leave: true });
    expect(screen.getByText('The room could not be handed over. Try again.')).toBeTruthy();
  });

  it('nobody to take the room: says so', () => {
    const v = friendView();
    const empty = { ...v, seats: v.seats.map((s) => (s.occupant?.isMe ? s : { ...s, occupant: null })) } as PlayerView;
    renderI18n(<HandoverSheet open onOpenChange={vi.fn()} view={empty} host={{ handover: vi.fn() } as unknown as HostTableClient} />);
    expect(screen.getByText('Nobody else on a seat is connected right now.')).toBeTruthy();
  });
});
