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
// Another room while this tab holds a client (lead kickoff L2 (b), w5-r2-design-pre 4.2): a new /join#CODE in the
// address bar (`hashchange` — boot.ts captures it like a first load) or a code typed on H-01 under the "still seated"
// banner goes through room/join-request.ts decideJoin: same room -> nothing; joining or ended -> join now; seated ->
// T-01 Leave's rule (the leave.* dialog only while my cards are live; Stay keeps the table) and then the new room;
// R-06 -> leave at once; a code that does not parse -> stay + the "joinIncomplete" toast. cp.boot.v1 is cleared
// whatever happens, so a reload never takes a request the user declined. The newest request wins (the dialog keeps
// one pending code). While the dialog is up the table is `covered`: its open sheets close, one modal at a time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { ConnStage } from '@checky/engine/protocol';
import type { ClientSnapshot, TableClient } from '@/session';
import { loadGameServices } from '../composition';
import type { GameServices } from '../game-services';
import { useI18n } from '../i18n/useT';
import { clearBootInvite, readBootInvite, subscribeBootInvite } from '../shell/boot';
import LeaveConfirm from '../home/LeaveConfirm';
import { showToast } from '../ui/Toast';
import { LoadFailScreen } from '../shell/LoadFailScreen';
import { useServices } from '../shell/ServicesProvider';
import { TableLoading } from '../table/TableLoading';
import { TableScreen } from '../table/TableScreen';
import { useTableClient } from '../table/useTableClient';
import { JoiningScreen, type JoinStep } from './ConnectStepper';
import { ConnectFailure, type StageTime } from './ConnectFailure';
import { JoinRejected } from './JoinRejected';
import { rejectVariant } from './reject-variant';
import { decideJoin } from './join-request';
import { RoomClosedSummary } from './RoomClosedSummary';
import { useTableSession, type ActiveRoom } from './TableSessionProvider';
import { useHandoverSwitch } from './useHandoverSwitch';
import { useGameServices } from './useGameServices';

type GuestRoom = Extract<ActiveRoom, { role: 'guest' }>;

// A React key per client object (keys must be strings): the n-th client this page made.
const clientKeys = new WeakMap<TableClient, string>();
let clientCount = 0;
function clientKey(client: TableClient): string {
  let key = clientKeys.get(client);
  if (key === undefined) {
    clientCount += 1;
    key = `client${clientCount}`;
    clientKeys.set(client, key);
  }
  return key;
}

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

function GuestRoomView({ room, game, covered }: { room: GuestRoom; game: GameServices; covered: boolean }) {
  const navigate = useNavigate();
  const session = useTableSession();
  const { profile } = useServices();
  const snap = useTableClient(room.client);
  useHandoverSwitch(snap.handover);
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
    // Keyed by the client (3-3 AC-22 ⑥): a retried client that fails at once is a new failure — its offline-at-failure
    // reading and diagnosis start over instead of carrying the previous client's.
    return <ConnectFailure key={clientKey(room.client)} code={error ?? 'E-NET-RELAY-UNREACHABLE'} stages={stages} diagnose={game.diagnose} onRetry={again} onPractice={() => leaveTo('/practice')} />;
  }
  if (snap.closed !== null) {
    const settings = snap.closed.settings;
    return <RoomClosedSummary summary={snap.closed} lastView={snap.view} onNewRoom={() => leaveTo('/app', { createRoom: { prefill: settings } })} onPractice={() => leaveTo('/practice')} onHome={() => leaveTo('/app')} />;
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
          void room.client.leave().catch(() => undefined);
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
      covered={covered}
    />
  );
}

export default function JoinScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const session = useTableSession();
  const { t } = useI18n();
  const { services, profile } = useServices();
  const [game, retryGame] = useGameServices();
  const [missing, setMissing] = useState(false);
  // The code waiting behind the leave.* dialog (one dialog; a newer request replaces the code).
  const [pending, setPending] = useState<string | null>(null);
  const stateCode = (location.state as { code?: unknown } | null)?.code;
  const typed = typeof stateCode === 'string' ? stateCode : null;
  const current = session.room?.role === 'guest' ? session.room : null;
  const currentRef = useRef(current);
  currentRef.current = current;

  // Whether this screen is still up: join() also runs after a leave() that can take a moment, and a user who moved on
  // meanwhile must not be put in the new room (CR-04). Set on every mount (StrictMode mounts twice with the same ref),
  // and declared before the first-load effect below, which joins.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const join = useCallback(
    (code: string) => {
      if (!mounted.current || game.kind !== 'ready' || !profile) return;
      try {
        session.begin({ role: 'guest', client: game.game.createGuest(code, { ...profile }), code: game.game.parseRoomCode(code) });
      } catch {
        setMissing(true); // E-JOIN-CODE-FORMAT: a link without usable room details
      }
    },
    [game, profile, session],
  );

  /** One request (a new fragment or a typed code) against the client this tab holds — the decideJoin table. */
  const request = useCallback(
    (raw: string) => {
      if (game.kind !== 'ready' || !profile) return;
      const live = currentRef.current;
      let next: string | null;
      try {
        next = game.game.parseRoomCode(raw);
      } catch {
        next = null;
      }
      clearBootInvite(); // considered once, whatever the outcome (a reload must not replay it)
      const action = decideJoin(live === null ? null : { code: live.code, snap: live.client.getSnapshot() }, next);
      switch (action.kind) {
        case 'missing':
          setMissing(true);
          return;
        case 'invalid':
          showToast(t('home.joinIncomplete'));
          return;
        case 'ignore':
          setPending(null);
          return;
        case 'join':
          setPending(null);
          join(raw);
          return;
        case 'confirm':
          setPending(raw);
          return;
        case 'leave': {
          setPending(null);
          const old = live!.client;
          if (action.via === 'cancelWait') {
            // Not dealt in: begin() gives the place up (leave) as it replaces the client — TableSessionProvider retire().
            join(raw);
          } else {
            // T-01 / R-06 Leave: leave() resolves by contract; a rejection (transport gone) still moves on.
            void old
              .leave()
              .catch(() => undefined)
              .finally(() => join(raw));
          }
          return;
        }
      }
    },
    [game, profile, join, t],
  );

  // First load: the typed code > the invite fragment boot moved > this tab's seat. With a client already here, a typed
  // code for another room is a request (the H-01 code field under "still seated"), not a silent replacement.
  useEffect(() => {
    if (game.kind !== 'ready' || !profile) return;
    if (current !== null) {
      if (typed !== null && current.code !== safeParse(game.game, typed)) request(typed);
      return;
    }
    const code = typed ?? readBootInvite() ?? game.game.activeGuestRoom()?.code ?? null;
    if (code === null) return setMissing(true);
    join(code);
    // Tried once either way: a malformed invite must not make P-01 ask "Join as…?" again on a later /join in this tab.
    clearBootInvite();
    // Runs once per resolved code; `current` changing to the client it just made must not run it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, profile, typed]);
  // A fragment edited in the address bar of this open tab (hashchange): boot captured it into cp.boot.v1.
  useEffect(
    () =>
      subscribeBootInvite(() => {
        const code = readBootInvite();
        // The router still holds the old location (replaceState does not tell it): drop the hash there too.
        void navigate('/join', { replace: true, state: null });
        if (code !== null) request(code);
      }),
    [navigate, request],
  );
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
  // The view the leave.* question is about (pending is only ever set while a seated table is shown).
  const seatedView = current.client.getSnapshot().view;
  const leaveForPending = () => {
    const code = pending;
    setPending(null);
    if (code === null) return;
    void current.client
      .leave()
      .catch(() => undefined)
      .finally(() => join(code));
  };
  return (
    <>
      <GuestRoomView room={current} game={game.game} covered={pending !== null} />
      {seatedView !== null ? (
        <LeaveConfirm testId="R-03.leaveDialog" view={seatedView} open={pending !== null} onOpenChange={(o) => !o && setPending(null)} onLeave={leaveForPending} />
      ) : null}
    </>
  );
}

function safeParse(game: GameServices, code: string): string | null {
  try {
    return game.parseRoomCode(code);
  } catch {
    return null;
  }
}
