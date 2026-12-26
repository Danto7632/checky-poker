// R-08 (AC-8, US15 AC6): during a hand "After this hand" is the default, "Now" turns the button danger; with no hand
// there are no radios and closing is immediate; Cancel closes nothing; both variants are described (D-MS1-1).
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { CloseRoomDialog } from './CloseRoomDialog';

afterEach(cleanup);

function show(handInPlay: boolean) {
  const onClose = vi.fn();
  const onOpenChange = vi.fn();
  renderI18n(<CloseRoomDialog open onOpenChange={onOpenChange} handInPlay={handInPlay} onClose={onClose} />);
  return { onClose, onOpenChange };
}

describe('CloseRoomDialog (R-08)', () => {
  it('during a hand: After this hand (recommended) selected, Cancel focused, confirm -> close("after_hand")', () => {
    const { onClose } = show(true);
    expect(screen.getByRole('alertdialog', { name: 'Close the room?' })).toBeTruthy();
    expect(screen.getByTestId('R-08.afterHand').getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(screen.getByTestId('R-08.confirm').className).not.toContain('bg-critical');
    fireEvent.click(screen.getByTestId('R-08.confirm'));
    expect(onClose).toHaveBeenCalledWith('after_hand');
  });

  it('"Now" makes the confirm button danger and closes now', () => {
    const { onClose } = show(true);
    fireEvent.click(screen.getByTestId('R-08.now'));
    expect(screen.getByTestId('R-08.confirm').className).toContain('bg-critical');
    fireEvent.click(screen.getByTestId('R-08.confirm'));
    expect(onClose).toHaveBeenCalledWith('now');
  });

  it('no hand: no radios, the summary line, close("now")', () => {
    const { onClose } = show(false);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText('Everyone will see a summary of their chips.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('R-08.confirm'));
    expect(onClose).toHaveBeenCalledWith('now');
  });

  // MS-R1 D-MS1-1: opening R-08 during a hand logged Radix's "requires a description" warning (release build too) and
  // left the alertdialog with a title only.
  it.each([
    [true, 'After this hand (recommended)Now — this hand is cancelled and chips go back'],
    [false, 'Everyone will see a summary of their chips.'],
  ])('hand in play %s: described by its content, no console warning', async (handInPlay, description) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      show(handInPlay);
      await act(async () => undefined);
      const dialog = screen.getByRole('alertdialog', { name: 'Close the room?' });
      const id = dialog.getAttribute('aria-describedby');
      expect(id).toBeTruthy();
      expect(document.getElementById(id!)?.textContent).toBe(description);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  // Review N-1: the radio group inside the Description carried aria-label = the title, and Chrome takes a descendant's
  // aria-label for its content when it builds a description, so the dialog read "Close the room?, Close the room?"
  // (CDP getFullAXTree). textContent above cannot see that; the structure can.
  it('during a hand: no aria-label inside the Description; the radio group is labelled by the title text', () => {
    show(true);
    const dialog = screen.getByRole('alertdialog', { name: 'Close the room?' });
    const description = document.getElementById(dialog.getAttribute('aria-describedby')!)!;
    expect([description, ...description.querySelectorAll('*')].filter((el) => el.hasAttribute('aria-label'))).toEqual([]);
    const group = screen.getByRole('radiogroup', { name: 'Close the room?' });
    const label = document.getElementById(group.getAttribute('aria-labelledby')!)!;
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.contains(label)).toBe(true);
  });

  it('Cancel closes nothing', () => {
    const { onClose, onOpenChange } = show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('ux37: "Hand over instead" only when somebody could take the room', () => {
    const onHandover = vi.fn();
    renderI18n(<CloseRoomDialog open onOpenChange={vi.fn()} handInPlay={false} onClose={vi.fn()} onHandover={onHandover} />);
    fireEvent.click(screen.getByTestId('R-08.handover'));
    expect(onHandover).toHaveBeenCalledTimes(1);
    cleanup();
    show(false);
    expect(screen.queryByTestId('R-08.handover')).toBeNull();
  });
});
