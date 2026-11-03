// Gated screens loaded on demand (React.lazy behind GateRoute — never a route `lazy`/`loader`, which a data router may
// run before the gate) and what happens when their chunk does not come (lead review 3 O-6, Jonnathan w5-r1-design-pre
// section 1, AC-16).
// A failed import() is re-thrown as ScreenLoadError, so the route error screen can tell "this screen did not load"
// (offline before the warm-up, or a deploy replaced the hashed chunk this tab asks for) from a crash, which keeps the
// boot screen. Detection is by where the error comes from — the import promise — not by browser message text (Chrome
// "Failed to fetch dynamically imported module", Firefox "error loading dynamically imported module", Safari
// "Importing a module script failed." — and Vite's preload helper rejects the same promise).
// React.lazy keeps a rejection forever, so "Try again" (retryScreen) imports the chunk again — browsers fetch a failed
// module URL anew (1-3 m1, measured) — and swaps in a fresh lazy component only once that import succeeded.
// ponytail: a screen module that throws while evaluating also lands here (as "didn't load" with Try again / Reload),
// not on the boot screen; split the two by checking the import's TypeError if such a module bug is ever reported.
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { loadPracticeScreen } from './practice/warmup';
import { loadHostScreen, loadJoinScreen } from './room/load';
import { loadHelpConnectPage } from './settings/load';

export class ScreenLoadError extends Error {
  override name = 'ScreenLoadError';
  constructor(readonly screen: ScreenName, cause: unknown) {
    super(`screen chunk "${screen}" did not load`, { cause });
  }
}

const LOADERS = {
  practice: loadPracticeScreen,
  host: loadHostScreen,
  join: loadJoinScreen,
  helpConnect: loadHelpConnectPage,
} satisfies Record<string, () => Promise<{ default: ComponentType }>>;

export type ScreenName = keyof typeof LOADERS;

const tagged = (name: ScreenName) => () =>
  LOADERS[name]().catch((cause: unknown) => {
    throw new ScreenLoadError(name, cause);
  });

const make = (name: ScreenName): LazyExoticComponent<ComponentType> => lazy(tagged(name));
let screens: Record<ScreenName, LazyExoticComponent<ComponentType>> = {
  practice: make('practice'),
  host: make('host'),
  join: make('join'),
  helpConnect: make('helpConnect'),
};

export function LazyScreen({ name }: { name: ScreenName }) {
  const Screen = screens[name];
  return (
    <Suspense fallback={null}>
      <Screen />
    </Suspense>
  );
}

/** Imports `name` again; on success the next render of LazyScreen uses a fresh lazy component. Rejects if it fails. */
export async function retryScreen(name: ScreenName): Promise<void> {
  await tagged(name)();
  screens = { ...screens, [name]: make(name) };
}

export function isScreenLoadError(e: unknown): e is ScreenLoadError {
  return e instanceof ScreenLoadError;
}
