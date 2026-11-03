// R-07 (AC-8, US15 AC3/AC5): a title per reason, the cancelled-hand banner, a table with exactly seat / player /
// chips (no gain-loss or settlement column — G-6), bots marked, and the three exits.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSummary } from '@checky/engine/protocol';
import { createFakeClient } from '@/session';
import { renderI18n } from '../testing/render';
import { RoomClosedSummary } from './RoomClosedSummary';

afterEach(cleanup);

const base = createFakeClient('closed').getSnapshot().closed!;

function show(summary: RoomSummary, lang: 'en' | 'ja' = 'en') {
  const cb = { onNewRoom: vi.fn(), onPractice: vi.fn(), onHome: vi.fn() };
  renderI18n(<RoomClosedSummary summary={summary} {...cb} />, lang);
  return cb;
}

describe('RoomClosedSummary (R-07)', () => {
  it.each([
    ['host_lost', "The host didn't come back, so the room ended", 'ホストが戻らなかったため、ルームは終了しました'],
    ['host_closed', 'The host closed the room', 'ホストがルームを閉じました'],
    ['host_closed_now', 'The host closed the room', 'ホストがルームを閉じました'],
    ['worker_fatal', 'The room stopped because of an error', 'エラーのためルームが停止しました'],
  ] as const)('%s: title (en / ja)', (reason, enTitle, jaTitle) => {
    show({ ...base, reason });
    expect(screen.getByTestId('R-07.title').textContent).toBe(enTitle);
    cleanup();
    show({ ...base, reason }, 'ja');
    expect(screen.getByTestId('R-07.title').textContent).toBe(jaTitle);
  });

  it('three columns only, one row per seat with its final chips, bots badged; hands played and the no-cash line', () => {
    show(base);
    const table = screen.getByTestId('R-07.table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Seat', 'Player', 'Chips']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(base.seats.length);
    expect(rows[0]!.textContent).toContain(base.seats[0]!.name);
    expect(rows.filter((r) => within(r).queryByText('House') !== null)).toHaveLength(base.seats.filter((s) => s.kind === 'bot').length);
    expect(document.body.textContent).not.toMatch(/[+−-]\d|Won|Lost|Net/);
    expect(screen.getByText('Hands played: 7')).toBeTruthy();
    expect(screen.getByText('Chips are play money and have no cash value.')).toBeTruthy();
    expect(screen.queryByTestId('R-07.voided')).toBeNull();
  });

  it('a cancelled hand shows the info banner', () => {
    show({ ...base, reason: 'host_lost', voidedHandId: 'h1' });
    expect(screen.getByTestId('R-07.voided').textContent).toContain('The hand in progress was cancelled.');
  });

  it('exits: Same settings, new room · Practice alone · Home', () => {
    const cb = show(base);
    fireEvent.click(screen.getByTestId('R-07.newRoom'));
    fireEvent.click(screen.getByTestId('R-07.practice'));
    fireEvent.click(screen.getByTestId('R-07.home'));
    expect([cb.onNewRoom, cb.onPractice, cb.onHome].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
  });
});
