// T-01 Leave's leave.* confirmation outside the table: H-01's "Leave table" for a seated guest whose cards are live
// (3-3 AC-20 — its own chunk, home/load.ts, fetched on that press, so the pre-gate entry does not carry the Radix
// alert dialog), and /join's "another room while my cards are live" (w5-r2-design-pre 4.2 — statically, in the
// JoinScreen chunk).
import type { PlayerView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { formatChips } from '../table/format';
import { ConfirmDialog } from '../ui/Dialog';

export interface LeaveConfirmProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: PlayerView;
  onLeave: () => void;
  testId?: string;
}

export default function LeaveConfirm({ open, onOpenChange, view, onLeave, testId = 'H-01.leaveDialog' }: LeaveConfirmProps) {
  const { t, lang } = useI18n();
  const me = view.seats.find((s) => s.occupant?.isMe)?.occupant ?? null;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('leave.title')}
      body={
        <>
          <p>{t('leave.body', { chips: formatChips(view.room.settings.startStack, lang) })}</p>
          {me?.inHand?.allIn ? <p className="mt-2">{t('leave.allIn')}</p> : null}
        </>
      }
      safeLabel={t('leave.stay')}
      confirmLabel={t('leave.cta')}
      onConfirm={onLeave}
      testId={testId}
    />
  );
}
