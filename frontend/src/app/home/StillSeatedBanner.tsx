// H-01 "Back to the table" (3-3 AC-20, Jonnathan J4 · w5-r2-design-pre section 1). A guest who pressed the browser's
// Back from a table lands on H-01 while their client — and their seat — is still alive (TableSessionProvider keeps it
// above the router). Shown while: a guest client ∧ it has a view (seated, queued, or R-06 host_lost — the seat is kept
// 30 s) ∧ not closed ∧ not failed; it follows the client live, so it goes the moment any of that ends. Joining (no view
// yet) shows nothing: R-03 carries on in the background and the banner appears once the first view arrives.
// info Banner (role=status — read once when it appears), no close button: it states a condition and leaves with it.
//   Back to the table (primary)  -> /join, which draws the SAME client (no new createGuestClient)
//   Leave table (ghost)          -> T-01 Leave's path and rule: my cards live -> the leave.* dialog (Stay / Leave, the
//                                   all-in line); queued -> cancelWait(); otherwise leave(); then session.end()
//                                   (dispose once). A rejected leave() still ends (like T-01). Focus then goes to
//                                   H-01's heading (`onLeft`), not to a button that is gone. The dialog is its own
//                                   chunk (LeaveConfirm), fetched on that press; if it does not come, a toast says
//                                   so and nothing is left (the press can be repeated).
// No other primary on H-01 (the code field's Join is secondary): one primary per screen holds.
import { useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router';
import type { TableClient } from '@/session';
import { useI18n } from '../i18n/useT';
import { useTableSession } from '../room/TableSessionProvider';
import { inLiveHand } from '../table/format';
import { useTableClient } from '../table/useTableClient';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { showToast } from '../ui/Toast';
import type { LeaveConfirmProps } from './LeaveConfirm';
import { loadLeaveConfirm } from './load';

function Seated({ client, onLeft }: { client: TableClient; onLeft: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const session = useTableSession();
  const snap = useTableClient(client);
  const [confirm, setConfirm] = useState(false);
  const [Confirm, setConfirmComponent] = useState<ComponentType<LeaveConfirmProps> | null>(null);
  const view = snap.view;
  if (view === null || snap.closed !== null || snap.conn.stage === 'failed') return null;
  const ask = () =>
    loadLeaveConfirm().then(
      (m) => {
        setConfirmComponent(() => m.default);
        setConfirm(true);
      },
      () => showToast(t('loadFail.title')),
    );
  const leave = () => {
    const done = () => {
      session.end();
      onLeft();
    };
    if (view.me.status === 'WAITING_NEXT') {
      client.cancelWait();
      done();
      return;
    }
    void client
      .leave()
      .catch(() => undefined)
      .finally(done);
  };
  return (
    <>
      <Banner
        tone="info"
        testId="H-01.stillSeated"
        actions={
          <>
            <Button variant="primary" size="sm" onClick={() => void navigate('/join')} data-testid="H-01.backToTable">
              {t('home.backToTable')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => (view.me.status !== 'WAITING_NEXT' && inLiveHand(view) ? void ask() : leave())} data-testid="H-01.leaveTable">
              {t('menu.leave')}
            </Button>
          </>
        }
      >
        {t('home.stillSeated')}
      </Banner>
      {Confirm !== null ? <Confirm open={confirm} onOpenChange={setConfirm} view={view} onLeave={leave} /> : null}
    </>
  );
}

/** Nothing unless this tab holds a guest client. */
export function StillSeatedBanner({ onLeft }: { onLeft: () => void }) {
  const session = useTableSession();
  const room = session.room?.role === 'guest' ? session.room : null;
  return room === null ? null : <Seated client={room.client} onLeft={onLeft} />;
}
