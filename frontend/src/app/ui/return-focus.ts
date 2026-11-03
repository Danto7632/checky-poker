// Focus return for overlays opened from outside Radix's own Trigger (components.md 1.8 Sheet, 1.9 Dialog). Radix
// gives focus back only to its Dialog.Trigger; our sheets and confirmations are controlled (`open` prop, opened from a
// HUD button, a menu row or a router blocker), so without this every close left focus on <body>.
//
// Rule (1.9, W5 R1-pre): remember document.activeElement when the overlay opens; on close
//   - another dialog or sheet already took focus (focus is not on <body>)  -> leave it (its trap would pull it back
//     after a screen reader had already announced the opener);
//   - the opener is still in the document                                 -> focus it;
//   - the opener is gone (a sheet row that opened this dialog closed its sheet) -> the screen's <main> heading, or the
//     <main> itself when the screen has no heading (the table's <main> is tabindex=-1 for this).
import { useRef } from 'react';

/** The screen's programmatic focus target: an h1/h2 with tabindex=-1 inside <main>, else a focusable <main>. */
function mainTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main :is(h1, h2)[tabindex="-1"]') ?? document.querySelector<HTMLElement>('main[tabindex="-1"]');
}

export function useReturnFocus(): { onOpenAutoFocus: () => void; onCloseAutoFocus: () => void } {
  const opener = useRef<HTMLElement | null>(null);
  return {
    // Radix calls this before it moves focus into the overlay, so activeElement is still the opener.
    onOpenAutoFocus: () => {
      const el = document.activeElement;
      opener.current = el instanceof HTMLElement && el !== document.body ? el : null;
    },
    onCloseAutoFocus: () => {
      const active = document.activeElement;
      const target = opener.current;
      opener.current = null;
      if (active !== null && active !== document.body) return;
      if (target !== null && target.isConnected) target.focus();
      else mainTarget()?.focus();
    },
  };
}
