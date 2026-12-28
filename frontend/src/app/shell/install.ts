// Home screen install (H-01 install row, T-05 full-screen row): which way this browser can add Checky Poker to the
// home screen, as a small external store for useSyncExternalStore.
//
//   'prompt'  Chrome / Edge (Android and desktop) fired `beforeinstallprompt`: our own button can open the browser's
//             install dialog with the saved event's prompt().
//   'ios'     iPhone / iPad: no such event exists; the user adds the page from the Share menu (AddToHomeSheet).
//   'none'    already running as an installed app (display-mode standalone / fullscreen, or iOS navigator.standalone),
//             or neither way applies (Firefox, desktop Safari, ...). Nothing is drawn.
//
// The event fires once, early, often before React mounts, so main.tsx imports this module right after boot.ts: the
// listener is attached at module load. preventDefault() keeps Chrome's own mini-infobar away (the row offers the same
// thing in place). An event can prompt only once: it is dropped when used and on `appinstalled`; if the user says no,
// Chrome may fire a fresh one later, which brings the row back.
// Nothing is stored (no localStorage, IndexedDB or cookie — the storage inventory tests list every stored item), so
// there is no "don't show again": the row is quiet and disappears by itself once the app is installed.
import { useSyncExternalStore } from 'react';

export type InstallKind = 'prompt' | 'ios' | 'none';
export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

/** The Chromium event (not in lib.dom): prompt() opens the browser's install dialog, userChoice says how it ended. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

/** What the store reads from the browser; tests pass a fake one. Read on every snapshot, never cached. */
export interface InstallEnv {
  /** Where `beforeinstallprompt` and `appinstalled` are dispatched (window). */
  target: EventTarget;
  userAgent: () => string;
  maxTouchPoints: () => number;
  /** null where the browser has no matchMedia. */
  matchMedia: (query: string) => MediaQueryList | null;
  /** iOS Safari's non-standard flag, true inside a Home Screen app. */
  standalone: () => boolean | undefined;
}

export interface InstallStore {
  subscribe: (cb: () => void) => () => void;
  getSnapshot: () => InstallKind;
  /** Opens the browser's install dialog with the saved event; must run inside the click (user activation). */
  prompt: () => Promise<InstallOutcome>;
}

// One query for both: `fullscreen` is what manifest.json asks for, `standalone` is what browsers without it give.
const INSTALLED_QUERY = '(display-mode: standalone), (display-mode: fullscreen)';

/** iPhone, iPod, iPad — and iPadOS 13+, which reports itself as a Mac but has touch points (no Mac has any). */
export function isAppleMobile(env: Pick<InstallEnv, 'userAgent' | 'maxTouchPoints'>): boolean {
  const ua = env.userAgent();
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && env.maxTouchPoints() > 1);
}

/** Running as an installed app: launched from the home screen / app list, not in a browser tab. */
export function runningInstalled(env: Pick<InstallEnv, 'matchMedia' | 'standalone'>): boolean {
  return env.standalone() === true || (env.matchMedia(INSTALLED_QUERY)?.matches ?? false);
}

export function createInstallStore(env: InstallEnv): InstallStore {
  let saved: BeforeInstallPromptEvent | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const cb of listeners) cb();
  };

  env.target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    saved = e as BeforeInstallPromptEvent;
    emit();
  });
  env.target.addEventListener('appinstalled', () => {
    saved = null;
    emit();
  });

  return {
    subscribe(cb) {
      listeners.add(cb);
      // Chrome's "Open in app" moves this very document into an app window: display-mode changes under us.
      const mql = env.matchMedia(INSTALLED_QUERY);
      mql?.addEventListener('change', cb);
      return () => {
        listeners.delete(cb);
        mql?.removeEventListener('change', cb);
      };
    },
    getSnapshot() {
      if (runningInstalled(env)) return 'none';
      if (saved !== null) return 'prompt';
      return isAppleMobile(env) ? 'ios' : 'none';
    },
    async prompt() {
      const e = saved;
      if (e === null) return 'unavailable';
      // Spent from this moment: a second press (double click) finds nothing to prompt, and the row goes away.
      // e.prompt() runs before any listener, still inside the click that called this.
      saved = null;
      let shown: Promise<unknown> | null = null;
      try {
        shown = e.prompt();
      } catch {
        // an engine that throws instead of rejecting: handled as a rejection below
      }
      emit();
      try {
        if (shown === null) return 'unavailable';
        await shown;
        return (await e.userChoice).outcome;
      } catch {
        // prompt() rejects without user activation or when the browser already used the event.
        return 'unavailable';
      }
    },
  };
}

function browserEnv(): InstallEnv {
  return {
    target: window,
    userAgent: () => navigator.userAgent,
    maxTouchPoints: () => navigator.maxTouchPoints,
    matchMedia: (q) => (typeof window.matchMedia === 'function' ? window.matchMedia(q) : null),
    standalone: () => (navigator as Navigator & { standalone?: boolean }).standalone,
  };
}

/** The app's one store, listening from module load (see the header). */
export const installStore: InstallStore = createInstallStore(browserEnv());

/** The install way for this browser right now, and the prompt to call from the Install button. */
export function useInstall(store: InstallStore = installStore): { kind: InstallKind; prompt: () => Promise<InstallOutcome> } {
  const kind = useSyncExternalStore(store.subscribe, store.getSnapshot, () => 'none' as const);
  return { kind, prompt: store.prompt };
}
