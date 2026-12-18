// Routes (routes.v1). Every app path is a child of GateRoute; only X-01 (`*`) sits outside it. Paths whose screens
// do not exist yet (/history, /replay) are added by the stories that build them (4-3), under the same GateRoute.
// /arena (A-01/A-02, story 3-3) exists only with VITE_FEATURE_ARENA (ADR-0012): with the flag off the path is not in
// the table, so it falls to X-01 like any unknown path (and H-01 has no card for it).
//
// Game and friend-room screens are React.lazy (lazy-screens.tsx) and rendered by GateRoute's <Outlet/> only after the
// gate passed. Route-level `lazy`/`loader` are NOT used: a data router may run them at match time, i.e. before the
// gate (SS2 rule 3). The practice chunk's loader is practice/warmup.ts loadPracticeScreen, which the shell warm-up
// also calls once the gate is passed, so "Practice" opens without a fetch whichever screen the tab entered on (R0-L12,
// R0-L29). /host, /join, /arena and /help/connect are fetched when first opened (a friend room needs the network anyway —
// scan-allow practice_flow.outside). X-01 runs the same warm-up when an earlier visit passed the gate
// (GatePassedWarmup: 404 -> offline -> home -> Practice, NB-1).
// errorElement: a render error in any route -> the boot screen. A screen chunk that did not load never gets there:
// lazy-screens.tsx shows "This screen didn't load" (O-6) in the route's place without throwing (3-3 AC-22 ①).
// createBrowserRouter (data router) because the host leave guard needs useBlocker (room/useHostUnloadGuard).
import { createBrowserRouter, type RouteObject } from 'react-router';
import { flags } from '@/config';
import { AppHome } from './home/AppHome';
import { LazyScreen } from './lazy-screens';
import { SettingsScreen } from './settings/SettingsScreen';
import { AppShell } from './shell/AppShell';
import { BootErrorScreen } from './shell/BootErrorScreen';
import { GatePassedWarmup, GateRoute } from './shell/GateRoute';
import { NotFoundScreen } from './shell/NotFoundScreen';

export const routes: RouteObject[] = [
  {
    errorElement: <BootErrorScreen />,
    children: [
      {
        element: <GateRoute />,
        children: [
          { path: '/app', element: <AppShell><AppHome /></AppShell> },
          { path: '/practice', element: <LazyScreen name="practice" /> },
          { path: '/settings', element: <AppShell><SettingsScreen /></AppShell> },
          { path: '/host', element: <LazyScreen name="host" /> },
          { path: '/join', element: <LazyScreen name="join" /> },
          { path: '/help/connect', element: <LazyScreen name="helpConnect" /> },
          ...(flags.FEATURE_ARENA ? [{ path: '/arena', element: <LazyScreen name="arena" /> }] : []),
        ],
      },
      {
        path: '*',
        element: (
          <>
            <AppShell><NotFoundScreen /></AppShell>
            <GatePassedWarmup />
          </>
        ),
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
