// ConfirmDialog focus return (components.md 1.9, 2-3 K2 / 07-design 3rd round section 3 d): Radix returns focus only
// to its own Trigger, and our confirmations are controlled, so closing used to drop focus on <body> (Chrome: HUD
// Leave -> Stay -> BODY). Safe-side initial focus (Stay) is unchanged.
import { useState } from 'react';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderI18n } from '../testing/render';
import { ConfirmDialog } from './Dialog';

afterEach(cleanup);

function Harness({ dropOpener = false }: { dropOpener?: boolean }) {
  const [open, setOpen] = useState(false);
  const [opener, setOpenerShown] = useState(true);
  return (
    <main>
      <h1 tabIndex={-1}>Screen title</h1>
      {opener ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            // The menu row that opens Leave closes its sheet in the same click: the opener leaves the document.
            if (dropOpener) setOpenerShown(false);
          }}
        >
          Leave
        </button>
      ) : null}
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Leave the table?" body="Body" safeLabel="Stay" confirmLabel="Go" onConfirm={vi.fn()} />
    </main>
  );
}

async function settle() {
  await act(async () => new Promise((r) => setTimeout(r, 20)));
}

describe('ConfirmDialog: focus back to the opener (components 1.9)', () => {
  it('Stay first has focus, and closing gives it back to the button that opened the dialog', async () => {
    renderI18n(<Harness />);
    const leave = screen.getByRole('button', { name: 'Leave' });
    leave.focus();
    fireEvent.click(leave);
    await settle();
    expect(document.activeElement?.textContent).toBe('Stay');
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await settle();
    expect(document.activeElement).toBe(leave);
  });

  it('Esc closes it the same way', async () => {
    renderI18n(<Harness />);
    const leave = screen.getByRole('button', { name: 'Leave' });
    leave.focus();
    fireEvent.click(leave);
    await settle();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await settle();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(leave);
  });

  it('an opener that left the document sends focus to the screen\'s <main> heading', async () => {
    renderI18n(<Harness dropOpener />);
    const leave = screen.getByRole('button', { name: 'Leave' });
    leave.focus();
    fireEvent.click(leave);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Screen title' }));
  });
});
