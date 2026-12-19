// The screens this story owns, rendered with real providers for the cross-cutting suites (guardrails, test ids,
// axe). Each entry resolves once its content is on screen. Tests only.
import type { ReactElement } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { vi } from 'vitest';
import type { DecisionMetrics } from '@checky/analysis';
import type { Lang } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import { AdultCheckSlot } from '../gate/AdultCheckSlot';
import { AgeBlockedScreen } from '../gate/AgeBlockedScreen';
import { DisclosureScreen } from '../gate/DisclosureScreen';
import { NicknameScreen } from '../gate/NicknameScreen';
import { AppHome } from '../home/AppHome';
import { defaultChoice, PracticeSetup } from '../practice/PracticeSetup';
import { SettingsScreen } from '../settings/SettingsScreen';
import { AppShell } from '../shell/AppShell';
import { BootErrorScreen } from '../shell/BootErrorScreen';
import { NotFoundScreen } from '../shell/NotFoundScreen';
import { TableScreen } from '../table/TableScreen';
import { CloseRoomDialog } from '../room/CloseRoomDialog';
import { ConnectFailure } from '../room/ConnectFailure';
import { JoiningScreen } from '../room/ConnectStepper';
import { CreateRoomSheet } from '../room/CreateRoomSheet';
import { JoinRejected } from '../room/JoinRejected';
import { RoomClosedSummary } from '../room/RoomClosedSummary';
import HelpConnectPage from '../settings/HelpConnectPage';
import { LoadFailScreen } from '../shell/LoadFailScreen';
import { useT } from '../i18n/useT';
import { ConfirmDialog } from '../ui/Dialog';
import { renderRoutes, type Harness } from './render';
import { sittingOutClient } from './table-fixtures';
import { ArenaSetup } from '../arena/ArenaSetup';
import { ArenaTable } from '../arena/ArenaTable';
import { AddBotSheet } from '../bots/AddBotSheet';
import { practiceAi } from '../practice/PracticeSetup';
import { KeysSheet } from '../settings/KeysSection';
import { fakeAi, fakeDecider } from './fake-ai';
import { useTableSession } from '../room/TableSessionProvider';
import { useEffect, useState, type ReactNode } from 'react';
import type { HandRecordV1 } from '@checky/engine/record';
import { HistoryScreen } from '../history/HistoryScreen';
import { CoachPanel } from '../review/CoachPanel';
import { DecisionPanel } from '../review/DecisionPanel';
import { myDecisions } from '../review/record';
import { ReviewScreen } from '../review/ReviewScreen';
import { DataSection } from '../settings/DataSection';
import { ImportResultDialog } from '../settings/ImportResultDialog';
import { LinkErrorScreen } from '../share/LinkErrorScreen';
import ReplayScreen from '../share/ReplayScreen';
import { ShareSheet } from '../share/ShareSheet';
import { REPLAY_KEY } from '../shell/boot';
import { useServices } from '../shell/ServicesProvider';

export const MC: DecisionMetrics = {
  equity: { value: 0.241, method: 'mc', samples: 10000, halfWidth95: 0.0237, opponents: 3 },
  potOdds: { pot: 6000, call: 2400 },
  requiredEquity: 0.286,
  effectiveStack: 9000,
  spr: null,
  position: { label: 'BTN', inPosition: true },
  verdict: null,
  basis: 'vs_random_hands',
};
export const EXACT: DecisionMetrics = { ...MC, equity: { value: 0.412, method: 'exact', samples: null, halfWidth95: null, opponents: 2 } };

function table(scenario: string, metrics?: DecisionMetrics, client = createFakeClient(scenario)): ReactElement {
  const compute = metrics ? vi.fn(() => Promise.resolve(metrics)) : undefined;
  return <TableScreen client={client} computeMetrics={compute} liveOdds={metrics !== undefined} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;
}

function friend(scenario: string, role: 'host' | 'guest', client: FakeClient = createFakeClient(scenario)): ReactElement {
  return <TableScreen client={client} room={{ role, host: role === 'host' ? client : null, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;
}
/** The seat Popover's kick confirmation as useFriendTable opens it (ui/Dialog ConfirmDialog — the shared alertdialog). */
function KickConfirm() {
  const t = useT();
  return <ConfirmDialog open onOpenChange={vi.fn()} title={t('kick.title', { name: 'Kenji' })} body={t('kick.body')} safeLabel={t('common.cancel')} confirmLabel={t('kick.cta')} onConfirm={vi.fn()} testId="T-01.kickDialog" />;
}
/** H-01 with a seated guest client: the "still seated" banner (3-3 AC-20). */
function SeatedHome() {
  const { begin } = useTableSession();
  useEffect(() => begin({ role: 'guest', client: createFakeClient('my-turn'), code: 'K7M2Q9XRT4' }), [begin]);
  return (
    <AppShell>
      <AppHome />
    </AppShell>
  );
}
const KEYED = () => fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa', anthropic: 'sk-ant-TEST-bbbbbbbbbbbb' });
/** A friend-room host table with the LLM pieces (decider at 85 % — the usage warning — and a key). */
function aiHost(scenario: string): ReactElement {
  const client = createFakeClient(scenario);
  return <TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider({ calls: 255, cap: 300 }), ai: KEYED() }} />;
}

// Story 4-3 screens use the v1 share goldens as records (data read in place; the decoder's own expected output).
const GOLDEN_LINKS = import.meta.glob<string>('../../share/__golden__/v1/*.txt', { eager: true, query: '?raw', import: 'default' });
const GOLDEN_RECORDS = import.meta.glob<HandRecordV1>('../../share/__golden__/v1/*.expected.json', { eager: true, import: 'default' });
const golden = (name: string): HandRecordV1 => structuredClone(Object.entries(GOLDEN_RECORDS).find(([p]) => p.endsWith(`/${name}.expected.json`))![1]);
/** A golden hand as if it were my own friend-room record (numbered, shareable). */
const MINE: HandRecordV1 = { ...golden('02-six-river'), id: 'screens-hand-0001', handId: 'screens-hand-0001', mode: 'friend', no: 12, shared: null, playedAt: '2026-12-18T05:00:00.000Z' };
const ROWS: HandRecordV1[] = Object.keys(GOLDEN_RECORDS).map((p, k) => ({ ...golden(p.split('/').at(-1)!.replace('.expected.json', '')), playedAt: new Date(Date.UTC(2026, 11, 18, 5, k)).toISOString() }));
const COACHED: HandRecordV1 = { ...MINE, id: 'screens-hand-0002', coaching: { lang: 'en', provider: 'openai', model: 'gpt-5-mini', createdAt: '2026-12-18T05:01:00.000Z', items: myDecisions(MINE).map((a) => ({ actionIndex: a.i, text: 'Calling was fine at these odds.', filtered: 0 })) } };

/** Puts records into the screen's storage first, then renders `children`. */
function WithHands({ records, children }: { records: readonly HandRecordV1[]; children: ReactNode }) {
  const { services } = useServices();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.all(records.map((r) => services.storage.hands.put(r))).then(() => setReady(true));
  }, [services, records]);
  return ready ? <>{children}</> : null;
}

/** SH-02 reads the link boot captured: put a golden link there before the screen mounts. */
function WithLink({ name, children }: { name: string; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    sessionStorage.setItem(REPLAY_KEY, Object.entries(GOLDEN_LINKS).find(([p]) => p.endsWith(`/${name}.txt`))![1].trim());
    setReady(true);
  }, [name]);
  return ready ? <>{children}</> : null;
}

const REVIEW_SERVICES = { computeMetricsAt: () => Promise.resolve(MC), coach: vi.fn(() => Promise.resolve({ items: [], hiddenAll: false as const })), ai: fakeAi() };

const noRejects = { retry: vi.fn(), useHere: vi.fn(), openRoom: vi.fn(), practice: vi.fn(), home: vi.fn(), reload: vi.fn(), close: vi.fn() };
const DIAG = () => Promise.resolve({ relaysOpen: 0, relaysTotal: 8, natHint: 'unknown' as const, turn: 'off' as const, online: true });

export interface ScreenCase {
  id: string;
  element: () => ReactElement;
  ready: () => Promise<unknown>;
  profile?: null;
  /**
   * An open modal (Sheet, Dialog, R-06): axe checks the dialog itself. Radix modals add focus-guard spans and set
   * aria-hidden on the rest of the page while FocusScope traps focus, which axe reports as aria-hidden-focus on the
   * hidden background; that background is unreachable by design (components 1.8 / 1.9).
   */
  modal?: true;
}

export const SCREENS: ScreenCase[] = [
  { id: 'G-01', element: () => <DisclosureScreen destination="/practice" onAdult={vi.fn()} onUnderage={vi.fn()} />, ready: () => screen.findByTestId('G-01.card') },
  { id: 'G-02', element: () => <AgeBlockedScreen />, ready: () => screen.findByTestId('G-02.card') },
  { id: 'G-03', element: () => <AdultCheckSlot onContinue={vi.fn()} />, ready: () => screen.findByTestId('G-03.card') },
  { id: 'P-01', element: () => <NicknameScreen />, ready: () => screen.findByTestId('P-01.card'), profile: null },
  { id: 'H-01', element: () => <AppShell><AppHome /></AppShell>, ready: () => screen.findByTestId('H-01.practice') },
  { id: 'S-01', element: () => <AppShell><SettingsScreen /></AppShell>, ready: () => screen.findByTestId('S-01.saved') },
  { id: 'PR-01', element: () => <PracticeSetup initial={defaultChoice(true, null)} busy={false} offlineReady onStart={vi.fn()} />, ready: () => screen.findByTestId('PR-01.card') },
  { id: 'T-01 my turn (mc odds)', element: () => table('practice-my-turn', MC), ready: () => screen.findByTestId('T-01.liveOdds').then(() => screen.findByTestId('T-01.oddsBadge')) },
  { id: 'T-01 my turn (exact odds)', element: () => table('practice-my-turn', EXACT), ready: () => screen.findByText(/41\.2%/) },
  { id: 'T-01 no limit', element: () => table('practice-no-limit'), ready: () => screen.findByTestId('T-01.actionBar') },
  { id: 'T-01 pausing', element: () => table('practice-pausing'), ready: () => screen.findByTestId('T-01.pauseControl') },
  { id: 'T-01 paused', element: () => table('practice-paused'), ready: () => screen.findByTestId('T-01.pausedPill') },
  { id: 'T-01 paused, refill first (R0-L3, R0-L25)', element: () => table('practice-busted'), ready: () => screen.findByTestId('T-06.refill') },
  { id: 'T-02 showdown', element: () => table('showdown'), ready: () => screen.findByTestId('T-02.result') },
  { id: 'T-06 refill', element: () => table('refill'), ready: () => screen.findByTestId('T-06.card') },
  { id: 'T-01 sitting out', element: () => table('sitting-out', undefined, sittingOutClient()), ready: () => screen.findByTestId('T-01.sitOut') },
  { id: 'T-01 alert', element: () => table('alert'), ready: () => screen.findByTestId('T-01.alert') },
  { id: 'X-01 not found', element: () => <AppShell><NotFoundScreen /></AppShell>, ready: () => screen.findByTestId('X-01.notFound') },
  { id: 'X-01 boot', element: () => <BootErrorScreen />, ready: () => screen.findByTestId('X-01.boot') },
  // Friend room (story 2-3).
  { id: 'H-01 friends', element: () => <AppShell><AppHome /></AppShell>, ready: () => screen.findByTestId('H-01.friends') },
  { id: 'R-01 open a room', modal: true, element: () => <CreateRoomSheet open onOpenChange={vi.fn()} prefill={null} onOpen={vi.fn(() => Promise.resolve())} error={null} />, ready: () => screen.findByTestId('R-01.open') },
  { id: 'R-02 waiting (host)', element: () => friend('waiting', 'host'), ready: () => screen.findByTestId('R-02.card') },
  { id: 'R-02 waiting (guest)', element: () => friend('guest-waiting', 'guest'), ready: () => screen.findByTestId('R-02.waitingHost') },
  { id: 'R-03 joining', element: () => <JoiningScreen step="connect" display="K7M2Q-9XRT4" onCancel={vi.fn()} />, ready: () => screen.findByTestId('R-03.steps') },
  { id: 'R-03 joining offline', element: () => <JoiningScreen step="connect" display="K7M2Q-9XRT4" notice="offline" onCancel={vi.fn()} />, ready: () => screen.findByTestId('R-03.offline') },
  { id: 'R-03 joining, host lost', element: () => <JoiningScreen step="seat" display="K7M2Q-9XRT4" notice="hostLost" onCancel={vi.fn()} />, ready: () => screen.findByTestId('R-03.hostLost') },
  { id: 'R-04 direct', element: () => <ConnectFailure code="E-NET-ICE-FAILED" stages={[{ stage: 'finding_room', ms: 900 }]} diagnose={DIAG} onRetry={vi.fn()} onPractice={vi.fn()} />, ready: () => screen.findByTestId('R-04.direct') },
  { id: 'R-04 relay', element: () => <ConnectFailure code="E-NET-RELAY-UNREACHABLE" stages={[]} diagnose={DIAG} onRetry={vi.fn()} onPractice={vi.fn()} />, ready: () => screen.findByTestId('R-04.relay') },
  { id: 'R-05 full', element: () => <JoinRejected variant="full" actions={noRejects} />, ready: () => screen.findByTestId('R-05.full') },
  { id: 'R-05 host tab', element: () => <JoinRejected variant="other_tab_host" actions={noRejects} />, ready: () => screen.findByTestId('R-05.otherTabHost') },
  { id: 'R-06 host lost', modal: true, element: () => friend('host-lost', 'guest'), ready: () => screen.findByTestId('R-06.card') },
  { id: 'R-07 closed', element: () => <RoomClosedSummary summary={createFakeClient('closed').getSnapshot().closed!} lastView={null} onNewRoom={vi.fn()} onPractice={vi.fn()} onHome={vi.fn()} />, ready: () => screen.findByTestId('R-07.screen') },
  { id: 'R-08 close room', modal: true, element: () => <CloseRoomDialog open onOpenChange={vi.fn()} handInPlay onClose={vi.fn()} />, ready: () => screen.findByTestId('R-08.dialog') },
  { id: 'R-08 close room, no hand', modal: true, element: () => <CloseRoomDialog open onOpenChange={vi.fn()} handInPlay={false} onClose={vi.fn()} />, ready: () => screen.findByTestId('R-08.dialog') },
  { id: 'T-01 kick confirm', modal: true, element: () => <KickConfirm />, ready: () => screen.findByTestId('T-01.kickDialog') },
  // The leave confirmation through its real path (HUD Leave during a hand), so the dialog sweep sees every alertdialog.
  {
    id: 'T-01 leave confirm',
    modal: true,
    element: () => table('practice-my-turn'),
    ready: async () => {
      fireEvent.click(await screen.findByTestId('T-01.leave'));
      return screen.findByTestId('T-01.leaveDialog');
    },
  },
  { id: 'T-01 friend host my turn', element: () => friend('my-turn', 'host'), ready: () => screen.findByTestId('T-01.actionBar') },
  { id: 'T-01 friend guest reconnecting', element: () => friend('reconnecting', 'guest'), ready: () => screen.findByTestId('T-01.reconnecting') },
  { id: 'S-03 connection tips page', element: () => <HelpConnectPage />, ready: () => screen.findByTestId('S-03.connect') },
  { id: 'X-01 load failed', element: () => <LoadFailScreen onRetry={() => Promise.resolve()} onHome={vi.fn()} />, ready: () => screen.findByTestId('X-01.loadFail') },
  // LLM table screens (story 3-3).
  { id: 'H-01 still seated', element: () => <SeatedHome />, ready: () => screen.findByTestId('H-01.stillSeated') },
  { id: 'K-01 AI keys (sheet)', modal: true, element: () => <KeysSheet open onOpenChange={vi.fn()} ai={fakeAi({ anthropic: 'sk-ant-TEST-bbbbbbbbbbbb' })} />, ready: () => screen.findByTestId('K-01.cardAnthropic') },
  { id: 'PR-01 AI bots', element: () => <PracticeSetup initial={{ ...defaultChoice(true, null), kind: 'ai' }} busy={false} offlineReady onStart={vi.fn()} ai={practiceAi(KEYED())} onAddKey={vi.fn()} />, ready: () => screen.findByTestId('PR-01.aiUses') },
  { id: 'T-02 bot reveal (side panel)', element: () => aiHost('bot-reveal'), ready: () => screen.findByTestId('T-02.revealPanel') },
  { id: 'T-04 seat an AI bot', modal: true, element: () => <AddBotSheet open onOpenChange={vi.fn()} mode={{ kind: 'add', seat: 2 }} ai={KEYED()} onSubmit={vi.fn(() => Promise.resolve({ ok: true as const }))} onNeedKey={vi.fn()} />, ready: () => screen.findByTestId('T-04.seatBot') },
  { id: 'T-05 AI usage banner (host, 85 %)', element: () => aiHost('my-turn'), ready: () => screen.findByTestId('T-05.usageWarn') },
  { id: 'A-01 arena setup', element: () => <ArenaSetup ai={KEYED()} busy={false} error={null} onStart={vi.fn()} onOpenKeys={vi.fn()} />, ready: () => screen.findByTestId('A-01.card') },
  { id: 'A-02 arena watching', element: () => <ArenaTable client={createFakeClient('arena')} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} />, ready: () => screen.findByTestId('A-02.thoughtFeed') },
  { id: 'A-02 arena paused', element: () => <ArenaTable client={createFakeClient('arena-paused-away')} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} />, ready: () => screen.findByTestId('A-02.resume') },
  // History, review, share, your data (story 4-3).
  { id: 'V-01 history', element: () => <AppShell><WithHands records={ROWS}><HistoryScreen /></WithHands></AppShell>, ready: () => screen.findAllByTestId(/^V-01\.row\d+$/) },
  { id: 'V-01 empty', element: () => <AppShell><HistoryScreen /></AppShell>, ready: () => screen.findByTestId('V-01.emptyCta') },
  { id: 'V-02 review', element: () => <AppShell><WithHands records={[MINE]}><ReviewScreen id={MINE.id} /></WithHands></AppShell>, ready: () => screen.findByTestId('V-02.stage') },
  {
    id: 'V-02 decision panel (estimate, saved coaching)',
    element: () => (
      <main>
        <DecisionPanel record={COACHED} decision={myDecisions(COACHED)[0]!} heading="review.decision" compute={() => Promise.resolve(MC)} screen="V-02">
          <CoachPanel record={COACHED} services={REVIEW_SERVICES} screen="V-02" />
        </DecisionPanel>
      </main>
    ),
    ready: () => screen.findByTestId('V-02.calcGrid'),
  },
  { id: 'SH-01 share sheet', modal: true, element: () => <ShareSheet open onOpenChange={vi.fn()} record={MINE} />, ready: () => screen.findByTestId('SH-01.contents') },
  { id: 'SH-02 shared replay', element: () => <WithLink name="02-six-river"><ReplayScreen /></WithLink>, ready: () => screen.findByTestId('SH-02.badge') },
  { id: 'SH-03 damaged link', element: () => <main><LinkErrorScreen code="E-SHR-CORRUPT" /></main>, ready: () => screen.findByTestId('SH-03.corrupt') },
  { id: 'S-02 your data', element: () => <main><DataSection reload={vi.fn()} /></main>, ready: () => screen.findByTestId('S-02.export') },
  {
    id: 'S-02 delete everything',
    modal: true,
    element: () => <main><DataSection reload={vi.fn()} /></main>,
    ready: async () => {
      fireEvent.click(await screen.findByTestId('S-02.wipe'));
      return screen.findByTestId('S-02.wipeDialog');
    },
  },
  { id: 'S-02 import failed', modal: true, element: () => <ImportResultDialog outcome={{ ok: false, code: 'E-STO-IMPORT-CORRUPT' }} onClose={vi.fn()} />, ready: () => screen.findByTestId('S-02.importResult') },
];

export async function renderScreen(c: ScreenCase, lang: Lang): Promise<Harness> {
  const h = renderRoutes([{ path: '/s', element: c.element() }], '/s', { lang, ...(c.profile === null ? { profile: null } : {}) });
  await c.ready();
  return h;
}
