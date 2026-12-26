// Host handover, the session switch (ux37 item 18). When snapshot.handover appears, this tab's session moves on:
//   become_host  -> the guest client is disposed (no leave(): the seat stays) and the new host client begins; /host
//   become_guest -> the old host client is disposed and the same code is joined again as a guest (seat kept); /join
//   left         -> the old host client is disposed; home
// session.handoff() disposes the old client without leave() and never touches the new one, so neither the unload
// guard nor the route's cleanup closes the room that now lives here. A toast says what happened.
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { ClientSnapshot } from '@/session';
import { useI18n } from '../i18n/useT';
import { showToast } from '../ui/Toast';
import { useTableSession } from './TableSessionProvider';

export function useHandoverSwitch(handover: ClientSnapshot['handover']): void {
  const session = useTableSession();
  const navigate = useNavigate();
  const { t } = useI18n();
  const done = useRef<ClientSnapshot['handover']>(null);
  useEffect(() => {
    if (handover === undefined || handover === null || done.current === handover) return;
    done.current = handover;
    if (handover.kind === 'become_host') {
      session.handoff({ role: 'host', client: handover.client, settings: handover.settings });
      showToast(t('handover.toast.host'), { announce: true });
      void navigate('/host', { replace: true });
    } else {
      // Navigate first, let go of the old client once the router has moved: without a room /host sends itself to /app
      // with "your room ended" (HostScreen), over the way chosen here.
      const from = session.room?.client;
      const moved =
        handover.kind === 'become_guest'
          ? navigate('/join', { replace: true, state: { code: handover.code } })
          : navigate('/app', { replace: true });
      void Promise.resolve(moved).then(() => {
        if (from !== undefined) session.handoff(null, from);
      });
      showToast(t(handover.kind === 'become_guest' ? 'handover.toast.guest' : 'handover.toast.left'), { announce: true });
    }
  }, [handover, session, navigate, t]);
}
