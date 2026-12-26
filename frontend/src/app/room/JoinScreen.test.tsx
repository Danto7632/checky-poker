// /join (AC-4, AC-5, AC-6, AC-8 exits): which code (router state > cp.boot.v1 > this tab's seat > none -> /app with
// "joinIncomplete"), cp.boot.v1 deleted once the client exists, conn.stage -> R-03 / R-04 / R-05 / table / R-07, and
// every exit disposes the client. Game services are a stand-in at the composition boundary (the real session is 2-1's,
// tested over Loopback there). R1 fix 1: the services chunk failing (X-01), offline mid-join (R-03 stays), browser
// Back after an exit (no silent rejoin), a malformed invite cleared. R1 close: R-03's step and banner rule
// (w5-r1-design-pre 9.2/9.3/9.6 — "no view yet" is R-03, never "all three done"), E-NET-HOST-GONE -> R-04 seat,
// offline at the failure -> R-04 relay, X-01 Go home replaces /join.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient, type ClientSnapshot, type FakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { AppHome } from '../home/AppHome';
import { AppShell } from '../shell/AppShell';
import { renderRoutes } from '../testing/render';
import { editedClient, liveClient, type LiveClient } from '../testing/table-fixtures';
import JoinScreen from './JoinScreen';

const game = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  // An Error in `game.current` is the chunk failing to load (a rejected dynamic import).
  return { ...real, loadGameServices: () => (game.current instanceof Error ? Promise.reject(game.current) : Promise.resolve(game.current)) };
});

let made: FakeClient[] = [];
function fakeGame(scenario: string | (() => string), active: { code: string } | null = null, make: (scenario: string) => FakeClient = createFakeClient) {
  const parse = (input: string) => {
    const code = input.toUpperCase().replace(/[\s-]/g, '');
    if (!/^[2-9A-HJKMNP-Z]{10}$/.test(code)) throw Object.assign(new Error('E-JOIN-CODE-FORMAT'), { code: 'E-JOIN-CODE-FORMAT' });
    return code;
  };
  const g = {
    createGuest: vi.fn((code: string) => {
      parse(code);
      const c = make(typeof scenario === 'function' ? scenario() : scenario);
      made.push(c);
      return c;
    }),
    activeGuestRoom: vi.fn(() => active),
    parseRoomCode: parse,
    formatRoomCode: (c: string) => `${c.slice(0, 5)}-${c.slice(5)}`,
    diagnose: vi.fn(() => Promise.resolve({ relaysOpen: 8, relaysTotal: 8, natHint: 'stun_ok' as const, turn: 'off' as const, online: true })),
    devTap: () => null,
    computeMetrics: vi.fn(() => new Promise(() => undefined)),
  };
  game.current = g as unknown as GameServices;
  return g;
}

const routes = () => [
  { path: '/join', element: <JoinScreen /> },
  { path: '/app', element: <AppShell><AppHome /></AppShell> },
  { path: '/practice', element: <p>practice screen</p> },
];
const disposed = (c: FakeClient) => c.calls.filter((x) => x.method === 'dispose').length;

beforeEach(() => {
  made = [];
  sessionStorage.clear();
});
afterEach(cleanup);

describe('which room /join opens (entry order)', () => {
  it('1. the code typed on H-01 (router state) wins over everything else', async () => {
    sessionStorage.setItem('cp.boot.v1', JSON.stringify({ route: '/join', secret: 'BBBBBBBBBB' }));
    const g = fakeGame('stage:finding_room', { code: 'CCCCCCCCCC' });
    const h = renderRoutes(routes(), '/app');
    await act(async () => void h.router.navigate('/join', { state: { code: 'K7M2Q9XRT4' } }));
    await screen.findByTestId('R-03.screen');
    expect(g.createGuest).toHaveBeenCalledWith('K7M2Q9XRT4', expect.objectContaining({ nickname: 'Mina' }));
    expect(screen.getByTestId('R-03.code').textContent).toBe('Room K7M2Q-9XRT4');
    expect(h.router.state.location.pathname).toBe('/join'); // the code never went into the URL
    expect(h.router.state.location.hash).toBe('');
  });

  it('2. the invite link (cp.boot.v1), deleted right after the client exists', async () => {
    sessionStorage.setItem('cp.boot.v1', JSON.stringify({ route: '/join', secret: 'K7M2Q9XRT4' }));
    const g = fakeGame('stage:finding_room', { code: 'CCCCCCCCCC' });
    renderRoutes(routes(), '/join');
    await screen.findByTestId('R-03.screen');
    expect(g.createGuest).toHaveBeenCalledWith('K7M2Q9XRT4', expect.anything());
    expect(sessionStorage.getItem('cp.boot.v1')).toBeNull();
  });

  it('3. this tab\'s seat after a reload (session getActiveGuestRoom)', async () => {
    const g = fakeGame('waiting-next', { code: 'CCCCCCCCCC' });
    renderRoutes(routes(), '/join');
    await screen.findByTestId('T-01.felt');
    expect(g.createGuest).toHaveBeenCalledWith('CCCCCCCCCC', expect.anything());
  });

  it('4. nothing: /app (replace) with the info banner once and focus in the code field; no client', async () => {
    const g = fakeGame('stage:finding_room');
    const h = renderRoutes(routes(), '/join');
    expect(await screen.findByTestId('H-01.joinIncomplete')).toBeTruthy();
    expect(screen.getByTestId('H-01.joinIncomplete').textContent).toContain('This invite link is missing the room details.');
    expect(g.createGuest).not.toHaveBeenCalled();
    expect(h.router.state.location.pathname).toBe('/app');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('H-01.code')));
    expect(h.router.state.location.state).toBeNull(); // taken once: Back or a reload does not show it again
  });

  it('a link whose code does not parse is the same "missing details" case (no connection attempt)', async () => {
    sessionStorage.setItem('cp.boot.v1', JSON.stringify({ route: '/join', secret: 'nope' }));
    fakeGame('stage:finding_room');
    renderRoutes(routes(), '/join');
    expect(await screen.findByTestId('H-01.joinIncomplete')).toBeTruthy();
    expect(made).toHaveLength(0);
    // Tried once: a later /join in this tab (typed code) is not taken for an invite link again (P-01 "Join as…?").
    expect(sessionStorage.getItem('cp.boot.v1')).toBeNull();
  });
});

describe('conn.stage -> screen, and the exits', () => {
  const join = async (scenario: string | (() => string)) => {
    fakeGame(scenario, { code: 'K7M2Q9XRT4' });
    const h = renderRoutes(routes(), '/join');
    await waitFor(() => expect(made.length).toBeGreaterThan(0));
    return h;
  };

  it.each([
    ['stage:finding_room', 'R-03.screen'],
    ['stage:taking_seat', 'R-03.screen'],
    ['join-failed:E-NET-ICE-FAILED', 'R-04.direct'],
    ['join-failed:E-NET-RELAY-UNREACHABLE', 'R-04.relay'],
    ['join-failed:E-JOIN-FULL', 'R-05.full'],
    ['join-failed:E-JOIN-KICKED', 'R-05.kicked'],
    ['other-tab-host', 'R-05.otherTabHost'],
    ['closed', 'R-07.screen'],
    ['waiting-next', 'T-01.felt'],
    ['host-lost', 'R-06.card'],
  ])('%s -> %s', async (scenario, testId) => {
    await join(scenario);
    expect(await screen.findByTestId(testId)).toBeTruthy();
  });

  it('R-03 Cancel: dispose once, home', async () => {
    const h = await join('stage:connecting_host');
    fireEvent.click(await screen.findByTestId('R-03.cancel'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    expect(disposed(made[0]!)).toBe(1);
  });

  it('R-04 Try again: the failed client is disposed and a new one starts from step 1 with the same code', async () => {
    const order = ['join-failed:E-NET-SEAT-TIMEOUT', 'stage:finding_room'];
    await join(() => order.shift()!);
    fireEvent.click(await screen.findByTestId('R-04.retry'));
    expect(await screen.findByTestId('R-03.screen')).toBeTruthy();
    expect(made).toHaveLength(2);
    expect(disposed(made[0]!)).toBe(1);
  });

  // 3-3 AC-22 ⑥ (close review O-?): ConnectFailure is keyed by its client. Offline at the first failure -> the relay
  // wording; back online, Try again, and the new client fails at once (no R-03 in between): its own reading — direct.
  it('AC-22 ⑥: a retried client that fails at once gets a fresh R-04 (the old offline reading does not stay)', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      const order = ['join-failed:E-NET-ICE-FAILED', 'join-failed:E-NET-ICE-FAILED'];
      await join(() => order.shift()!);
      expect(await screen.findByTestId('R-04.relay')).toBeTruthy();
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      fireEvent.click(screen.getByTestId('R-04.retry'));
      expect(await screen.findByTestId('R-04.direct')).toBeTruthy();
      expect(screen.queryByTestId('R-04.relay')).toBeNull();
      expect(made).toHaveLength(2);
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });

  it('R-05 other tab: "Use this tab" makes a new client (this tab becomes the later connection)', async () => {
    const order = ['join-failed:E-JOIN-OTHER-TAB', 'waiting-next'];
    await join(() => order.shift()!);
    fireEvent.click(await screen.findByTestId('R-05.useHere'));
    expect(await screen.findByTestId('T-01.felt')).toBeTruthy();
    expect(disposed(made[0]!)).toBe(1);
  });

  it('R-07 Practice alone -> /practice, the client disposed (the tab\'s dealer Worker goes back, AC-14)', async () => {
    const h = await join('closed');
    fireEvent.click(await screen.findByTestId('R-07.practice'));
    await screen.findByText('practice screen');
    expect(h.router.state.location.pathname).toBe('/practice');
    expect(disposed(made[0]!)).toBe(1);
  });

  it('R-07 Same settings, new room -> /app with R-01 open on those settings', async () => {
    await join('closed');
    fireEvent.click(await screen.findByTestId('R-07.newRoom'));
    expect(await screen.findByTestId('R-01.same')).toBeTruthy();
    expect(disposed(made[0]!)).toBe(1);
  });

  it('table Leave between hands: leave() then dispose, home', async () => {
    const h = await join('guest-waiting');
    fireEvent.click(await screen.findByTestId('T-01.leave'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    expect(made[0]!.calls.map((c) => c.method)).toEqual(expect.arrayContaining(['leave', 'dispose']));
  });
});

describe('R1 fix 1: the services chunk, offline mid-join, history', () => {
  const R03 = (h: { router: { navigate: (to: string, opts?: { state: unknown }) => Promise<void> } }) =>
    act(async () => void h.router.navigate('/join', { state: { code: 'K7M2Q9XRT4' } }));

  it('the game services chunk does not load: X-01 with Try again / Reload / Go home, not an endless skeleton (m-1)', async () => {
    sessionStorage.setItem('cp.boot.v1', JSON.stringify({ route: '/join', secret: 'K7M2Q9XRT4' }));
    game.current = new TypeError('Failed to fetch dynamically imported module');
    renderRoutes(routes(), '/join');
    expect((await screen.findByTestId('X-01.loadFail')).textContent).toContain("This screen didn't load");
    expect(screen.queryByTestId('T-01.loading')).toBeNull();
    // Still failing: Try again comes back (not stuck loading), the invite is kept for the next try.
    await act(async () => fireEvent.click(screen.getByTestId('X-01.loadRetry')));
    await waitFor(() => expect(screen.getByTestId('X-01.loadRetry').getAttribute('aria-busy')).not.toBe('true'));
    expect(sessionStorage.getItem('cp.boot.v1')).not.toBeNull();
    // It loads now: the join goes on with the invite.
    const g = fakeGame('stage:finding_room');
    await act(async () => fireEvent.click(screen.getByTestId('X-01.loadRetry')));
    expect(await screen.findByTestId('R-03.screen')).toBeTruthy();
    expect(g.createGuest).toHaveBeenCalledTimes(1);
    expect(g.createGuest).toHaveBeenCalledWith('K7M2Q9XRT4', expect.anything());
  });

  it('X-01 Go home -> /app, replacing /join (Back does not land on the failed screen)', async () => {
    game.current = new TypeError('Failed to fetch dynamically imported module');
    const h = renderRoutes(routes(), '/join');
    fireEvent.click(await screen.findByTestId('X-01.loadHome'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    expect(h.router.state.historyAction).toBe('REPLACE');
  });

  it('offline mid-join: R-03 keeps the step it was on, says offline, keeps Cancel; the step times stay right (m-3)', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    let client!: LiveClient;
    fakeGame('stage:connecting_host', { code: 'K7M2Q9XRT4' }, (sc) => (client = liveClient(sc)));
    renderRoutes(routes(), '/join');
    await screen.findByTestId('R-03.screen');
    const conn = (over: Partial<ClientSnapshot['conn']>) => act(() => client.push((s) => ({ ...s, conn: { ...s.conn, ...over } })));
    now = 3_000;
    await conn({ stage: 'reconnecting', reconnecting: true, error: 'E-NET-OFFLINE' });
    expect(screen.getByTestId('R-03.screen')).toBeTruthy();
    expect(screen.queryByTestId('T-01.loading')).toBeNull();
    expect(screen.getByTestId('R-03.steps').querySelector('[aria-current="step"]')?.textContent).toBe('Connecting to the host');
    expect(screen.getByTestId('R-03.offline').textContent).toBe("You're offline. Reconnecting when the network is back.");
    expect(screen.getByTestId('R-03.cancel')).toBeTruthy();
    now = 4_000;
    await conn({ stage: 'taking_seat', reconnecting: false, error: null });
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
    expect(screen.getByTestId('R-03.steps').querySelector('[aria-current="step"]')?.textContent).toBe('Joining the table');
    now = 9_000;
    await conn({ stage: 'failed', error: 'E-NET-SEAT-TIMEOUT' });
    // connecting_host 1 s -> 4 s (the offline spell is part of it), taking_seat 4 s -> 9 s.
    expect([...screen.getByTestId('R-04.stages').querySelectorAll('li')].map((li) => li.textContent)).toEqual(['connecting_host 3 s', 'taking_seat 5 s']);
    vi.restoreAllMocks();
  });

  it('offline mid-join, Cancel: dispose once, home', async () => {
    let client!: LiveClient;
    fakeGame('stage:finding_room', { code: 'K7M2Q9XRT4' }, (sc) => (client = liveClient(sc)));
    const h = renderRoutes(routes(), '/join');
    await screen.findByTestId('R-03.screen');
    act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'reconnecting', reconnecting: true, error: 'E-NET-OFFLINE' } })));
    fireEvent.click(screen.getByTestId('R-03.cancel'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    expect(disposed(client)).toBe(1);
  });

  it('the typed code leaves the history entry once its client exists (one client, no second run)', async () => {
    fakeGame('stage:finding_room');
    const h = renderRoutes(routes(), '/app');
    await R03(h);
    await screen.findByTestId('R-03.screen');
    await waitFor(() => expect(h.router.state.location.state).toBeNull());
    expect(h.router.state.location.pathname).toBe('/join');
    expect(made).toHaveLength(1);
    expect(screen.getByTestId('R-03.code').textContent).toBe('Room K7M2Q-9XRT4');
  });

  it('Leave, then browser Back: no second client for the room just left (m-5)', async () => {
    fakeGame('guest-waiting');
    const h = renderRoutes(routes(), '/app');
    await R03(h);
    fireEvent.click(await screen.findByTestId('T-01.leave'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    await act(async () => void h.router.navigate(-1));
    expect(h.router.state.location.pathname).toBe('/app'); // the /join entry was replaced by the exit
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(made).toHaveLength(1);
    expect(screen.queryByTestId('H-01.joinIncomplete')).toBeNull(); // not bounced through an empty /join either
  });

  it('kicked, "Open a room", then Back: not sent to the rejected room again (m-5)', async () => {
    fakeGame('join-failed:E-JOIN-KICKED');
    const h = renderRoutes(routes(), '/app');
    await R03(h);
    fireEvent.click(await screen.findByTestId('R-05.openRoom'));
    expect(await screen.findByTestId('R-01.open')).toBeTruthy();
    await act(async () => void h.router.navigate(-1));
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(h.router.state.location.pathname).toBe('/app');
    expect(made).toHaveLength(1);
    expect(screen.queryByTestId('R-05.kicked')).toBeNull();
    expect(screen.queryByTestId('H-01.joinIncomplete')).toBeNull();
  });
});

describe('R1 close: R-03 step and banner (w5-r1-design-pre 9.6, 9.2, 9.3)', () => {
  let client!: LiveClient;
  const start = async (scenario = 'stage:taking_seat') => {
    fakeGame(scenario, { code: 'K7M2Q9XRT4' }, (sc) => (client = liveClient(sc)));
    const h = renderRoutes(routes(), '/join');
    await screen.findByTestId('R-03.screen');
    return h;
  };
  const conn = (over: Partial<ClientSnapshot['conn']>) => act(() => client.push((s) => ({ ...s, view: null, conn: { ...s.conn, ...over } })));
  const step = () => screen.getByTestId('R-03.steps').querySelector('[aria-current="step"]')?.textContent ?? null;
  const lost = () => ({ startedAtMs: Date.now(), deadlineMs: Date.now() + 30_000 });

  it('ready before the first view: "Joining the table" is the current step (no "all done"), Cancel, no banner', async () => {
    await start();
    await conn({ stage: 'ready' });
    expect(screen.getByTestId('R-03.screen')).toBeTruthy();
    expect(step()).toBe('Joining the table');
    expect(screen.getByTestId('R-03.cancel')).toBeTruthy();
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
    expect(screen.queryByTestId('R-03.hostLost')).toBeNull();
  });

  it('host_lost before the first view: "Joining the table" + the hostLost.title banner (no body), no R-06; then R-04 seat', async () => {
    await start();
    await conn({ stage: 'host_lost', error: 'E-NET-HOST-LOST', hostLost: lost() });
    expect(step()).toBe('Joining the table');
    const banner = screen.getByTestId('R-03.hostLost');
    expect(banner.textContent).toBe("The host's connection dropped");
    expect(banner.getAttribute('role')).toBe('alert');
    expect(screen.queryByTestId('R-06.card')).toBeNull();
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
    await conn({ stage: 'failed', error: 'E-NET-HOST-GONE', hostLost: null });
    const fail = await screen.findByTestId('R-04.seat');
    expect(fail.textContent).toContain("The host didn't answer");
    expect(fail.querySelector('details')!.textContent).toContain('E-NET-HOST-GONE');
  });

  it('host_lost, then offline: the offline banner wins (one at a time); the step stays "Joining the table"', async () => {
    await start();
    const hl = lost();
    await conn({ stage: 'host_lost', error: 'E-NET-HOST-LOST', hostLost: hl });
    await conn({ stage: 'reconnecting', reconnecting: true, error: 'E-NET-OFFLINE', hostLost: hl });
    expect(step()).toBe('Joining the table');
    expect(screen.getByTestId('R-03.offline')).toBeTruthy();
    expect(screen.queryByTestId('R-03.hostLost')).toBeNull();
    await conn({ stage: 'host_lost', reconnecting: false, error: 'E-NET-HOST-LOST', hostLost: hl });
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
    expect(screen.getByTestId('R-03.hostLost')).toBeTruthy();
    // Session reads offline as `reconnecting`, but should both ever meet, the rule still holds: offline wins.
    await conn({ stage: 'host_lost', reconnecting: true, error: 'E-NET-OFFLINE', hostLost: hl });
    expect(screen.getByTestId('R-03.offline')).toBeTruthy();
    expect(screen.queryByTestId('R-03.hostLost')).toBeNull();
  });

  // The screen draws the latest snapshot only, so it may never see taking_seat: the rule maps the stage itself.
  it.each([['ready'], ['host_lost']] as const)('connecting_host straight to %s (no view, taking_seat never drawn): "Joining the table"', async (to) => {
    await start('stage:connecting_host');
    await conn(to === 'ready' ? { stage: 'ready' } : { stage: 'host_lost', error: 'E-NET-HOST-LOST', hostLost: lost() });
    expect(step()).toBe('Joining the table');
  });

  it('connecting_host, offline, online again: the same step throughout, the banner only while offline', async () => {
    await start('stage:connecting_host');
    expect(step()).toBe('Connecting to the host');
    await conn({ stage: 'reconnecting', reconnecting: true, error: 'E-NET-OFFLINE' });
    expect(step()).toBe('Connecting to the host');
    expect(screen.getByTestId('R-03.offline').textContent).toBe("You're offline. Reconnecting when the network is back.");
    await conn({ stage: 'connecting_host', reconnecting: false, error: null });
    expect(step()).toBe('Connecting to the host');
    expect(screen.queryByTestId('R-03.offline')).toBeNull();
  });

  it('offline from the very first stage: "Finding the room" (no step seen yet)', async () => {
    fakeGame('stage:finding_room', { code: 'K7M2Q9XRT4' }, () => (client = liveClient({ ...createFakeClient('stage:finding_room').getSnapshot(), conn: { stage: 'reconnecting', error: 'E-NET-OFFLINE', hostLost: null, reconnecting: true, hostTab: false } })));
    renderRoutes(routes(), '/join');
    await screen.findByTestId('R-03.screen');
    expect(step()).toBe('Finding the room');
    expect(screen.getByTestId('R-03.offline')).toBeTruthy();
  });

  it('offline when the join fails (E-NET-HOST-NOT-FOUND): R-04 relay wording, the real code in Details', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    try {
      await start('stage:finding_room');
      await conn({ stage: 'failed', error: 'E-NET-HOST-NOT-FOUND' });
      const fail = await screen.findByTestId('R-04.relay');
      expect(fail.textContent).toContain("Can't reach the public connection helpers");
      expect(fail.querySelector('details')!.textContent).toContain('E-NET-HOST-NOT-FOUND');
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    }
  });
});

// 4-3 AC-17 ② (Thomas 3-3 re-review 3 m-12, R2-L5 guest side): /join's R-07 after the host closed the room badges the
// bots from the guest's LAST view — an LLM bot reads "AI · GPT", a house bot "House". Kills mutant B3
// (JoinScreen lastView={null}), which turned the LLM bot back into a house bot here.
describe('guest R-07 bot badges from the last view (R2-L5, m-12)', () => {
  it('Lena (LLM, GPT) reads "AI · GPT", Ada (rule) reads "House"', async () => {
    const summary = createFakeClient('closed').getSnapshot().closed!;
    fakeGame('my-turn', { code: 'K7M2Q9XRT4' }, () => editedClient('my-turn', (s) => ({ ...s, conn: { ...s.conn, stage: 'closed' }, closed: summary })));
    renderRoutes(routes(), '/join');
    const table = await screen.findByTestId('R-07.table');
    const row = (name: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(name))!;
    expect(row('Lena').textContent).toContain('AI · GPT');
    expect(row('Ada').textContent).toContain('House');
  });
});
