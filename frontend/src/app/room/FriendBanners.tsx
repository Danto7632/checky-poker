// Friend-room banners under the HUD (ui-spec T-01 state table, 0.4 notices; US14 AC3, US16 AC2, MA-R1-06):
//   my connection reconnecting          warn      "Reconnecting… Your seat is kept." / E-NET-OFFLINE "You're offline…"
//                                                   — only once it has lasted 300 ms (offline: at once); a quick
//                                                   rejoin shows only the "back in your seat" toast, so the felt does
//                                                   not jump by a banner's height (w5-r2-design-pre 2.2). Once shown,
//                                                   offline -> online only swaps the sentence in the same node.
//   host isolated (host.selfOnline off)  critical  N-HOST-ISOLATED with the seconds left of DV7 (30 s), counted from
//                                                   the moment this screen saw selfOnline go false; gone when it is back.
//                                                   The banner has no live role and its visible sentence (the current
//                                                   second) is its accessible text. One assertive region reads it: the
//                                                   sentence once on entry (the seconds then), then "{s} seconds left"
//                                                   at 10 s and 5 s (accessibility.md 4.1.3, w5-r1-design-pre 9.2),
//                                                   each emptied again once read (3-3 AC-22 ③, ui/useTransient)
//   closingAfterHand                     info      N-CLOSING-AFTER-HAND until the hand ends
//   guest, hand VOIDED (host's invariant) info     closed.voided, dismissible, gone with the next hand
// The other banners announce themselves (warn/critical role="alert", info role="status" — ui/Banner).
import { useEffect, useMemo, useState } from 'react';
import { defaults } from '@/config';
import type { ClientSnapshot } from '@/session';
import { useI18n } from '../i18n/useT';
import { secondsOf, useCountdown, useThresholdReached } from '../table/useCountdown';
import { Banner } from '../ui/Banner';
import { useTransient } from '../ui/useTransient';

const WARN_AT = [10, 5] as const;
/** T-01's "nothing before 300 ms" loading rule, reused against a banner that would flash (w5-r2-design-pre 2.2). */
const RECONNECT_BANNER_MS = 300;

/** `on`, but only after it has stayed on for `ms` — or at once when `now`. Off is immediate. */
function useLasting(on: boolean, ms: number, now: boolean): boolean {
  const [shown, setShown] = useState(on && now);
  useEffect(() => {
    if (!on) {
      setShown(false);
      return undefined;
    }
    if (now) {
      setShown(true);
      return undefined;
    }
    const id = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(id);
  }, [on, now, ms]);
  return on && shown;
}

function Isolated({ since }: { since: number }) {
  const { t, lang } = useI18n();
  const remaining = useMemo(() => Math.max(0, defaults.DV7 - (Date.now() - since)), [since]);
  const left = useCountdown(remaining, String(since)) ?? 0;
  const s = secondsOf(left);
  const due = useThresholdReached(s, WARN_AT);
  // The region is in the DOM empty first and gets the entry sentence one tick later: a live region that arrives
  // already filled is not reliably read.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setEntered(true), 0);
    return () => clearTimeout(id);
  }, []);
  const n = (v: number) => new Intl.NumberFormat(lang).format(v);
  const spoken = useTransient(due !== null ? t('hostLost.sr', { s: n(due) }) : entered ? t('notice.N-HOST-ISOLATED', { s: n(secondsOf(remaining)) }) : null);
  return (
    <>
      <Banner tone="critical" live={false} testId="T-01.hostIsolated">
        {t('notice.N-HOST-ISOLATED', { s: n(s) })}
      </Banner>
      <div aria-live="assertive" className="sr-only" data-testid="T-01.hostIsolatedAnnounce">
        {spoken}
      </div>
    </>
  );
}

export function FriendBanners({ snap, role }: { snap: ClientSnapshot; role: 'host' | 'guest' }) {
  const { t } = useI18n();
  const view = snap.view;
  const offlineSelf = role === 'host' && snap.host !== null && !snap.host.selfOnline && snap.conn.stage !== 'opening_room';
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => setSince(offlineSelf ? (s) => s ?? Date.now() : null), [offlineSelf]);
  const voidedHand = role === 'guest' && view?.hand?.street === 'VOIDED' ? view.hand.handId : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const reconnecting = useLasting(snap.conn.reconnecting, RECONNECT_BANNER_MS, snap.conn.error === 'E-NET-OFFLINE');
  const banners = [
    reconnecting ? (
      <Banner key="reconnecting" tone="warn" testId="T-01.reconnecting">
        {t(snap.conn.error === 'E-NET-OFFLINE' ? 'table.offline' : 'table.reconnecting')}
      </Banner>
    ) : null,
    offlineSelf && since !== null ? <Isolated key="isolated" since={since} /> : null,
    view?.room.closingAfterHand ? (
      <Banner key="closing" tone="info" testId="T-01.closingAfterHand">
        {t('notice.N-CLOSING-AFTER-HAND')}
      </Banner>
    ) : null,
    voidedHand !== null && dismissed !== voidedHand ? (
      <Banner key="voided" tone="info" onDismiss={() => setDismissed(voidedHand)} dismissLabel={t('common.close')} testId="T-01.voided">
        {t('closed.voided')}
      </Banner>
    ) : null,
  ].filter((b) => b !== null);
  if (banners.length === 0) return null;
  return <div className="mx-auto flex w-full max-w-table flex-col gap-2 px-2 pt-2 md:px-4">{banners}</div>;
}
