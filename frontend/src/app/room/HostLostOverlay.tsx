// R-06 host lost (ui-spec-entry R-06, US15 AC1/AC2, FS-HL-1/2; screen-grade overlay — contract 1.0.4 D-B4). Over the
// frozen table: a dim of --ink-950 at 72 % and a 400 px card with a 30-second ring (remaining = hostLost.deadlineMs -
// now, local clock), title, body and Leave (ghost). The table stays visible behind it so people can see where it
// stopped; chat input is disabled by ChatComposer (hostLost.chatPaused).
// It is a modal alertdialog (Radix Dialog with role="alertdialog"): focus is trapped on the card, nothing behind it
// can be operated ("no one can act"), Esc and outside clicks do nothing. Opening it is the entry announcement (the
// dialog name + description = title + body); the assertive region inside adds "{s} seconds left" once at 10 s and
// once at 5 s, and empties again once read (3-3 AC-22 ③ — the ring shows the current second). Under reduced motion the ring is hidden and only the number counts (M-HOSTLOST).
// The host coming back (stage leaves host_lost) unmounts it, and focus goes back to what had it before (ui/return-focus);
// the "The host is back" toast is the screen's (useFriendToasts) because it has to outlive this component.
import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { defaults } from '@/config';
import { useI18n } from '../i18n/useT';
import { secondsOf, useCountdown, useThresholdReached } from '../table/useCountdown';
import { Button } from '../ui/Button';
import { useReturnFocus } from '../ui/return-focus';
import { useTransient } from '../ui/useTransient';

const WARN_AT = [10, 5] as const;

export function HostLostOverlay({ deadlineMs, onLeave }: { deadlineMs: number; onLeave: () => void }) {
  const { t, lang } = useI18n();
  // Remaining when the deadline arrived; useCountdown counts it down locally from there.
  const remaining = useMemo(() => Math.max(0, deadlineMs - Date.now()), [deadlineMs]);
  const left = useCountdown(remaining, String(deadlineMs)) ?? 0;
  const s = secondsOf(left);
  const total = defaults.DV7;
  const due = useThresholdReached(s, WARN_AT);
  const spoken = useTransient(due === null ? null : t('hostLost.sr', { s: String(due) }));
  // It opens by itself (no Trigger) and closes by unmounting when the host is back: give focus back to where it was
  // (or the table's <main>) instead of Radix's default, the missing trigger, which leaves it on <body>.
  const focus = useReturnFocus();
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="motion-fade-in-base fixed inset-0 z-(--z-dialog) bg-background/72" />
        <Dialog.Content
          role="alertdialog"
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          data-testid="R-06.card"
          className="motion-fade-in-base fixed top-1/2 left-1/2 z-(--z-dialog) flex w-[calc(100%-var(--s-8))] max-w-100 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-4 rounded-lg bg-raised p-6 text-center shadow-e3"
        >
          <div className="relative size-22" data-testid="R-06.ring">
            <svg aria-hidden="true" viewBox="0 0 36 36" className="size-full -rotate-90 motion-reduce:hidden">
              <circle cx="18" cy="18" r="16" fill="none" strokeWidth="2.5" className="stroke-border" />
              <circle cx="18" cy="18" r="16" fill="none" strokeWidth="2.5" pathLength={1} strokeDasharray={`${Math.min(1, left / total)} 1`} className="stroke-warn" />
            </svg>
            <span aria-hidden="true" className="num absolute inset-0 flex items-center justify-center text-title font-semibold" data-testid="R-06.seconds">
              {new Intl.NumberFormat(lang).format(s)}
            </span>
          </div>
          <Dialog.Title className="text-title-sm font-semibold">{t('hostLost.title')}</Dialog.Title>
          <Dialog.Description className="text-body text-muted-foreground">{t('hostLost.body')}</Dialog.Description>
          <Button variant="ghost" onClick={onLeave} data-testid="R-06.leave">
            {t('table.leave')}
          </Button>
          <div aria-live="assertive" className="sr-only" data-testid="R-06.announce">
            {spoken}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
