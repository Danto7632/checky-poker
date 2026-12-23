// The landing's only script (L-01, SS31, story 5-3 AC-5): it waits for the page to finish loading — the static HTML,
// the poster and the fonts come first, so the demo never competes with the first paint — then lazily loads DemoReplay,
// which mounts over the poster. Nothing else runs on the landing: no gate, storage, keys, session or network module
// (scan-dist checks the landing chunks). The page language comes from <html lang>, never from storage.
// The HTML only references this file while VITE_FEATURE_LANDING_DEMO is on (app/landing/pages.ts); the flag check here
// keeps a stale reference harmless. A failed load leaves the poster and the caption as they are (no error text, L-01
// "error" state).
import { flags } from '@/config';

function start(): void {
  const stage = document.querySelector<HTMLElement>('[data-demo]');
  const control = document.querySelector<HTMLElement>('[data-demo-control]');
  if (!flags.FEATURE_LANDING_DEMO || stage === null || control === null) return;
  const lang = document.documentElement.lang === 'ja' ? 'ja' : 'en';
  import('./DemoReplay').then(
    (m) => m.mountDemo(stage, control, lang),
    () => undefined, // chunk failed to load: the static poster is the demo
  );
}

if (document.readyState === 'complete') start();
else window.addEventListener('load', start, { once: true });
