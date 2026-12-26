// /host (routes.v1, R-02 · T-01 host · R-04 relay · R-07 · R-08; US4, US7, US15, US16). Lazy behind GateRoute.
// The host's client was made by R-01 on /app and lives in TableSessionProvider; this route only shows it. No room in
// this tab's memory (a reload ended it — the host's browser runs the room) -> /app, replace, with the router-state
// notice "roomGone" (no_session_fallback / no_session_notice; never in the URL or storage).
// By snapshot:
//   failed + E-NET-RELAY-REGISTER   R-04 relay — Try again = back to R-01 with the same settings, Practice alone
//   failed + anything else          the room stopped (Worker crash / W.FATAL): R-07 worker_fatal from the last view
//   closed                          R-07 — Same settings, new room (bots stay behind) · Practice alone · Home
//   view not yet there              R-02 opening: the invite card's skeleton (the Worker has not answered W.INIT)
//   OPENING / WAITING view          the table, host variant, with R-02 over it (useFriendTable)
//   otherwise                       the table, host variant
// While the room is open the unload guard holds (tab close/reload confirm, in-app moves -> R-08). Every exit from a
// finished room navigates first and ends the session after the move, so this screen never sees "no room" on its way
// out (that would redirect to /app with roomGone). Exits replace /host (like JoinScreen's): left in history, browser
// Back would land on a /host with no room and show roomGone, whose sentence blames a reload that never happened.
import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { PlayerView, RoomSettings, RoomSummary } from '@checky/engine/protocol';
import { handInPlay } from '../table/format';
import { TableLoading } from '../table/TableLoading';
import { TableScreen } from '../table/TableScreen';
import { useTableClient } from '../table/useTableClient';
import { CloseRoomDialog } from './CloseRoomDialog';
import { ConnectFailure } from './ConnectFailure';
import { InviteCard } from './InviteCard';
import { RoomClosedSummary } from './RoomClosedSummary';
import { useTableSession, type ActiveRoom } from './TableSessionProvider';
import { useHandoverSwitch } from './useHandoverSwitch';
import { HandoverSheet, handoverCandidates } from '../table/HandoverSheet';
import { useGameServices } from './useGameServices';
import { useHostUnloadGuard } from './useHostUnloadGuard';

type HostRoomState = Extract<ActiveRoom, { role: 'host' }>;

/** R-07 for a host whose Worker stopped (no RoomSummary arrives): the seats and stacks of the last view. */
export function crashSummary(view: PlayerView | null, settings: RoomSettings): RoomSummary {
  return {
    reason: 'worker_fatal',
    voidedHandId: null,
    handsPlayed: view?.hand?.no ?? 0,
    seats: (view?.seats ?? []).flatMap((s) => (s.occupant === null ? [] : [{ seat: s.seat, name: s.occupant.name, kind: s.occupant.kind, finalStack: s.occupant.stack }])),
    settings,
  };
}

const noop = () => undefined;

function HostRoom({ room }: { room: HostRoomState }) {
  const navigate = useNavigate();
  const session = useTableSession();
  const [game] = useGameServices();
  const snap = useTableClient(room.client);
  const guard = useHostUnloadGuard(room.client);
  useHandoverSwitch(snap.handover); // after the guard: its blocker must have let go before this one navigates
  const [closeOpen, setCloseOpen] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  // Navigate first, end the room once the router has moved: ending first would re-render this route with no room
  // and redirect to /app (roomGone) over the exit the user chose.
  const leaveTo = (to: string, state?: unknown) => {
    void Promise.resolve(navigate(to, { replace: true, state })).then(session.end);
  };
  const newRoom = (prefill: RoomSettings) => leaveTo('/app', { createRoom: { prefill } });

  if (snap.conn.stage === 'failed' && snap.conn.error === 'E-NET-RELAY-REGISTER') {
    const diagnose = game.kind === 'ready' ? game.game.diagnose : () => Promise.reject(new Error('no game services'));
    return <ConnectFailure code="E-NET-RELAY-REGISTER" stages={[]} diagnose={diagnose} onRetry={() => newRoom(room.settings)} onPractice={() => leaveTo('/practice')} />;
  }
  const summary = snap.closed ?? (snap.conn.stage === 'failed' ? crashSummary(snap.view, room.settings) : null);
  if (summary !== null) {
    return <RoomClosedSummary summary={summary} lastView={snap.view} onNewRoom={() => newRoom(summary.settings)} onPractice={() => leaveTo('/practice')} onHome={() => leaveTo('/app')} />;
  }
  if (snap.view === null) {
    return (
      <>
        <TableLoading />
        <div className="fixed inset-0 flex items-center justify-center p-4">
          <InviteCard invite={null} compact={false} canStart={false} onStart={() => room.client.start()} onAddBot={null} />
        </div>
      </>
    );
  }
  const askClose = () => setCloseOpen(true);
  return (
    <>
      <TableScreen
        client={room.client}
        room={{ role: 'host', host: room.client, onCloseRoom: askClose, onCancelWait: noop }}
        computeMetrics={game.kind === 'ready' ? game.game.computeMetrics : undefined}
        liveOdds={snap.view.room.settings.liveEquity}
        onLiveOdds={(on) => room.client.setOption({ liveEquity: on })}
        onLeave={askClose}
        onRestart={noop}
        devTap={game.kind === 'ready' ? () => game.game.devTap(room.client) : undefined}
        bots={{ decider: room.decider ?? null, ai: game.kind === 'ready' ? game.game.ai : null }}
      />
      <CloseRoomDialog
        open={closeOpen || guard.blocked}
        onOpenChange={(o) => {
          setCloseOpen(o);
          if (!o) guard.reset();
        }}
        handInPlay={handInPlay(snap.view.room.phase)}
        onHandover={
          handoverCandidates(snap.view).length > 0
            ? () => {
                setCloseOpen(false);
                guard.reset();
                setHandoverOpen(true);
              }
            : null
        }
        onClose={(mode) => {
          room.client.close(mode);
          setCloseOpen(false);
          guard.reset();
        }}
      />
      <HandoverSheet open={handoverOpen} onOpenChange={setHandoverOpen} view={snap.view} host={room.client} leaveFirst />
    </>
  );
}

export default function HostScreen() {
  const navigate = useNavigate();
  const session = useTableSession();
  const room = session.room?.role === 'host' ? session.room : null;
  // Only a /host opened without a room (a reload) goes home with the notice. A room that was here and is gone now was
  // left or handed over: that exit has its own way (it may still be loading the next screen while this one shows).
  const had = useRef(false);
  useEffect(() => {
    if (room !== null) had.current = true;
    else if (!had.current) navigate('/app', { replace: true, state: { notice: 'roomGone' } });
  }, [room, navigate]);
  return room === null ? null : <HostRoom room={room} />;
}
