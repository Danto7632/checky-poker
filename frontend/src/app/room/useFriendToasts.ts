// Friend-room table toasts (ui-spec T-01, 0.4; components 1.10 table rules — one sentence, no action button,
// click-through, 4 s): back in my seat after reconnecting, the host is back after R-06, and — new notices only, not
// the ones already in the snapshot when the table mounted — N-RESUMED for a guest (the host sees the result where
// they pressed) and N-BLINDS-NEXT for everyone (its chat line is ChatPanel's).
import { useEffect, useRef } from 'react';
import type { ClientSnapshot } from '@/session';
import { useI18n } from '../i18n/useT';
import { showToast } from '../ui/Toast';
import { noticeLine } from './notice-lines';

const keyOf = (n: ClientSnapshot['notices'][number]) => `${n.code}@${n.atMs}`;

export function useFriendToasts(snap: ClientSnapshot, role: 'host' | 'guest', notify: (message: string) => void = showToast): void {
  const { t, lang } = useI18n();
  const prev = useRef<ClientSnapshot | null>(null);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = snap;
    seen.current ??= new Set(snap.notices.map(keyOf));
    if (before === null) return;
    if (before.conn.reconnecting && !snap.conn.reconnecting && snap.conn.stage === 'ready') notify(t('table.backInSeat'));
    if (before.conn.stage === 'host_lost' && snap.conn.stage === 'ready') notify(t('hostLost.back'));
    for (const n of snap.notices) {
      const k = keyOf(n);
      if (seen.current.has(k)) continue;
      seen.current.add(k);
      if (n.code === 'N-RESUMED' && role === 'guest') notify(t('notice.N-RESUMED'));
      if (n.code === 'N-BLINDS-NEXT') {
        const line = noticeLine(n, null, t, lang); // N-BLINDS-NEXT names no seat
        if (line !== null) notify(line);
      }
    }
  }, [snap, role, t, lang, notify]);
}
