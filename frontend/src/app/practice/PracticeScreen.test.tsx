// CR-03: "Deal me in" waits for the game services chunk. A user who leaves /practice before it arrives must not get a
// practice table nobody can see or close (its AI bots would keep using the user's key). StrictMode mounts twice, so an
// "unmounted" mark that is never taken back would fail the second test.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { renderRoutes } from '../testing/render';
import PracticeScreen from './PracticeScreen';

const chunk = vi.hoisted(() => ({ arrive: (_: unknown) => undefined as void, loaded: null as Promise<unknown> | null }));
vi.mock('../composition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../composition')>()),
  loadGameServices: () => chunk.loaded,
}));

const createPractice = vi.fn(() => createFakeClient('practice-my-turn'));
const game = { createPractice, createRoomDecider: () => ({}), ai: null, computeMetrics: () => new Promise(() => undefined) } as unknown as GameServices;

beforeEach(() => {
  createPractice.mockClear();
  chunk.loaded = new Promise((resolve) => {
    chunk.arrive = resolve;
  });
});
afterEach(cleanup);

async function dealIn() {
  const h = renderRoutes([{ path: '/practice', element: <StrictMode><PracticeScreen /></StrictMode> }, { path: '/app', element: <p>home</p> }], '/practice');
  fireEvent.click(await screen.findByTestId('PR-01.dealIn'));
  return h;
}

it('leaving while the chunk loads makes no table', async () => {
  const h = await dealIn();
  await act(() => h.router.navigate('/app'));
  await act(async () => chunk.arrive(game));
  expect(screen.getByText('home')).toBeTruthy();
  expect(createPractice).not.toHaveBeenCalled();
});

it('staying makes one', async () => {
  await dealIn();
  await act(async () => chunk.arrive(game));
  expect(createPractice).toHaveBeenCalledTimes(1);
});
