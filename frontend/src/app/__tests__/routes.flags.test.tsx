// Dormancy flags (ADR-0012; 3-3 AC-14, AC-5): VITE_FEATURE_ARENA decides whether /arena is in the route table and H-01
// has the "Watch bots play" card (off: the path falls to X-01 like any unknown one); VITE_FEATURE_LOCAL_LLM decides
// whether the Local card exists (LocalModelGuide.test.tsx covers the cards and AddBotSheet). Fresh module graph per
// value: the route table is built when routes.tsx is evaluated.
import { cleanup, screen } from '@testing-library/react';
import type { RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

async function load(arena: boolean) {
  vi.resetModules();
  vi.doMock('@/config', async (importOriginal) => {
    const real = await importOriginal<typeof import('@/config')>();
    return { ...real, flags: { ...real.flags, FEATURE_ARENA: arena } };
  });
  const { routes } = await vi.importActual<typeof import('../routes')>('../routes');
  const { AppHome } = await vi.importActual<typeof import('../home/AppHome')>('../home/AppHome');
  const { renderRoutes } = await vi.importActual<typeof import('../testing/render')>('../testing/render');
  return { routes, AppHome, renderRoutes };
}

const paths = (routes: RouteObject[]): string[] => routes.flatMap((r) => [...(r.path !== undefined ? [r.path] : []), ...paths(r.children ?? [])]);

describe.each([true, false])('VITE_FEATURE_ARENA = %s', (arena) => {
  it(`/arena ${arena ? 'is' : 'is not'} a route; the H-01 card ${arena ? 'is' : 'is not'} there`, async () => {
    const { routes, AppHome, renderRoutes } = await load(arena);
    expect(paths(routes).includes('/arena')).toBe(arena);
    expect(paths(routes)).toEqual(expect.arrayContaining(['/app', '/practice', '/settings', '/host', '/join', '/help/connect', '*']));
    renderRoutes([{ path: '/app', element: <AppHome /> }], '/app');
    await screen.findByText('Hi, Mina');
    expect(screen.queryByTestId('H-01.arena') !== null).toBe(arena);
  });
});
