// R-06 (AC-8, US15 AC1): a modal alertdialog over the table with the 30 s count; "{s} seconds left" is read once at
// 10 s and once at 5 s and the region empties 1 s later (3-3 AC-22 ③); Esc and outside presses do not close it; Leave
// is the only way out.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { HostLostOverlay } from './HostLostOverlay';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const said = () => screen.getByTestId('R-06.announce').textContent;
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('HostLostOverlay (R-06)', () => {
  it('title + body as the dialog name and description, the number counts down, warnings at 10 s and 5 s only', () => {
    const onLeave = vi.fn();
    renderI18n(<HostLostOverlay deadlineMs={1_000_000 + 30_000} onLeave={onLeave} />);
    const dialog = screen.getByRole('alertdialog', { name: "The host's connection dropped" });
    expect(dialog.textContent).toContain('Waiting up to 30 seconds for them to come back.');
    expect(screen.getByTestId('R-06.seconds').textContent).toBe('30');
    expect(said()).toBe('');
    tick(19_000);
    expect(screen.getByTestId('R-06.seconds').textContent).toBe('11');
    expect(said()).toBe('');
    tick(1_000);
    expect(said()).toBe('10 seconds left');
    // AC-22 ③: emptied once read, so the virtual cursor does not find "10 seconds left" at 6 s; the ring has the count.
    tick(999);
    expect(said()).toBe('10 seconds left');
    tick(1);
    expect(said()).toBe('');
    tick(4_000);
    expect(said()).toBe('5 seconds left');
    tick(1_000);
    expect(said()).toBe('');
    tick(9_000);
    expect(screen.getByTestId('R-06.seconds').textContent).toBe('0');
    fireEvent.click(screen.getByTestId('R-06.leave'));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('a deadline already near (6 s) skips the 10-second line; Esc does not close it', () => {
    renderI18n(<HostLostOverlay deadlineMs={1_000_000 + 6_000} onLeave={vi.fn()} />);
    tick(500);
    expect(said()).toBe('');
    tick(1_000);
    expect(said()).toBe('5 seconds left');
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('ja wording', () => {
    renderI18n(<HostLostOverlay deadlineMs={1_000_000 + 30_000} onLeave={vi.fn()} />, 'ja');
    expect(screen.getByRole('alertdialog', { name: 'ホストの接続が切れました' })).toBeTruthy();
    tick(20_000);
    expect(said()).toBe('残り10秒');
  });
});
