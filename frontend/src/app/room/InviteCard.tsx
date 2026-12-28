// R-02 invite card (ui-spec-entry R-02, US4 AC1/AC4/AC5/AC6, US7 AC2, FS-HOST-2/3/5), drawn over the felt while the
// host's room opens and waits (phase OPENING, WAITING). The address bar is never an invite (the code lives in the fragment, which boot
// strips), so "Copy link" is THE way to share — also on the HUD room chip and in the menu.
//   loading  opening_room (the relays have not registered the room yet; the code already exists) -> "Opening…" and
//            skeleton fields
//   empty    only me: the whole card — link field + Copy link (+ Share… where the browser has it), the room code
//            (mono) + Copy code, Add a bot while you wait, Start game
//   partial  someone joined (`compact`): code + Copy link + Start game
//   error    clipboard refused (E-UI-CLIPBOARD): toast invite.clipboardFail AND the link field selected, so it can be
//            copied by hand (the field is the recovery path — a toast alone is never the end of an error; the compact
//            card shows the field from then on) ·
//            start() -> {ok:false, E-ROOM-START-MIN-PLAYERS}: the reason line under Start
// Start is enabled when two seats hold chips and are ACTIVE (display rule; the reducer has the last word and its
// Ack refusal is shown inline). Copied = label swap for 2 s + one polite announcement, no toast (M-COPY).
// Clipboard and share run inside the click handler (secure context + user activation); a cancelled share
// (AbortError) is not an error.
// Layout C (a phone held sideways, `flat`): the card stands in the column at the right of the felt instead (useFriendTable
// `aside`, table/BottomSlot — `data-wide` gives that column its width), so the empty seats around the felt stay in
// reach: no card of its own there, the code first with its copy button an icon, no link field unless a copy was
// refused, no QR code and no "Add a bot" (the seats' "+" do that).
import { useEffect, useId, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Check, Copy, Share2 } from 'lucide-react';
import type { InviteInfo } from '@/session';
import type { Ack } from '@/session';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import { QrCode } from '../ui/QrCode';
import { Skeleton } from '../ui/Skeleton';
import { showToast } from '../ui/Toast';
import { COPIED_MS, copyText } from './copy';

export interface InviteCardProps {
  /** null = R-02 opening: the code exists but the room is not reachable yet (conn opening_room), so it is withheld. */
  invite: InviteInfo | null;
  /** Someone else is seated: the card folds to code + Copy link + Start game. */
  compact: boolean;
  canStart: boolean;
  onStart: () => Promise<Ack>;
  /** Seats a house bot in the first free seat; absent when no seat is free. */
  onAddBot: (() => void) | null;
}


export function InviteCard({ invite, compact, canStart, onStart, onAddBot }: InviteCardProps) {
  const t = useT();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<'link' | 'code' | null>(null);
  const [startError, setStartError] = useState(false);
  const [starting, setStarting] = useState(false);
  // Bumped on every refused copy: shows the link field (compact card too) and selects it once it is rendered.
  const [refused, setRefused] = useState(0);
  const whyId = useId();
  useEffect(() => {
    if (refused === 0) return;
    field.current?.focus();
    field.current?.select();
  }, [refused]);
  useEffect(() => {
    if (copied === null) return undefined;
    const id = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);
  useEffect(() => {
    if (canStart) setStartError(false);
  }, [canStart]);

  const copy = (what: 'link' | 'code') => {
    if (invite === null) return;
    void copyText(what === 'link' ? invite.link : invite.display).then((ok) => {
      if (ok) return setCopied(what);
      showToast(t('invite.clipboardFail'));
      setRefused((n) => n + 1);
    });
  };
  const share = () => {
    if (invite === null) return;
    navigator.share({ url: invite.link }).catch(() => undefined); // AbortError = the user closed the share sheet
  };
  // While !canStart the Button is aria-disabled and swallows the click, so this runs only when Start can be tried.
  const start = () => {
    setStarting(true);
    void onStart()
      .then((ack) => setStartError(!ack.ok && ack.code === 'E-ROOM-START-MIN-PLAYERS'))
      .finally(() => setStarting(false));
  };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copyLabel = (what: 'link' | 'code') => (copied === what ? t('invite.copied') : t(what === 'link' ? 'invite.copyLink' : 'invite.copyCode'));
  const copyIcon = (what: 'link' | 'code') => (copied === what ? <Check aria-hidden="true" width={16} height={16} /> : <Copy aria-hidden="true" width={16} height={16} />);

  const startBlock = (
    <div className="flex flex-col gap-1">
      <Button variant="primary" onClick={start} disabled={!canStart} loading={starting} aria-describedby={!canStart || startError ? whyId : undefined} data-testid="R-02.start">
        {t('invite.start')}
      </Button>
      {!canStart || startError ? (
        <p id={whyId} className="text-small text-muted-foreground" data-testid="R-02.startWhy">
          {t('invite.start.disabled')}
        </p>
      ) : null}
    </div>
  );

  return (
    <section aria-labelledby="R-02-title" className="flex w-full max-w-toast flex-col gap-4 rounded-lg bg-raised p-5 shadow-e2 flat:max-w-none flat:gap-2 flat:bg-transparent flat:p-0 flat:shadow-none" data-testid="R-02.card" data-compact={compact} data-wide="">
      <h2 id="R-02-title" className="text-title-sm font-semibold flat:-order-2 flat:text-body">
        {t('invite.title')}
      </h2>
      {invite === null ? (
        <div className="flex flex-col gap-3" data-testid="R-02.loading">
          <p className="text-small text-muted-foreground">{t('create.opening')}</p>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-40" />
        </div>
      ) : (
        <>
          {compact ? null : <p className="text-body text-muted-foreground flat:hidden">{t('invite.body')}</p>}
          {compact && refused === 0 ? null : (
            <input
              ref={field}
              readOnly
              value={invite.link}
              aria-label={t('invite.link')}
              onFocus={(e) => e.currentTarget.select()}
              className={clsx('h-11 w-full rounded-md border border-border-strong bg-input px-3 font-mono text-small text-foreground', refused === 0 && 'flat:hidden')}
              data-testid="R-02.link"
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => copy('link')} icon={copyIcon('link')} data-testid="R-02.copyLink">
              {copyLabel('link')}
            </Button>
            {canShare && !compact ? (
              <Button onClick={share} icon={<Share2 aria-hidden="true" width={16} height={16} />} data-testid="R-02.share">
                {t('invite.share')}
              </Button>
            ) : null}
          </div>
          {/* A QR code for phones to join by camera: from 640 px only, so the phone layout keeps its height. */}
          {compact ? null : (
            <div className="hidden items-center gap-3 sm:flex flat:hidden" data-testid="R-02.qr">
              <QrCode text={invite.link} label={t('qr.scan')} className="w-32" />
              <span aria-hidden="true" className="text-small text-muted-foreground">
                {t('qr.scan')}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 flat:-order-1">
            <div className="flex flex-col">
              <span className="text-small text-muted-foreground">{t('invite.code')}</span>
              <span className="font-mono text-title-sm font-semibold tracking-wide" data-testid="R-02.code">
                {invite.display}
              </span>
            </div>
            {compact ? null : (
              <Button size="sm" onClick={() => copy('code')} icon={copyIcon('code')} data-testid="R-02.copyCode">
                <span className="flat:sr-only">{copyLabel('code')}</span>
              </Button>
            )}
          </div>
          {!compact && onAddBot !== null ? (
            <Button variant="ghost" onClick={onAddBot} className="-ml-4 self-start flat:hidden" data-testid="R-02.addBot">
              {t('invite.addBot')}
            </Button>
          ) : null}
          {startBlock}
        </>
      )}
      <p className="text-small text-subtle">{t('invite.keepOpen')}</p>
      <span aria-live="polite" className="sr-only">
        {copied !== null ? t('invite.copied') : ''}
      </span>
    </section>
  );
}
