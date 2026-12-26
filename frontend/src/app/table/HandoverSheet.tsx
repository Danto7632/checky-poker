// Host handover (ux37 item 18): give the room to a connected guest who has a seat. The host picks the guest and
// whether they stay as a player or hand over and leave; during a hand the move waits for the hand to end (said in
// the sheet). host.handover() resolves with an Ack; a refusal keeps the sheet open with the reason line.
import { useState } from 'react';
import type { PlayerView, SeatIndex } from '@checky/engine/protocol';
import type { HostTableClient } from '@/session';
import { useI18n } from '../i18n/useT';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { Sheet } from '../ui/Sheet';
import { showToast } from '../ui/Toast';

/** Guests who can take the room: people (not bots, not me) on a seat, connected. */
export function handoverCandidates(view: PlayerView): { seat: SeatIndex; name: string }[] {
  return view.seats.flatMap((s) => {
    const o = s.occupant;
    if (o === null || o.kind !== 'human' || o.isMe) return [];
    if (o.status === 'DISCONNECTED' || o.status === 'LEFT' || o.status === 'KICKED' || o.status === 'CONNECTING') return [];
    return [{ seat: s.seat, name: o.name }];
  });
}

export function HandoverSheet({
  open,
  onOpenChange,
  view,
  host,
  leaveFirst = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: PlayerView;
  host: HostTableClient;
  /** Opened from the close dialog: "Hand over and leave" is preselected. */
  leaveFirst?: boolean;
}) {
  const { t } = useI18n();
  const guests = handoverCandidates(view);
  const [seat, setSeat] = useState<SeatIndex | null>(null);
  const [leave, setLeave] = useState(leaveFirst);
  const [state, setState] = useState<'idle' | 'busy' | 'waiting' | 'refused'>('idle');
  const chosen = guests.find((g) => g.seat === seat) ?? null;
  const inHand = view.hand !== null && view.room.phase === 'IN_HAND';
  const confirm = () => {
    if (chosen === null || state === 'busy') return;
    const refused = () => {
      setState('refused');
      if (inHand) showToast(t('handover.refused'), { announce: true });
    };
    // A running hand goes on first, and the host may be on turn in it: the sheet gets out of the way at once.
    if (inHand) {
      onOpenChange(false);
      showToast(t('handover.afterHand', { name: chosen.name }), { announce: true });
    } else setState('busy');
    void host.handover(chosen.seat, { leave }).then((ack) => (ack.ok ? setState('waiting') : refused()), refused);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('handover.title')} closeLabel={t('common.close')} testId="T-11.sheet">
      <div className="flex flex-col gap-4">
        {guests.length === 0 ? <p className="text-body text-muted-foreground">{t('handover.nobody')}</p> : null}
        <ul className="flex flex-col gap-2">
          {guests.map((g) => (
            <li key={g.seat}>
              <Button
                variant={seat === g.seat ? 'primary' : 'secondary'}
                aria-pressed={seat === g.seat}
                onClick={() => setSeat(g.seat)}
                data-testid={`T-11.guest${g.seat}`}
              >
                {g.name}
              </Button>
            </li>
          ))}
        </ul>
        <Segmented
          label={t('handover.after')}
          value={leave ? 'leave' : 'stay'}
          onChange={(v) => setLeave(v === 'leave')}
          options={[
            { value: 'stay', label: t('handover.stay'), testId: 'T-11.stay' },
            { value: 'leave', label: t('handover.leave'), testId: 'T-11.leave' },
          ]}
        />
        {state === 'waiting' || (inHand && chosen !== null) ? (
          <p className="text-small text-muted-foreground" role="status" data-testid="T-11.waiting">
            {t(inHand ? 'handover.afterHand' : 'handover.moving', { name: chosen?.name ?? '' })}
          </p>
        ) : null}
        {state === 'refused' ? <Banner tone="critical">{t('handover.refused')}</Banner> : null}
        <Button variant="primary" onClick={confirm} disabled={chosen === null || state === 'waiting'} loading={state === 'busy'} data-testid="T-11.confirm">
          {t('handover.cta')}
        </Button>
      </div>
    </Sheet>
  );
}
