// Whether the table is in layout C — a phone held sideways (layout.ts FLAT_QUERY, the `flat` variant's query) —
// following rotation. Only for what moves between two places (the hand result: my area or the slot's column); what
// merely looks different there is CSS. Environments without matchMedia are never flat.
import { useSyncExternalStore } from 'react';
import { FLAT_QUERY } from './layout';

const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(FLAT_QUERY) : null);

function subscribe(cb: () => void): () => void {
  const mql = media();
  mql?.addEventListener('change', cb);
  return () => mql?.removeEventListener('change', cb);
}

export function useFlat(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
