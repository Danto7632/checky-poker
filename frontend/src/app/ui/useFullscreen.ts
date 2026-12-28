// Full screen for the whole page (Fullscreen API on <html>), shared by the big screen (T-09), the table menu (T-05)
// and the table HUD. `on` follows the document's `fullscreenchange`, so leaving with Esc, the browser's own control or
// a system gesture updates every button at once. `supported` is false where the page cannot go full screen at all —
// iPhone Safari has no requestFullscreen on elements; there the only full screen is the installed Home Screen app
// (shell/install.ts, AddToHomeSheet).
// The request has to run inside the click (user activation), so toggle() calls it synchronously. A refusal (no
// activation, a permissions policy, an iframe) rejects the promise: it is swallowed and `on` simply stays false.
// navigationUI 'hide' asks Android Chrome to hide its navigation bar too; browsers that do not know it ignore it.
import { useSyncExternalStore } from 'react';

export interface Fullscreen {
  supported: boolean;
  on: boolean;
  toggle: () => void;
}

function subscribe(cb: () => void): () => void {
  document.addEventListener('fullscreenchange', cb);
  return () => document.removeEventListener('fullscreenchange', cb);
}

const isOn = () => document.fullscreenElement != null;

function supported(): boolean {
  return typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';
}

// Promise.resolve: engines from before the promise-returning API return undefined from both calls.
function toggle(): void {
  if (document.fullscreenElement != null) {
    if (typeof document.exitFullscreen === 'function') void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
    return;
  }
  if (!supported()) return;
  void Promise.resolve(document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => undefined);
}

export function useFullscreen(): Fullscreen {
  const on = useSyncExternalStore(subscribe, isOn, () => false);
  return { supported: supported(), on, toggle };
}
