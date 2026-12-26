// Play comfort 1 and 2 for an open table.
// useTurnAlert: when my turn starts (turnKey changes while legal is present) the tab title becomes "Your turn · <old>"
// and a short chime plays (audio/sounds, effects volume and mute apply). The old title comes back when the turn ends
// or the table closes. No Notification permission is asked.
// useWakeLock: while the table runs (a hand or between hands) the screen stays on; the lock is taken again when the
// tab comes back (browsers drop it on hide) and nothing happens where navigator.wakeLock is missing or refuses.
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

export function useWakeLock(running: boolean): void {
  useEffect(() => {
    const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    if (!running || api === undefined) return undefined;
    let sentinel: Sentinel | null = null;
    let live = true;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      api.request('screen').then(
        (s) => {
          if (live) sentinel = s;
          else void s.release().catch(() => undefined);
        },
        () => undefined,
      );
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', take);
      void sentinel?.release().catch(() => undefined);
    };
  }, [running]);
}
