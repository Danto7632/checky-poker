// H-01: the links are Practice and the profile edit link; "Play with friends" is a button that opens R-01 (no dead
// entry points — US45 AC1); the room-code row; Open room makes the host client and goes to /host (US4 AC1, 2 clicks).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useEffect } from 'react';
import { createFakeClient, type FakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { useTableSession } from '../room/TableSessionProvider';
import { renderRoutes } from '../testing/render';
import { editedClient } from '../testing/table-fixtures';
import { AppHome } from './AppHome';

const mocks = vi.hoisted(() => ({ createHost: null as unknown as (...a: unknown[]) => Promise<unknown>, sheetFails: 0, chunk: Promise.resolve() }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  const game = {
    createHost: (...a: unknown[]) => mocks.createHost(...a),
    createRoomDecider: () => ({ usage: () => ({ calls: 0, cap: 300 }), subscribe: () => () => undefined, setCap: () => undefined, decide: () => Promise.reject(new Error('unused')) }),
    parseRoomCode: (s: string) => s.toUpperCase().replace(/[\s-]/g, ''),
  } as unknown as GameServices;
  return { ...real, loadGameServices: () => mocks.chunk.then(() => game) };
});
vi.mock('../room/load', async (importOriginal) => {
  const real = await importOriginal<typeof import('../room/load')>();
  return {
    ...real,
    loadCreateRoomSheet: () => (mocks.sheetFails-- > 0 ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : real.loadCreateRoomSheet()),
  };
});

afterEach(cleanup);

const routes = () => [{ path: '/app', element: <AppHome /> }, { path: '/host', element: <p>host screen</p> }, { path: '/join', element: <p>join screen</p> }];

describe('AppHome', () => {
  it('greets with the nickname; the links are /practice, /arena (FEATURE_ARENA on) and /settings#profile; friends is a button', async () => {
    renderRoutes(routes(), '/app');
    expect(await screen.findByText('Hi, Mina')).toBeTruthy();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.sort()).toEqual(['/arena', '/practice', '/settings#profile']);
    expect(screen.getByTestId('H-01.arena').textContent).toContain('Watch bots play');
    expect(screen.getByTestId('H-01.friends').tagName).toBe('BUTTON');
    expect(screen.getByTestId('H-01.friends').textContent).toContain('Play with friends');
    expect(screen.getByText('Play money only — no cash value · Not gambling · 18+')).toBeTruthy();
  });

  it('Play with friends -> R-01 -> Open room: the host client is made and /host opens (2 clicks)', async () => {
    const client = createFakeClient('waiting');
    mocks.createHost = vi.fn(() => Promise.resolve(client));
    const h = renderRoutes(routes(), '/app');
    fireEvent.click(await screen.findByTestId('H-01.friends'));
    const open = await screen.findByTestId('R-01.open');
    await act(async () => fireEvent.click(open));
    await screen.findByText('host screen');
    // The third argument is the room's own decider (3-3 AC-12, one per room).
    expect(mocks.createHost).toHaveBeenCalledWith(expect.objectContaining({ seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30 }), expect.objectContaining({ nickname: 'Mina' }), expect.objectContaining({ setCap: expect.any(Function) }), { watch: false });
    expect(h.router.state.location.pathname).toBe('/host');
    expect((await h.storage.settings.get()).lastRoomSettings).toMatchObject({ seatCount: 6 });
  });

  // The same defect as CR-03: opening a room takes two waits, and a user who leaves H-01 during either must not get a
  // room nobody sees or be pulled to /host. StrictMode mounts twice: a "gone" mark that stuck would fail `stays`.
  it.each([
    ['the chunk loads', 'chunk', true],
    ['createHost runs', 'host', true],
    ['the chunk loads (stays)', 'chunk', false],
    ['createHost runs (stays)', 'host', false],
  ] as const)('leaving H-01 while %s: no room is left, no move to /host', async (_, wait, leaves) => {
    const client = createFakeClient('waiting');
    let finish = () => undefined as void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    mocks.createHost = vi.fn(() => (wait === 'host' ? gate.then(() => client) : Promise.resolve(client)));
    const h = renderRoutes([{ path: '/app', element: <StrictMode><AppHome /></StrictMode> }, { path: '/host', element: <p>host screen</p> }, { path: '/settings', element: <p>settings screen</p> }], '/app');
    fireEvent.click(await screen.findByTestId('H-01.friends'));
    const open = await screen.findByTestId('R-01.open');
    if (wait === 'chunk') mocks.chunk = gate;
    try {
      await act(async () => fireEvent.click(open));
      expect(mocks.createHost).toHaveBeenCalledTimes(wait === 'host' ? 1 : 0);
      if (leaves) await act(() => h.router.navigate('/settings'));
      await act(async () => finish());
    } finally {
      mocks.chunk = Promise.resolve();
    }
    expect(h.router.state.location.pathname).toBe(leaves ? '/settings' : '/host');
    expect(mocks.createHost).toHaveBeenCalledTimes(leaves && wait === 'chunk' ? 0 : 1);
    expect(count(client, 'dispose')).toBe(leaves && wait === 'host' ? 1 : 0);
    expect((await h.storage.settings.get()).lastRoomSettings === null).toBe(leaves);
  });

  it('opening fails before a room exists: the sheet stays with a sentence, Open room can be pressed again', async () => {
    mocks.createHost = vi.fn(() => Promise.reject(new Error('E-WORKER-CRASH')));
    renderRoutes(routes(), '/app');
    fireEvent.click(await screen.findByTestId('H-01.friends'));
    const open = await screen.findByTestId('R-01.open');
    await act(async () => fireEvent.click(open));
    expect((await screen.findByTestId('R-01.error')).textContent).toBe('The room stopped because of an error');
    expect(screen.getByTestId('R-01.open').getAttribute('aria-busy')).toBeNull();
  });

  it('the R-01 chunk does not load: inline "This screen didn\'t load" + Try again, H-01 stays', async () => {
    mocks.sheetFails = 1;
    renderRoutes(routes(), '/app');
    fireEvent.click(await screen.findByTestId('H-01.friends'));
    expect((await screen.findByTestId('H-01.sheetFail')).textContent).toContain("This screen didn't load");
    expect(screen.getByTestId('H-01.practice')).toBeTruthy();
    fireEvent.click(screen.getByTestId('H-01.sheetRetry'));
    expect(await screen.findByTestId('R-01.sheet')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('H-01.sheetFail')).toBeNull());
  });

  it('a valid room code goes to /join with the code in router state, never in the URL', async () => {
    const h = renderRoutes(routes(), '/app');
    fireEvent.change(await screen.findByTestId('H-01.code'), { target: { value: 'mu9yt-b22jy' } });
    await act(async () => fireEvent.click(screen.getByTestId('H-01.codeJoin')));
    await screen.findByText('join screen');
    expect(h.router.state.location.state).toEqual({ code: 'MU9YTB22JY' });
    expect(`${h.router.state.location.pathname}${h.router.state.location.hash}${h.router.state.location.search}`).toBe('/join');
  });

  it('shows the storage banner on E-STO-UNAVAILABLE', async () => {
    const h = renderRoutes(routes(), '/app');
    await screen.findByText('Hi, Mina');
    expect(screen.queryByTestId('H-01.storageBanner')).toBeNull();
    h.storage.setIssue('E-STO-UNAVAILABLE');
    expect(await screen.findByTestId('H-01.storageBanner')).toBeTruthy();
    expect(screen.getAllByRole('alert').some((a) => (a.textContent ?? '').includes("isn't letting Checky Poker save data"))).toBe(true);
  });

  // MS-R1 run 2 D-MS1R2-2: below md the grid had an implicit auto column, which grows to its widest item's
  // min-content; the room-code input's intrinsic width pushed cards and Join 1.2 px past the gutter at en 320 px.
  // happy-dom has no layout, so the column template is checked here and the geometry in real Chrome (frontend.md).
  it('the mode grid is one explicit minmax(0, 1fr) column below md, two from md; the code field is in it', async () => {
    renderRoutes(routes(), '/app');
    const grid = (await screen.findByTestId('H-01.friends')).parentElement!;
    expect(grid.className.split(' ')).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', 'md:grid-cols-2']));
    expect(grid.contains(screen.getByTestId('H-01.join'))).toBe(true);
    expect(screen.getByTestId('H-01.code').className.split(' ')).toEqual(expect.arrayContaining(['min-w-0', 'flex-1']));
  });

  it('greets in Japanese', async () => {
    renderRoutes(routes(), '/app', { lang: 'ja' });
    expect(await screen.findByText('こんにちは、Minaさん')).toBeTruthy();
  });
});

// AC-20 (w5-r2-design-pre section 1): a guest who went Back to H-01 with a live client. Six clients: ready, host_lost
// -> banner; none, closed, failed, joining (no view) -> none. Back to the table reuses the client (no createGuest);
// Leave follows T-01 Leave (dialog only with live cards), ends the session once, focus to the heading.
function Seat({ client }: { client: FakeClient }) {
  const { begin } = useTableSession();
  // begin is stable (useCallback); the session object is not, so it must not be a dependency (begin re-renders it).
  useEffect(() => begin({ role: 'guest', client, code: 'K7M2Q9XRT4' }), [begin, client]);
  return null;
}
const seatedRoutes = (client: FakeClient | null) => [
  {
    path: '/app',
    element: (
      <>
        {client !== null ? <Seat client={client} /> : null}
        <AppHome />
      </>
    ),
  },
  { path: '/join', element: <p>join screen</p> },
];
const count = (c: FakeClient, method: string) => c.calls.filter((x) => x.method === method).length;
const joining = () => editedClient('stage:taking_seat', (s) => s);
const failed = () => createFakeClient('join-failed:E-NET-ICE-FAILED');
const between = () =>
  editedClient('showdown', (s) => ({ ...s, view: s.view === null ? null : { ...s.view, room: { ...s.view.room, phase: 'BETWEEN_HANDS' as const } } }));

describe('AC-20 "Back to the table" (H-01)', () => {
  it.each([
    ['ready (seated)', () => createFakeClient('my-turn'), true],
    ['host_lost (R-06, seat kept)', () => createFakeClient('host-lost'), true],
    ['no client', null, false],
    ['closed (R-07)', () => createFakeClient('closed'), false],
    ['failed (R-04)', failed, false],
    ['joining, no view yet (R-03)', joining, false],
  ] as const)('%s -> banner %s', async (_, make, shown) => {
    renderRoutes(seatedRoutes(make === null ? null : make()), '/app');
    await screen.findByText('Hi, Mina');
    await act(async () => undefined);
    expect(screen.queryByTestId('H-01.stillSeated') !== null).toBe(shown);
    if (shown) {
      const banner = screen.getByTestId('H-01.stillSeated');
      expect(banner.getAttribute('role')).toBe('status');
      expect(banner.textContent).toContain("You're still seated at a table.");
      expect(banner.querySelectorAll('button')).toHaveLength(2); // no close button
      expect(screen.getByTestId('H-01.backToTable').textContent).toBe('Back to the table');
      expect(screen.getByTestId('H-01.leaveTable').textContent).toBe('Leave table');
    }
  });

  it('Back to the table -> /join with the same client (no new guest client, nothing disposed)', async () => {
    const client = createFakeClient('my-turn');
    const h = renderRoutes(seatedRoutes(client), '/app');
    fireEvent.click(await screen.findByTestId('H-01.backToTable'));
    await screen.findByText('join screen');
    expect(h.router.state.location.pathname).toBe('/join');
    expect(count(client, 'dispose')).toBe(0);
  });

  it('Leave during a live hand: the leave.* dialog first (Stay keeps everything; Leave = leave() + dispose once); focus to the heading', async () => {
    const client = createFakeClient('my-turn');
    renderRoutes(seatedRoutes(client), '/app');
    fireEvent.click(await screen.findByTestId('H-01.leaveTable'));
    const dialog = await screen.findByTestId('H-01.leaveDialog');
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(document.activeElement?.textContent).toBe('Stay');
    fireEvent.click(screen.getByText('Stay'));
    expect(count(client, 'leave')).toBe(0);
    await waitFor(() => expect(screen.queryByTestId('H-01.leaveDialog')).toBeNull());
    await act(async () => fireEvent.click(screen.getByTestId('H-01.leaveTable')));
    await act(async () => {
      fireEvent.click((await screen.findByTestId('H-01.leaveDialog')).querySelectorAll('button')[1]!);
    });
    expect(count(client, 'leave')).toBe(1);
    expect(count(client, 'dispose')).toBe(1);
    await waitFor(() => expect(screen.queryByTestId('H-01.stillSeated')).toBeNull());
    expect(document.activeElement?.textContent).toBe('Hi, Mina');
  });

  it('Leave between hands: no dialog, leave() + dispose once', async () => {
    const client = between();
    renderRoutes(seatedRoutes(client), '/app');
    await act(async () => fireEvent.click(await screen.findByTestId('H-01.leaveTable')));
    expect(screen.queryByTestId('H-01.leaveDialog')).toBeNull();
    expect(count(client, 'leave')).toBe(1);
    expect(count(client, 'dispose')).toBe(1);
    await waitFor(() => expect(screen.queryByTestId('H-01.stillSeated')).toBeNull());
  });

  // ux37: the waiting list is gone (cancelWait removed); a seat dealt in from the next hand leaves like any seat.
  it('Leave while dealt in from the next hand: leave() + dispose once', async () => {
    const client = createFakeClient('waiting-next');
    renderRoutes(seatedRoutes(client), '/app');
    await act(async () => fireEvent.click(await screen.findByTestId('H-01.leaveTable')));
    expect(count(client, 'leave')).toBe(1);
    expect(count(client, 'dispose')).toBe(1);
  });

  it('ja: 「まだテーブルに座っています。」 + 「テーブルに戻る」 + 「テーブルを離れる」', async () => {
    renderRoutes(seatedRoutes(createFakeClient('my-turn')), '/app', { lang: 'ja' });
    const banner = await screen.findByTestId('H-01.stillSeated');
    expect(banner.textContent).toBe('まだテーブルに座っています。テーブルに戻るテーブルを離れる');
  });
});

// 4-3 AC-1 entry points (M3A-09, ui-spec H-01): RecentHandsStrip — hidden with no hand, the three newest + See all.
describe('H-01 RecentHandsStrip', () => {
  const rec = (k: number) => ({
    v: 1 as const, id: `h${k}`, handId: `h${k}`, no: k, playedAt: new Date(Date.UTC(2026, 11, 1, 10, k)).toISOString(), mode: 'practice' as const, lang: 'en' as const, appVersion: 't',
    table: { seatCount: 2, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 0, bbSeat: 1 },
    seats: [{ seat: 0, kind: 'me' as const, name: 'Mina', bot: null, startStack: 10000 }, { seat: 1, kind: 'bot' as const, name: 'Ada', bot: { engine: 'rule' as const, provider: null, model: null, label: 'Ada', style: 'balanced' as const }, startStack: 10000 }],
    me: { seat: 0, holeCards: ['As', 'Kd'] as ['As', 'Kd'] }, actions: [], board: [], showdown: [], pots: [], returned: [], endStacks: [{ seat: 0, stack: 10000 + k }, { seat: 1, stack: 10000 - k }], botReveals: [], botChat: [], coaching: null, shared: null,
  });

  it('no hand stored: no strip (the empty state is V-01\'s)', async () => {
    renderRoutes(routes(), '/app');
    await screen.findByTestId('H-01.practice');
    await act(async () => undefined);
    expect(screen.queryByTestId('H-01.recent')).toBeNull();
  });

  it('5 hands: the 3 newest, each opening V-02, and See all -> /history', async () => {
    const h = renderRoutes([...routes(), { path: '/history', element: <p>history</p> }], '/app');
    for (let k = 1; k <= 5; k += 1) await h.storage.hands.put(rec(k));
    cleanup();
    const again = renderRoutes([...routes(), { path: '/history', element: <p>history</p> }], '/app', { services: h.services, storage: h.storage });
    const rows = await screen.findAllByTestId(/^H-01\.recentRow\d$/);
    expect(rows.map((r) => r.getAttribute('data-hand-id'))).toEqual(['h5', 'h4', 'h3']);
    expect(rows[0]!.querySelector('a')!.getAttribute('href')).toBe('/history#h=h5');
    expect(screen.getByText('Recent hands')).toBeTruthy();
    fireEvent.click(screen.getByTestId('H-01.seeAll'));
    await waitFor(() => expect(again.router.state.location.pathname).toBe('/history'));
  });
});

// Home screen app: the install row sits under the home's content once the browser offers an install, and pressing
// Install puts focus on the greeting heading (the row it was in is gone).
describe('H-01 install row', () => {
  afterEach(() => void window.dispatchEvent(new Event('appinstalled')));

  it('appears when the browser offers an install; Install -> prompt once, the row goes, focus on the heading', async () => {
    renderRoutes(routes(), '/app');
    const heading = await screen.findByRole('heading', { level: 1, name: 'Hi, Mina' });
    expect(screen.queryByTestId('H-01.install')).toBeNull();
    const prompt = vi.fn(() => Promise.resolve());
    const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) });
    act(() => void window.dispatchEvent(e));
    fireEvent.click(await screen.findByTestId('H-01.installCta'));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('H-01.install')).toBeNull();
    expect(document.activeElement).toBe(heading);
  });
});
