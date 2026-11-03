// Friend-room banners under the HUD (ui-spec T-01 state table, 0.4 notices; US14 AC3, US16 AC2, MA-R1-06):
//   my connection reconnecting          warn      "Reconnecting… Your seat is kept." / E-NET-OFFLINE "You're offline…"
//   host isolated (host.selfOnline off)  critical  N-HOST-ISOLATED with the seconds left of DV7 (30 s), counted from
//                                                   the moment this screen saw selfOnline go false; gone when it is back.
//                                                   The banner has no live role and its visible sentence (the current
//                                                   second) is its accessible text. One assertive region reads it: the
//                                                   sentence once on entry (the seconds then), then "{s} seconds left"
//                                                   at 10 s and 5 s (accessibility.md 4.1.3, w5-r1-design-pre 9.2)
//   closingAfterHand                     info      N-CLOSING-AFTER-HAND until the hand ends
//   guest, hand VOIDED (host's invariant) info     closed.voided, dismissible, gone with the next hand
// The other banners announce themselves (warn/critical role="alert", info role="status" — ui/Banner).
import { useEffect, useMemo, useState } from 'react';
import { defaults } from '@/config';
import type { ClientSnapshot } from '@/session';
import { useI18n } from '../i18n/useT';
import { secondsOf, useCountdown, useThresholdReached } from '../table/useCountdown';
import { Banner } from '../ui/Banner';

const WARN_AT = [10, 5] as const;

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
  return (
    <>
      <Banner tone="critical" live={false} testId="T-01.hostIsolated">
        {t('notice.N-HOST-ISOLATED', { s: n(s) })}
      </Banner>
      <div aria-live="assertive" className="sr-only" data-testid="T-01.hostIsolatedAnnounce">
        {due !== null ? t('hostLost.sr', { s: n(due) }) : entered ? t('notice.N-HOST-ISOLATED', { s: n(secondsOf(remaining)) }) : null}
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
  const banners = [
    snap.conn.reconnecting ? (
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
