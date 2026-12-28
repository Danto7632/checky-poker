// H-01 app home: greeting with the avatar and an edit link, "Play with friends" (two rows high, left — opens R-01),
// Practice, the room-code row, the disclosure line. Cards for screens that do not exist yet (watch bots, recent hands)
// are added by the stories that build them — no dead entry points (US45 AC1).
// Router state from other screens (never the URL, never storage — routes.v1 no_session_notice):
//   {notice: 'roomGone'}        /host after a reload: the info banner, once
//   {notice: 'joinIncomplete'}  /join with no code: the info banner once, focus in the code field
//   {createRoom: {prefill}}     "Same settings, new room", R-04 relay "Try again", R-05 "Open a room": R-01 open
// Each is taken once and cleared from history state, so Back or a reload does not show it again.
// Opening a room: the game services (already warm behind the gate) make the host client, which goes into the tab's
// table session, then /host. The Practice card's "works offline" is backed by the shell warm-up (R0-L29).
// R-01's sheet is its own chunk (room/load.ts), fetched on the first "Play with friends"; if it does not come, an
// inline "This screen didn't load" + Try again replaces nothing else on H-01 (w5-r1-design-pre 1.3, fragment rule).
// 3-3: the "still seated" banner on top (AC-20, StillSeatedBanner) and, with VITE_FEATURE_ARENA, "Watch bots play"
// (A-01 at /arena; the card is absent when the flag is off — no dead entry point). 4-3: RecentHandsStrip under the
// room-code row (the three newest hands + See all, hidden while there are none). Under it the install row (InstallRow:
// the home screen app, drawn only where this browser can add it).
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Bot, Eye, Users } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { RoomSettings } from '@checky/engine/protocol';
import { flags } from '@/config';
import { loadGameServices } from '../composition';
import { useT } from '../i18n/useT';
import { BIG_SCREEN_KEY } from '../room/big-screen';
import type { CreateRoomSheetProps, OpenRoomOptions } from '../room/CreateRoomSheet';
import { loadCreateRoomSheet } from '../room/load';
import { useTableSession } from '../room/TableSessionProvider';
import { useServices } from '../shell/ServicesProvider';
import { Avatar } from '../ui/Avatar';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { InstallRow } from './InstallRow';
import { JoinCodeField } from './JoinCodeField';
import { ModeCard } from './ModeCard';
import { RecentHandsStrip } from './RecentHandsStrip';
import { StillSeatedBanner } from './StillSeatedBanner';
import { StorageBanner } from './StorageBanner';

type Notice = 'roomGone' | 'joinIncomplete';
interface HomeState {
  notice?: Notice;
  createRoom?: { prefill: RoomSettings | null };
}

function readState(state: unknown): HomeState {
  if (typeof state !== 'object' || state === null) return {};
  const s = state as { notice?: unknown; createRoom?: unknown };
  const notice = s.notice === 'roomGone' || s.notice === 'joinIncomplete' ? s.notice : undefined;
  const create = typeof s.createRoom === 'object' && s.createRoom !== null ? (s.createRoom as { prefill?: RoomSettings | null }) : undefined;
  return { ...(notice ? { notice } : {}), ...(create ? { createRoom: { prefill: create.prefill ?? null } } : {}) };
}

export function AppHome() {
  const t = useT();
  const { profile, services } = useServices();
  const session = useTableSession();
  const location = useLocation();
  const navigate = useNavigate();
  const codeField = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sheet, setSheet] = useState<{ prefill: RoomSettings | null } | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [Sheet, setSheetComponent] = useState<ComponentType<CreateRoomSheetProps> | null>(null);
  const [sheetFailed, setSheetFailed] = useState(false);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const fetchSheet = () => {
    if (Sheet !== null || loadingSheet) return;
    setLoadingSheet(true);
    setSheetFailed(false);
    loadCreateRoomSheet().then(
      (m) => {
        setLoadingSheet(false);
        setSheetComponent(() => m.CreateRoomSheet);
      },
      () => {
        setLoadingSheet(false);
        setSheetFailed(true);
      },
    );
  };
  useEffect(() => {
    if (sheet !== null) fetchSheet();
    // fetchSheet reads state it guards itself; the sheet request is what starts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  useEffect(() => {
    const st = readState(location.state);
    if (st.notice === undefined && st.createRoom === undefined) return;
    if (st.notice) setNotice(st.notice);
    if (st.createRoom) setSheet(st.createRoom);
    void navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [location, navigate]);
  useEffect(() => {
    if (notice === 'joinIncomplete') codeField.current?.focus();
  }, [notice]);

  // Whether H-01 is still up, for openRoom's two waits. Set on every mount: StrictMode mounts twice with the same ref.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const openRoom = async (settings: RoomSettings, opts: OpenRoomOptions = { watch: false }) => {
    if (!profile) return;
    setOpenError(null);
    // Big screen (ux37 item 12): the host view reads this flag to draw the watch-only layout for this tab.
    try {
      if (opts.watch) sessionStorage.setItem(BIG_SCREEN_KEY, '1');
      else sessionStorage.removeItem(BIG_SCREEN_KEY);
    } catch {
      // storage blocked: the room still opens, drawn as a normal table
    }
    try {
      const game = await loadGameServices(services);
      if (!mounted.current) return; // the user left: make no room
      // One decider per room (A-AI-BOT.lifetime): the host's AI bots, usage and cap belong to this room.
      const decider = game.createRoomDecider();
      const client = await game.createHost(settings, { ...profile }, decider, { watch: opts.watch });
      if (!mounted.current) {
        client.dispose(); // the user left while the room was being made: no session owns it, so end it here
        return;
      }
      session.begin({ role: 'host', client, settings, decider });
      void services.storage.settings.patch({ lastRoomSettings: settings }).catch(() => undefined);
      setSheet(null);
      void navigate('/host');
    } catch {
      // No room was made (the dealer Worker could not start, the chunk did not load): say so, keep the sheet.
      setOpenError(t('closed.title.worker_fatal'));
    }
  };

  return (
    <>
      <StillSeatedBanner onLeft={() => heading.current?.focus()} />
      <StorageBanner />
      {notice !== null ? (
        <Banner tone="info" onDismiss={() => setNotice(null)} dismissLabel={t('common.close')} testId={`H-01.${notice}`}>
          {t(notice === 'roomGone' ? 'home.roomGone' : 'home.joinIncomplete')}
        </Banner>
      ) : null}
      {profile ? (
        <div className="flex items-center gap-3">
          <Avatar name={profile.nickname} seed={profile.avatarSeed} size={32} />
          {/* tabIndex -1: the programmatic focus target after "Leave table" removes the banner's buttons. */}
          <h1 ref={heading} tabIndex={-1} className="text-title-sm font-semibold">
            {t('home.hi', { name: profile.nickname })}
          </h1>
          <Link to="/settings#profile" className="inline-flex min-h-11 items-center px-1 text-small text-info underline" data-testid="H-01.edit">
            {t('home.edit')}
          </Link>
        </div>
      ) : null}
      {/* One explicit minmax(0, 1fr) column below md: an implicit auto column grows to its widest item's min-content,
          and the code field's input (about 20 characters of mono) pushed it 1.2 px past the 16 px gutter at en 320 px
          (MS-R1 run 2 D-MS1R2-2). */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ModeCard
          onClick={() => {
            setOpenError(null);
            setSheet({ prefill: null });
          }}
          tall
          testId="H-01.friends"
          icon={<Users width={24} height={24} />}
          title={t('home.friends.title')}
          body={t('home.friends.body')}
          meta={t('home.friends.meta')}
        />
        <ModeCard to="/practice" testId="H-01.practice" icon={<Bot width={24} height={24} />} title={t('home.practice.title')} body={t('home.practice.body')} />
        {flags.FEATURE_ARENA ? <ModeCard to="/arena" testId="H-01.arena" icon={<Eye width={24} height={24} />} title={t('home.arena.title')} body={t('home.arena.body')} /> : null}
        <JoinCodeField
          ref={codeField}
          parse={(input) => loadGameServices(services).then((game) => game.parseRoomCode(input))}
          onJoin={(code) => void navigate('/join', { state: { code } })}
        />
      </div>
      <RecentHandsStrip />
      <InstallRow onGone={() => heading.current?.focus()} />
      <p className="mt-auto pt-6 text-small text-muted-foreground">{t('footer.disclosure')}</p>
      {sheet !== null && sheetFailed ? (
        <Banner tone="warn" testId="H-01.sheetFail" actions={<Button size="sm" onClick={fetchSheet} data-testid="H-01.sheetRetry">{t('fail.retry')}</Button>}>
          {t('loadFail.title')}
        </Banner>
      ) : null}
      {Sheet !== null ? <Sheet open={sheet !== null} onOpenChange={(o) => !o && setSheet(null)} prefill={sheet?.prefill ?? null} onOpen={openRoom} error={openError} /> : null}
    </>
  );
}
