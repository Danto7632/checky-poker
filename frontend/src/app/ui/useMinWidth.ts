// Whether the viewport is at least `px` wide, following resizes (matchMedia change events). For layout decisions
// that move content between places — CSS alone would leave a second copy in the DOM, and the < 1024 reveal sheet must
// hold the hand result and the next step in ONE place (ui-spec T-02 placement). Environments without matchMedia
// count as narrow.
// One subscribe function per breakpoint (R2 review m-8): useSyncExternalStore re-subscribes whenever it gets a new
// function, and the table renders on every snapshot — an inline one detached and re-attached the listener each time.
import { useSyncExternalStore } from 'react';

const query = (px: number) => `(min-width: ${px}px)`;
const subscribers = new Map<number, (cb: () => void) => () => void>();

function subscribeTo(px: number): (cb: () => void) => () => void {
  let subscribe = subscribers.get(px);
  if (subscribe === undefined) {
    subscribe = (cb) => {
      const mql = typeof window.matchMedia === 'function' ? window.matchMedia(query(px)) : null;
      mql?.addEventListener('change', cb);
      return () => mql?.removeEventListener('change', cb);
    };
    subscribers.set(px, subscribe);
  }
  return subscribe;
}

export function useMinWidth(px: number): boolean {
  return useSyncExternalStore(
    subscribeTo(px),
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query(px)).matches : false),
    () => false,
  );
}
