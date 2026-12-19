// Gated screens loaded on demand (React.lazy behind GateRoute — never a route `lazy`/`loader`, which a data router may
// run before the gate) and what happens when their chunk does not come (lead review 3 O-6, Jonnathan w5-r1-design-pre
// section 1, AC-16).
// A failed import() does NOT throw into React: the lazy loader resolves to a small screen that shows X-01 "This screen
// didn't load" (LoadFailScreen) in the route's place. Throwing into the route errorElement (the R1 design) made every
// chunk failure print two console.error lines in release builds — React's own "caught error" log and React Router's
// RenderErrorBoundary log — which React 18 cannot be told to skip (createRoot has no onCaughtError before React 19).
// 3-3 AC-22 ①: a missing chunk is an expected condition with its own screen, so it logs nothing; real render errors
// still throw, still log, and still reach the boot screen (the routes' errorElement, BootErrorScreen).
// Detection is by where the failure comes from — the import promise — not by browser message text (Chrome "Failed to
// fetch dynamically imported module", Firefox "error loading dynamically imported module", Safari "Importing a module
// script failed." — and Vite's preload helper rejects the same promise).
// React.lazy keeps what it resolved forever, so "Try again" imports the chunk again — browsers fetch a failed module
// URL anew (1-3 m1, measured) — and only once that import succeeded swaps in a fresh lazy component; LazyScreen
// subscribes to those swaps, so the route re-renders without a navigation.
// ponytail: a screen module that throws while evaluating also lands here (as "didn't load" with Try again / Reload),
// not on the boot screen; split the two by checking the import's TypeError if such a module bug is ever reported.
import { lazy, Suspense, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react';
import { useNavigate } from 'react-router';
import { loadArenaScreen } from './arena/load';
import { loadHistoryRoute } from './history/load';
import { loadPracticeScreen } from './practice/warmup';
import { loadHostScreen, loadJoinScreen } from './room/load';
import { loadHelpConnectPage } from './settings/load';
import { loadReplayScreen } from './share/load';
import { LoadFailScreen } from './shell/LoadFailScreen';

const LOADERS = {
  practice: loadPracticeScreen,
  host: loadHostScreen,
  join: loadJoinScreen,
  helpConnect: loadHelpConnectPage,
  arena: loadArenaScreen,
  history: loadHistoryRoute,
  replay: loadReplayScreen,
} satisfies Record<string, () => Promise<{ default: ComponentType }>>;

export type ScreenName = keyof typeof LOADERS;

/** X-01 in the route's place; Try again re-imports, and LazyScreen re-renders with the fresh component. */
function ScreenLoadFailed({ name }: { name: ScreenName }) {
  const navigate = useNavigate();
  return <LoadFailScreen onRetry={() => retryScreen(name)} onHome={() => void navigate('/app')} />;
}

const make = (name: ScreenName): LazyExoticComponent<ComponentType> =>
  lazy(() => LOADERS[name]().catch(() => ({ default: () => <ScreenLoadFailed name={name} /> })));

let screens: Record<ScreenName, LazyExoticComponent<ComponentType>> = {
  practice: make('practice'),
  host: make('host'),
  join: make('join'),
  helpConnect: make('helpConnect'),
  arena: make('arena'),
  history: make('history'),
  replay: make('replay'),
};

// Swaps of `screens` (a successful Try again), for LazyScreen to re-render on.
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

export function LazyScreen({ name }: { name: ScreenName }) {
  useSyncExternalStore(subscribe, () => version);
  const Screen = screens[name];
  return (
    <Suspense fallback={null}>
      <Screen />
    </Suspense>
  );
}

/**
 * Imports `name` again; on success the next render of LazyScreen uses a fresh lazy component. Rejects with the
 * import's own error if it fails (LoadFailScreen only stops its spinner).
 */
export async function retryScreen(name: ScreenName): Promise<void> {
  await LOADERS[name]();
  screens = { ...screens, [name]: make(name) };
  version += 1;
  for (const l of [...listeners]) l();
}
