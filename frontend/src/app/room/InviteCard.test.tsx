// R-02 (AC-3, US4 AC1/AC4/AC5, US7 AC2): Copy link -> "Copied" for 2 s (no toast); a refused clipboard -> the toast
// and the link field selected; Share… only where the browser has it; Start disabled with its reason; a start() Ack
// refusal shown inline.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { Toaster } from '../ui/Toast';
import { InviteCard } from './InviteCard';

const INVITE = { code: 'K7M2Q9XRT4', display: 'K7M2Q-9XRT4', link: 'https://checkypoker.pages.dev/join#K7M2Q9XRT4' };

beforeEach(() => {
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function show(over: Partial<Parameters<typeof InviteCard>[0]> = {}) {
  const props = { invite: INVITE, compact: false, canStart: true, onStart: vi.fn(() => Promise.resolve({ ok: true } as const)), onAddBot: vi.fn(), ...over };
  renderI18n(
    <>
      <Toaster />
      <InviteCard {...props} />
    </>,
  );
  return props;
}

describe('InviteCard (R-02)', () => {
  it('copy link: "Copied" for 2 s, announced once, no toast', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show();
    await act(async () => {
      fireEvent.click(screen.getByTestId('R-02.copyLink'));
    });
    expect(writeText).toHaveBeenCalledWith(INVITE.link);
    expect(screen.getByTestId('R-02.copyLink').textContent).toBe('Copied');
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);
    await act(async () => vi.advanceTimersByTime(2000));
    expect(screen.getByTestId('R-02.copyLink').textContent).toBe('Copy link');
  });

  it('a refused clipboard: the toast, and the link field focused and selected (also from the compact card)', async () => {
    const writeText = vi.fn(() => Promise.reject(new DOMException('denied', 'NotAllowedError')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show({ compact: true });
    expect(screen.queryByTestId('R-02.link')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId('R-02.copyLink'));
    });
    const field = screen.getByTestId('R-02.link') as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, INVITE.link.length]);
    expect((await screen.findByText("Couldn't copy. The link is selected — copy it yourself.")).textContent).toBeTruthy();
  });

  it('Share… only when navigator.share exists; it passes the link', () => {
    show();
    expect(screen.queryByTestId('R-02.share')).toBeNull();
    cleanup();
    const share = vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError')));
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    show();
    fireEvent.click(screen.getByTestId('R-02.share'));
    expect(share).toHaveBeenCalledWith({ url: INVITE.link });
  });

  it('Start is disabled with its reason while fewer than two seats can play; start() refused -> the reason inline', async () => {
    const onStart = vi.fn();
    show({ canStart: false, onStart });
    expect(screen.getByTestId('R-02.start').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('R-02.startWhy').textContent).toBe('Needs 2 players with chips — bots count.');
    fireEvent.click(screen.getByTestId('R-02.start'));
    expect(onStart).not.toHaveBeenCalled();
    cleanup();
    show({ onStart: vi.fn(() => Promise.resolve({ ok: false, code: 'E-ROOM-START-MIN-PLAYERS' } as const)) });
    expect(screen.queryByTestId('R-02.startWhy')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId('R-02.start'));
    });
    expect(screen.getByTestId('R-02.startWhy')).toBeTruthy();
  });

  it('opening (invite withheld until the relays register the room): skeleton fields, no copy buttons; then the mono XXXXX-XXXXX code', () => {
    show({ invite: null });
    expect(screen.getByTestId('R-02.loading').textContent).toContain('Opening…');
    expect(screen.queryByTestId('R-02.copyLink')).toBeNull();
    cleanup();
    show();
    expect(screen.getByTestId('R-02.code').textContent).toBe('K7M2Q-9XRT4');
    expect(screen.getByTestId('R-02.code').className).toContain('font-mono');
  });

  it('Add a bot while you wait seats a house bot; no button when no seat is free; the compact card has no Add bot', () => {
    const { onAddBot } = show();
    fireEvent.click(screen.getByTestId('R-02.addBot'));
    expect(onAddBot).toHaveBeenCalledTimes(1);
    cleanup();
    show({ onAddBot: null });
    expect(screen.queryByTestId('R-02.addBot')).toBeNull();
    cleanup();
    show({ compact: true });
    expect(screen.queryByTestId('R-02.addBot')).toBeNull();
    expect(screen.getByTestId('R-02.start')).toBeTruthy();
  });

  it('the full card has the invite link as a QR code, shown from 640 px only; the compact card has none', () => {
    show();
    const qr = screen.getByTestId('T-09.qr');
    expect(qr.getAttribute('aria-label')).toBe('Scan to join');
    expect(screen.getByTestId('R-02.qr').className).toContain('hidden');
    expect(screen.getByTestId('R-02.qr').className).toContain('sm:flex');
    cleanup();
    show({ compact: true });
    expect(screen.queryByTestId('T-09.qr')).toBeNull();
  });
});
