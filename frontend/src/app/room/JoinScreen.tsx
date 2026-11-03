// /join (routes.v1, R-03 · R-04 · R-05 · T-01 guest · R-06 · R-07; US5, US6, US14, US15, US17). Lazy behind
// GateRoute (P-01's confirm variant for an invite link runs there first).
// Which room (in this order): the code in router state (typed on H-01 — codes never go into an in-app URL) > the
// invite fragment boot moved to cp.boot.v1 > this tab's seat (session getActiveGuestRoom, same-tab reload) > the
// guest client already in this tab's session. None, or a code that does not parse -> /app (replace) with the
// router-state notice "joinIncomplete" (no_session_fallback). cp.boot.v1 is deleted once it has been tried: right after
// the client exists, or when its code did not parse.
// By conn.stage: failed + E-JOIN-* -> R-05 (reject-variant) · failed + network codes -> R-04 · closed -> R-07 · no view
// yet -> R-03 · otherwise the table (guest), with R-06 over it while the host is lost.
// R-03's step (w5-r1-design-pre 9.6): a join stage is its own step; `ready` or `host_lost` with no view yet is "Taking a
// seat" (welcomed, the first view or the host's answer is what we wait for); `reconnecting` — the device went offline
// mid-join, session keeps its DV19 limits running underneath — keeps the last join step seen, which the snapshot does
// not carry. There is no "all done" step. One banner under the steps: E-NET-OFFLINE -> table.offline, else host_lost ->
// hostLost.title. Step limits and failure detection are session's; the screen only records when each step began, for
// the diagnostics step timings.
// Try again / Use this tab dispose the failed client and make a new one with the same code (R-03 from the start).
// Every exit navigates first (replacing /join, so browser Back cannot land on a room the user left) and ends the
// session after the move. The typed code is also taken out of the history entry once its client exists.
// The game services chunk failing to load is X-01's load failure (Try again re-imports it, Go home), not a skeleton.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { ConnStage } from '@checky/engine/protocol';
import type { ClientSnapshot, TableClient } from '@/session';
import { loadGameServices } from '../composition';
import type { GameServices } from '../game-services';
import { clearBootInvite, readBootInvite } from '../shell/boot';
import { LoadFailScreen } from '../shell/LoadFailScreen';
import { useServices } from '../shell/ServicesProvider';
import { TableLoading } from '../table/TableLoading';
import { TableScreen } from '../table/TableScreen';
import { useTableClient } from '../table/useTableClient';
import { JoiningScreen, type JoinStep } from './ConnectStepper';
import { ConnectFailure, type StageTime } from './ConnectFailure';
import { JoinRejected } from './JoinRejected';
import { rejectVariant } from './reject-variant';
import { RoomClosedSummary } from './RoomClosedSummary';
import { useTableSession, type ActiveRoom } from './TableSessionProvider';
import { useGameServices } from './useGameServices';

type GuestRoom = Extract<ActiveRoom, { role: 'guest' }>;

const STEPS: readonly ConnStage[] = ['idle', 'finding_room', 'connecting_host', 'taking_seat'];
/** R-03's step for a stage; stages missing here (reconnecting) fall back to the last join stage seen. */
const STEP_OF: Partial<Record<ConnStage, JoinStep>> = {
  idle: 'find',
  finding_room: 'find',
  connecting_host: 'connect',
  taking_seat: 'seat',
  ready: 'seat',
  host_lost: 'seat',
};

/** Still joining: no table to draw yet and nothing ended (an offline `reconnecting` over a join step counts). */
const isJoining = (snap: ClientSnapshot) => snap.view === null && snap.closed === null && snap.conn.stage !== 'failed';

/**
 * Time spent in each connection step this client went through, as the screen saw the stages change, and the last step
 * seen (what R-03 keeps showing while session reads `reconnecting` over it). A step's time runs until the join ends —
 * an offline spell inside a step is part of that step.
 */
function useStageTimes(client: TableClient, snap: ClientSnapshot): { stages: StageTime[]; step: JoinStep } {
  const marks = useRef<{ client: TableClient; seen: { stage: ConnStage; at: number }[]; endedAt: number | null }>({ client, seen: [], endedAt: null });
  if (marks.current.client !== client) marks.current = { client, seen: [], endedAt: null };
  const m = marks.current;
  const stage = snap.conn.stage;
  if (STEPS.includes(stage) && m.seen.at(-1)?.stage !== stage) m.seen.push({ stage, at: Date.now() });
  if (!isJoining(snap) && m.endedAt === null && m.seen.length > 0) m.endedAt = Date.now();
  const end = m.endedAt ?? Date.now();
  const stages = m.seen.filter((s) => s.stage !== 'idle').map((s, i, all) => ({ stage: s.stage, ms: (all[i + 1]?.at ?? end) - s.at }));
  return { stages, step: STEP_OF[m.seen.at(-1)?.stage ?? 'idle'] ?? 'find' };
}

function GuestRoomView({ room, game }: { room: GuestRoom; game: GameServices }) {
  const navigate = useNavigate();
  const session = useTableSession();
  const { profile } = useServices();
  const snap = useTableClient(room.client);
  const { stages, step } = useStageTimes(room.client, snap);
  const leaveTo = (to: string, state?: unknown) => {
    void Promise.resolve(navigate(to, { replace: true, state })).then(session.end);
  };
  const again = () => {
    if (profile) session.begin({ role: 'guest', client: game.createGuest(room.code, { ...profile }), code: room.code });
  };
  const { stage, error } = snap.conn;

  if (stage === 'failed') {
    const variant = rejectVariant(snap.conn);
    if (variant !== null) {
      return (
        <JoinRejected
          variant={variant}
          actions={{
            retry: again,
            useHere: again,
            openRoom: () => leaveTo('/app', { createRoom: { prefill: null } }),
            practice: () => leaveTo('/practice'),
            home: () => leaveTo('/app'),
            reload: () => window.location.reload(),
            close: () => {
              window.close();
              // A tab the script did not open usually stays open: then go home.
              setTimeout(() => leaveTo('/app'), 300);
            },
          }}
        />
      );
    }
    return <ConnectFailure code={error ?? 'E-NET-RELAY-UNREACHABLE'} stages={stages} diagnose={game.diagnose} onRetry={again} onPractice={() => leaveTo('/practice')} />;
  }
  if (snap.closed !== null) {
    const settings = snap.closed.settings;
    return <RoomClosedSummary summary={snap.closed} onNewRoom={() => leaveTo('/app', { createRoom: { prefill: settings } })} onPractice={() => leaveTo('/practice')} onHome={() => leaveTo('/app')} />;
  }
  if (isJoining(snap)) {
    const notice = error === 'E-NET-OFFLINE' ? 'offline' : stage === 'host_lost' ? 'hostLost' : null;
    return <JoiningScreen step={STEP_OF[stage] ?? step} display={game.formatRoomCode(room.code)} notice={notice} onCancel={() => leaveTo('/app')} />;
  }
  return (
    <TableScreen
      client={room.client}
      room={{
        role: 'guest',
        host: null,
        onCloseRoom: () => undefined,
        onCancelWait: () => {
          room.client.cancelWait();
          leaveTo('/app');
        },
      }}
      computeMetrics={game.computeMetrics}
      liveOdds={false}
      onLiveOdds={() => undefined}
      onLeave={() => {
        // leave() resolves by contract; a rejection (transport gone) still takes the user home.
        void room.client
          .leave()
          .catch(() => undefined)
          .finally(() => leaveTo('/app'));
      }}
      onRestart={() => undefined}
      devTap={() => game.devTap(room.client)}
    />
  );
}

export default function JoinScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useTableSession();
  const { services, profile } = useServices();
  const [game, retryGame] = useGameServices();
  const [missing, setMissing] = useState(false);
  const stateCode = (location.state as { code?: unknown } | null)?.code;
  const typed = typeof stateCode === 'string' ? stateCode : null;
  const current = session.room?.role === 'guest' ? session.room : null;

  useEffect(() => {
    if (game.kind !== 'ready' || !profile) return;
    if (current !== null && (typed === null || current.code === game.game.parseRoomCode(typed))) return;
    const code = typed ?? readBootInvite() ?? game.game.activeGuestRoom()?.code ?? null;
    if (code === null) return setMissing(true);
    try {
      const client = game.game.createGuest(code, { ...profile });
      session.begin({ role: 'guest', client, code: game.game.parseRoomCode(code) });
    } catch {
      setMissing(true); // E-JOIN-CODE-FORMAT: a link without usable room details
    }
    // Tried once either way: a malformed invite must not make P-01 ask "Join as…?" again on a later /join in this tab.
    clearBootInvite();
    // Runs once per resolved code; `current` changing to the client it just made must not run it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, profile, typed]);
  // Once a client exists, the typed code leaves this history entry (session keeps the seat for a same-tab reload): an
  // old entry still holding it would, on Back / Forward, make a second client for that room without asking. Runs after
  // the render that has the client, so the effect above never sees "no code and no client".
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (current !== null && typed !== null) void navigate(`${pathname}${search}${hash}`, { replace: true, state: null });
  }, [current, typed, navigate, pathname, search, hash]);
  useEffect(() => {
    if (missing) navigate('/app', { replace: true, state: { notice: 'joinIncomplete' } });
  }, [missing, navigate]);

  if (game.kind === 'failed') {
    // Re-import first (LoadFailScreen shows Try again as loading meanwhile, and stays put if it fails again); once it
    // is there, `retryGame` lets useGameServices pick up the now-cached services.
    return <LoadFailScreen onRetry={() => loadGameServices(services).then(retryGame)} onHome={() => void navigate('/app', { replace: true })} />;
  }
  if (current === null || game.kind !== 'ready') return <TableLoading />;
  return <GuestRoomView room={current} game={game.game} />;
}
