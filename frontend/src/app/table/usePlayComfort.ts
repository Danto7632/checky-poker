// Play comfort 1 and 2 for an open table.
// useTurnAlert: when my turn starts (turnKey changes while legal is present) the tab title becomes "Your turn · <old>"
// and a short chime plays (audio/sounds, effects volume and mute apply). The old title comes back when the turn ends
// or the table closes. No Notification permission is asked.
// useWakeLock: while the table runs (a hand or between hands) the screen stays on; the lock is taken again when the
// tab comes back (browsers drop it on hide) and nothing happens where navigator.wakeLock is missing. Safari on iOS
// refuses a request that no tap stands behind, and hands start by themselves: while there is no lock, every tap asks.
import { useEffect, useRef } from 'react';
import { playTurnChime } from '../audio/sounds';
import { useT } from '../i18n/useT';

export function useTurnAlert(myTurn: boolean, turnKey: string): void {
  const t = useT();
  const chimed = useRef<string | null>(null);
  useEffect(() => {
    if (!myTurn) return undefined;
    const before = document.title;
    document.title = t('comfort.turnTitle', { title: before });
    if (chimed.current !== turnKey) {
      chimed.current = turnKey;
      playTurnChime();
    }
    return () => {
      document.title = before;
    };
  }, [myTurn, turnKey, t]);
}

interface Sentinel {
  release(): Promise<void>;
}
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> };
const GESTURES = ['pointerup', 'click', 'keydown'] as const;

export function useWakeLock(running: boolean): void {
  useEffect(() => {
    const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    if (!running || api === undefined) return undefined;
    let sentinel: Sentinel | null = null;
    let asking = false;
    let live = true;
    const take = () => {
      if (asking || sentinel !== null || document.visibilityState !== 'visible') return;
      asking = true;
      api.request('screen').then(
        (s) => {
          asking = false;
          if (live) sentinel = s;
          else void s.release().catch(() => undefined);
        },
        () => {
          asking = false;
        },
      );
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') sentinel = null;
      take();
    };
    take();
    document.addEventListener('visibilitychange', onVisibility);
    for (const type of GESTURES) window.addEventListener(type, take, { capture: true, passive: true });
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisibility);
      for (const type of GESTURES) window.removeEventListener(type, take, { capture: true });
      void sentinel?.release().catch(() => undefined);
    };
  }, [running]);
}
