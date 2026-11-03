// /host (AC-2, AC-3, AC-8): no room in this tab -> /app with "roomGone" once; the room's states (R-02 opening, table,
// R-04 relay with Try again -> R-01 prefilled, Worker crash -> R-07 worker_fatal, R-07 exits dispose); the unload guard
// (beforeunload while open, in-app moves -> R-08, Cancel stays) and R-08 -> close(mode). R1 close: every exit replaces
// /host (R2-m2); the R-02 opening state of the real client (OPENING view) shows the card's skeleton.
import { useEffect } from 'react';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSettings } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { AppHome } from '../home/AppHome';
import { AppShell } from '../shell/AppShell';
import { renderRoutes } from '../testing/render';
import { editedClient, liveClient } from '../testing/table-fixtures';
import HostScreen, { crashSummary } from './HostScreen';
import { useTableSession } from './TableSessionProvider';
import { useHostUnloadGuard } from './useHostUnloadGuard';

vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  const game = {
    diagnose: () => Promise.resolve({ relaysOpen: 0, relaysTotal: 8, natHint: 'unknown', turn: 'off', online: true }),
    devTap: () => null,
    computeMetrics: () => new Promise(() => undefined),
    parseRoomCode: (s: string) => s,
  } as unknown as GameServices;
  return { ...real, loadGameServices: () => Promise.resolve(game) };
});

afterEach(cleanup);

const SETTINGS: RoomSettings = { seatCount: 4, sb: 100, bb: 200, startStack: 20000, turnSeconds: 60, liveEquity: false, botChatter: true };

/** Starts the room the way R-01 does (session.begin, then /host). */
function Seed({ client }: { client: FakeClient }) {
  const session = useTableSession();
  const navigate = useNavigate();
  useEffect(() => {
    session.begin({ role: 'host', client, settings: SETTINGS });
    void navigate('/host');
    // once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function host(client: FakeClient) {
  return renderRoutes(
    [
      { path: '/seed', element: <Seed client={client} /> },
      { path: '/host', element: <><HostScreen /><Link to="/settings" data-testid="away">away</Link></> },
      { path: '/app', element: <AppShell><AppHome /></AppShell> },
      { path: '/practice', element: <p>practice screen</p> },
      { path: '/settings', element: <p>settings screen</p> },
    ],
    '/seed',
  );
}
const calls = (c: FakeClient, m: string) => c.calls.filter((x) => x.method === m);

describe('HostScreen', () => {
  it('no room in this tab (a reload ended it): /app, replace, the "roomGone" banner once (D-B7)', async () => {
    const h = renderRoutes([{ path: '/host', element: <HostScreen /> }, { path: '/app', element: <AppShell><AppHome /></AppShell> }], '/host');
    expect(await screen.findByTestId('H-01.roomGone')).toBeTruthy();
    expect(screen.getByTestId('H-01.roomGone').textContent).toContain('Your room ended when this page reloaded.');
    expect(h.router.state.location.pathname).toBe('/app');
    expect(h.router.state.historyAction).toBe('REPLACE');
  });

  it('waiting: the table with the R-02 card', async () => {
    host(createFakeClient('waiting'));
    expect(await screen.findByTestId('R-02.card')).toBeTruthy();
    expect(screen.getByTestId('T-01.felt')).toBeTruthy();
  });

  // R1 close: the real host client is OPENING-view + opening_room before its relays register (I-04 corrected); the
  // overlay used to wait for WAITING, so the host saw a bare table and no "Opening…" card in that state.
  it('opening (first view OPENING, relays not registered): the R-02 card skeleton over the felt, then the invite', async () => {
    const client = liveClient('stage:opening_room');
    host(client);
    const card = await screen.findByTestId('R-02.card');
    expect(screen.getByTestId('T-01.felt')).toBeTruthy();
    expect(within(card).getByTestId('R-02.loading').textContent).toContain('Opening…');
    expect(within(card).queryByTestId('R-02.copyLink')).toBeNull();
    expect(within(card).queryByTestId('R-02.code')).toBeNull();
    act(() =>
      client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'ready' }, host: { invite: s.host!.invite, selfOnline: true }, view: { ...s.view!, room: { ...s.view!.room, phase: 'WAITING' } } })),
    );
    expect(within(screen.getByTestId('R-02.card')).getByTestId('R-02.code').textContent).toBe('K7M2Q-9XRT4');
    expect(screen.queryByTestId('R-02.loading')).toBeNull();
  });

  it('relay registration failed: R-04 relay; Try again -> /app with R-01 open on the same settings; the client disposed', async () => {
    const client = createFakeClient('join-failed:E-NET-RELAY-REGISTER');
    host(client);
    fireEvent.click(await screen.findByTestId('R-04.retry'));
    expect(await screen.findByTestId('R-01.same')).toBeTruthy();
    expect(within(screen.getByTestId('R-01.sheet')).getByTestId('R-01.seats4').getAttribute('aria-checked')).toBe('true');
    expect(calls(client, 'dispose')).toHaveLength(1);
  });

  it('the Worker stopped (failed + E-WORKER-CRASH, no summary): R-07 worker_fatal from the last view', async () => {
    host(editedClient('my-turn', (s) => ({ ...s, conn: { ...s.conn, stage: 'failed', error: 'E-WORKER-CRASH' } })));
    expect((await screen.findByTestId('R-07.title')).textContent).toBe('The room stopped because of an error');
    const v = createFakeClient('my-turn').getSnapshot().view!;
    expect(crashSummary(v, SETTINGS).seats).toHaveLength(v.seats.filter((s) => s.occupant !== null).length);
  });

  it('closed: R-07; Home disposes the client once', async () => {
    const client = createFakeClient('closed');
    const h = host(client);
    fireEvent.click(await screen.findByTestId('R-07.home'));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    expect(calls(client, 'dispose')).toHaveLength(1);
    expect(screen.queryByTestId('H-01.roomGone')).toBeNull(); // the exit is not mistaken for a lost room
  });
});

// Review 2 R2-m2: the exits pushed, so browser Back after leaving R-07 / R-04 landed on a /host with no room and showed
// "Your room ended when this page reloaded." although nothing reloaded.
describe('exits replace /host: browser Back afterwards is H-01 without the roomGone banner (R2-m2)', () => {
  /** H-01 opens the room the way AppHome does: session.begin, then push /host (once). */
  function OpenOnce({ client, done }: { client: FakeClient; done: { seeded: boolean } }) {
    const session = useTableSession();
    const navigate = useNavigate();
    useEffect(() => {
      if (done.seeded) return;
      done.seeded = true;
      session.begin({ role: 'host', client, settings: SETTINGS });
      void navigate('/host');
      // once
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  }

  it.each([
    ['closed', 'R-07.home'],
    ['closed', 'R-07.practice'],
    ['closed', 'R-07.newRoom'],
    ['join-failed:E-NET-RELAY-REGISTER', 'R-04.retry'],
    ['join-failed:E-NET-RELAY-REGISTER', 'R-04.practice'],
  ])('%s, %s, then Back', async (scenario, exit) => {
    const done = { seeded: false };
    const client = createFakeClient(scenario);
    const h = renderRoutes(
      [
        { path: '/app', element: <><AppShell><AppHome /></AppShell><OpenOnce client={client} done={done} /></> },
        { path: '/host', element: <HostScreen /> },
        { path: '/practice', element: <p>practice screen</p> },
      ],
      '/app',
    );
    fireEvent.click(await screen.findByTestId(exit));
    await waitFor(() => expect(h.router.state.location.pathname).not.toBe('/host'));
    expect(h.router.state.historyAction).toBe('REPLACE');
    await waitFor(() => expect(calls(client, 'dispose')).toHaveLength(1));
    await act(async () => void h.router.navigate(-1));
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(h.router.state.location.pathname).toBe('/app');
    expect(screen.queryByTestId('H-01.roomGone')).toBeNull();
    expect(await screen.findByTestId('H-01.practice')).toBeTruthy();
  });
});

describe('unload guard (A-APP-UNLOAD-GUARD) and R-08', () => {
  it('while the room is open, closing the tab asks (beforeunload: preventDefault + returnValue)', async () => {
    host(createFakeClient('my-turn'));
    await screen.findByTestId('T-01.felt');
    const e = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });

  it('an in-app move is stopped and R-08 opens; Cancel stays on /host', async () => {
    const h = host(createFakeClient('my-turn'));
    await screen.findByTestId('T-01.felt');
    fireEvent.click(screen.getByTestId('away'));
    expect(await screen.findByTestId('R-08.dialog')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('R-08.dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('R-08.dialog')).toBeNull());
    expect(h.router.state.location.pathname).toBe('/host');
  });

  it('R-08 from the HUD Leave during a hand: "After this hand" -> close("after_hand"), still on /host', async () => {
    const client = createFakeClient('my-turn');
    const h = host(client);
    fireEvent.click(await screen.findByTestId('T-01.leave'));
    fireEvent.click(within(await screen.findByTestId('R-08.dialog')).getByTestId('R-08.confirm'));
    expect(calls(client, 'close').map((c) => c.args)).toEqual([['after_hand']]);
    expect(h.router.state.location.pathname).toBe('/host');
  });

  it('a closed room releases the guard: no beforeunload question, moves are free', async () => {
    host(createFakeClient('closed'));
    await screen.findByTestId('R-07.screen');
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('the hook takes the host client (api.app.v1 signature) and lets go by itself when the room closes (m-8)', async () => {
    const client = liveClient('my-turn');
    function Guarded() {
      const guard = useHostUnloadGuard(client);
      return <p data-testid="guard">{String(guard.blocked)}</p>;
    }
    renderRoutes([{ path: '/host', element: <Guarded /> }], '/host');
    await screen.findByTestId('guard');
    const asks = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(asks()).toBe(true);
    act(() => client.push(createFakeClient('closed').getSnapshot()));
    expect(asks()).toBe(false);
  });

  it('removing the listener: after the room ends and the screen goes, nothing is left behind', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = host(createFakeClient('my-turn'));
    await screen.findByTestId('T-01.felt');
    act(() => unmount());
    const added = add.mock.calls.filter(([type]) => type === 'beforeunload').length;
    expect(remove.mock.calls.filter(([type]) => type === 'beforeunload').length).toBe(added);
    add.mockRestore();
    remove.mockRestore();
  });
});
