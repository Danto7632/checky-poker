// Lead kickoff L2 (b), w5-r2-design-pre 4.3: /join#CODE edited in the address bar of an open tab (`hashchange`). The
// event is real (window.location + HashChangeEvent), so boot.ts's own listener does the capture. Per row: the hash is
// gone from the URL every time, createGuest / dispose / leave() / cancelWait() counts, the leave.* dialog, cp.boot.v1
// cleared after Stay / same room / a bad code, and the "joinIncomplete" toast.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient, type ClientSnapshot, type FakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { renderRoutes } from '../testing/render';
import { editedClient } from '../testing/table-fixtures';
import { showToast } from '../ui/Toast';
import JoinScreen from './JoinScreen';

const game = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  return { ...real, loadGameServices: () => Promise.resolve(game.current) };
});
vi.mock('../ui/Toast', async (importOriginal) => ({ ...(await importOriginal<typeof import('../ui/Toast')>()), showToast: vi.fn() }));

const HERE = 'K7M2Q9XRT4';
const OTHER = 'MU9YTB22JY';
let made: FakeClient[] = [];

function fakeGame(first: () => FakeClient, next: () => FakeClient = () => createFakeClient('stage:finding_room')) {
  const parse = (input: string) => {
    const code = input.toUpperCase().replace(/[\s-]/g, '');
    if (!/^[2-9A-HJKMNP-Z]{10}$/.test(code)) throw Object.assign(new Error('E-JOIN-CODE-FORMAT'), { code: 'E-JOIN-CODE-FORMAT' });
    return code;
  };
  const g = {
    createGuest: vi.fn((code: string) => {
      parse(code);
      const c = made.length === 0 ? first() : next();
      made.push(c);
      return c;
    }),
    activeGuestRoom: vi.fn(() => ({ code: HERE })),
    parseRoomCode: parse,
    formatRoomCode: (c: string) => `${c.slice(0, 5)}-${c.slice(5)}`,
    diagnose: vi.fn(() => new Promise(() => undefined)),
    devTap: () => null,
    computeMetrics: vi.fn(() => new Promise(() => undefined)),
  };
  game.current = g as unknown as GameServices;
  return g;
}

const count = (c: FakeClient, method: string) => c.calls.filter((x) => x.method === method).length;
const betweenHands = () =>
  editedClient('showdown', (s) => ({ ...s, view: s.view === null ? null : { ...s.view, room: { ...s.view.room, phase: 'BETWEEN_HANDS' as const } } }));

/** The user edits the fragment of this open /join tab. */
async function editHash(code: string) {
  window.history.replaceState(null, '', `/join#${code}`);
  await act(async () => {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(window.location.hash).toBe(''); // the secret left the address bar at once
}

/**
 * The real guest client is closed the moment leave() is called (session guest.ts: setPhase('closed'), then the leave
 * grace), so TableSessionProvider.begin() sees that it already left and does not leave it again (R2-L6). The fake
 * records the call but keeps its snapshot; this wrapper adds the closed stage (same `calls` array).
 */
function closesOnLeave(base: FakeClient): FakeClient {
  let closed: ClientSnapshot | null = null;
  return {
    ...base,
    getSnapshot: () => closed ?? base.getSnapshot(),
    leave: () => {
      const s = base.getSnapshot();
      closed = { ...s, conn: { ...s.conn, stage: 'closed' } };
      return base.leave();
    },
  };
}

async function seated(first: () => FakeClient) {
  const g = fakeGame(() => closesOnLeave(first()));
  const h = renderRoutes([{ path: '/join', element: <JoinScreen /> }, { path: '/app', element: <p>home</p> }], '/join');
  await waitFor(() => expect(made).toHaveLength(1));
  return { g, h, old: made[0]! };
}

beforeEach(() => {
  made = [];
  sessionStorage.clear();
  vi.mocked(showToast).mockClear();
  window.history.replaceState(null, '', '/join');
});
afterEach(cleanup);

describe('/join hashchange while this tab holds a client (L2 b)', () => {
  it('same room: nothing (no new client, no dispose), cp.boot.v1 cleared', async () => {
    const { g, old } = await seated(() => createFakeClient('my-turn'));
    await editHash(HERE);
    expect(g.createGuest).toHaveBeenCalledTimes(1);
    expect(count(old, 'dispose')).toBe(0);
    expect(sessionStorage.getItem('cp.boot.v1')).toBeNull();
  });

  it('T-01 between hands, other room: leave() (no dialog), then a new client -> R-03', async () => {
    const { g, old } = await seated(betweenHands);
    await editHash(OTHER);
    expect(screen.queryByTestId('R-03.leaveDialog')).toBeNull();
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
    expect(g.createGuest).toHaveBeenLastCalledWith(OTHER, expect.anything());
    expect(count(old, 'leave')).toBe(1);
    expect(count(old, 'dispose')).toBe(1);
    expect(await screen.findByTestId('R-03.screen')).toBeTruthy();
  });

  it('T-01 queued, other room: no question, one leave() (ux37: cancelWait is gone), new client', async () => {
    const { g, old } = await seated(() => createFakeClient('waiting-next'));
    await editHash(OTHER);
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('R-03.leaveDialog')).toBeNull();
    expect(count(old, 'leave')).toBe(1);
  });

  it('T-01 live hand, other room: the leave.* dialog; Stay keeps the table and drops the code; Leave joins', async () => {
    const { g, old } = await seated(() => createFakeClient('my-turn'));
    await editHash(OTHER);
    const dialog = await screen.findByTestId('R-03.leaveDialog');
    expect(dialog.textContent).toContain('Leave the table?');
    expect(document.activeElement?.textContent).toBe('Stay');
    fireEvent.click(screen.getByText('Stay'));
    await waitFor(() => expect(screen.queryByTestId('R-03.leaveDialog')).toBeNull());
    expect(count(old, 'leave')).toBe(0);
    expect(g.createGuest).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('cp.boot.v1')).toBeNull(); // a reload does not take the declined room
    await editHash(OTHER);
    await act(async () => {
      fireEvent.click((await screen.findByTestId('R-03.leaveDialog')).querySelectorAll('button')[1]!);
    });
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
    expect(count(old, 'leave')).toBe(1);
  });

  // Review m-5 (w5-r2-design-pre 4.2 "open sheets and popovers close; the leave.* dialog alone"): the chat sheet and
  // a seat popover were open when the new link came — only the dialog is left; after Stay the chat draft is still
  // there (chat-memory).
  it('T-01 live hand with the chat sheet and a seat popover open: they close, one modal only; Stay keeps the draft', async () => {
    await seated(() => createFakeClient('my-turn'));
    fireEvent.click(screen.getByTestId('T-01.seatButton1'));
    expect(await screen.findByTestId('T-01.mute1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('T-01.chat'));
    fireEvent.change(await within(await screen.findByTestId('T-03.sheet')).findByTestId('T-03.input'), { target: { value: 'one sec' } });
    await editHash(OTHER);
    await screen.findByTestId('R-03.leaveDialog');
    await waitFor(() => expect(screen.queryByTestId('T-03.sheet')).toBeNull());
    expect(screen.queryByTestId('T-01.mute1')).toBeNull();
    expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1);
    fireEvent.click(screen.getByText('Stay'));
    await waitFor(() => expect(screen.queryByTestId('R-03.leaveDialog')).toBeNull());
    fireEvent.click(screen.getByTestId('T-01.chat'));
    expect(((await within(await screen.findByTestId('T-03.sheet')).findByTestId('T-03.input')) as HTMLInputElement).value).toBe('one sec');
  });

  it('a newer link while the dialog is open replaces the waiting code (one dialog)', async () => {
    const { g } = await seated(() => createFakeClient('my-turn'));
    await editHash(OTHER);
    await screen.findByTestId('R-03.leaveDialog');
    await editHash('ABCDE23456');
    expect(screen.getAllByTestId('R-03.leaveDialog')).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId('R-03.leaveDialog').querySelectorAll('button')[1]!);
    });
    await waitFor(() => expect(g.createGuest).toHaveBeenLastCalledWith('ABCDE23456', expect.anything()));
  });

  it('R-06 up, other room: leave() at once, no dialog over R-06, new client', async () => {
    const { g, old } = await seated(() => createFakeClient('host-lost'));
    await editHash(OTHER);
    expect(screen.queryByTestId('R-03.leaveDialog')).toBeNull();
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
    expect(count(old, 'leave')).toBe(1);
  });

  it('joining (R-03), other room: replaced at once (old disposed, no leave, no question)', async () => {
    const { g, old } = await seated(() => createFakeClient('stage:connecting_host'));
    await editHash(OTHER);
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
    expect(count(old, 'leave')).toBe(0);
    expect(count(old, 'dispose')).toBe(1);
  });

  it('failed (R-04), same room: a new client (= Try again)', async () => {
    const { g } = await seated(() => createFakeClient('join-failed:E-NET-ICE-FAILED'));
    await editHash(HERE);
    await waitFor(() => expect(g.createGuest).toHaveBeenCalledTimes(2));
  });

  it('a code that does not parse: the table stays, toast "joinIncomplete", cp.boot.v1 cleared', async () => {
    const { g, old } = await seated(() => createFakeClient('my-turn'));
    await editHash('nope');
    expect(showToast).toHaveBeenCalledWith('This invite link is missing the room details. Ask for the link again, or enter the room code.');
    expect(g.createGuest).toHaveBeenCalledTimes(1);
    expect(count(old, 'dispose')).toBe(0);
    expect(sessionStorage.getItem('cp.boot.v1')).toBeNull();
    expect(screen.getByTestId('T-01.felt')).toBeTruthy();
  });

  // CR-04: leave() can take about 500 ms. A user who moves on meanwhile must not end up in the new room. StrictMode
  // mounts twice, so an "unmounted" mark that is never taken back would fail the second half (staying joins).
  it.each([
    ['T-01 between hands', betweenHands, false],
    ['the leave.* dialog', () => createFakeClient('my-turn'), true],
  ] as const)('%s: leaving /join while leave() is pending joins nothing; staying joins', async (_, first, dialog) => {
    for (const moves of [true, false]) {
      made = [];
      let finish = () => undefined as void;
      const g = fakeGame(() => ({ ...closesOnLeave(first()), leave: () => new Promise<void>((resolve) => (finish = resolve)) }));
      const h = renderRoutes([{ path: '/join', element: <StrictMode><JoinScreen /></StrictMode> }, { path: '/app', element: <p>home</p> }], '/join');
      await screen.findByTestId('T-01.felt');
      const before = g.createGuest.mock.calls.length;
      await editHash(OTHER);
      if (dialog) fireEvent.click((await screen.findByTestId('R-03.leaveDialog')).querySelectorAll('button')[1]!);
      expect(g.createGuest).toHaveBeenCalledTimes(before);
      if (moves) await act(() => h.router.navigate('/app'));
      await act(async () => finish());
      expect(g.createGuest).toHaveBeenCalledTimes(moves ? before : before + 1);
      cleanup();
    }
  });
});
