// H-01: the links are Practice and the profile edit link; "Play with friends" is a button that opens R-01 (no dead
// entry points — US45 AC1); the room-code row; Open room makes the host client and goes to /host (US4 AC1, 2 clicks).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { renderRoutes } from '../testing/render';
import { AppHome } from './AppHome';

const mocks = vi.hoisted(() => ({ createHost: null as unknown as (...a: unknown[]) => Promise<unknown>, sheetFails: 0 }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  const game = { createHost: (...a: unknown[]) => mocks.createHost(...a), parseRoomCode: (s: string) => s.toUpperCase().replace(/[\s-]/g, '') } as unknown as GameServices;
  return { ...real, loadGameServices: () => Promise.resolve(game) };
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
  it('greets with the nickname; the links are /practice and /settings#profile; friends is a button', async () => {
    renderRoutes(routes(), '/app');
    expect(await screen.findByText('Hi, Mina')).toBeTruthy();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs.sort()).toEqual(['/practice', '/settings#profile']);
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
    expect(mocks.createHost).toHaveBeenCalledWith(expect.objectContaining({ seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30 }), expect.objectContaining({ nickname: 'Mina' }));
    expect(h.router.state.location.pathname).toBe('/host');
    expect((await h.storage.settings.get()).lastRoomSettings).toMatchObject({ seatCount: 6 });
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
