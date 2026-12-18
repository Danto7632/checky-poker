// O-R1-14 (lead kickoff L2, w5-r2-design-pre 6.2-6.3): the static boot notice in app.html's #root must disappear as
// soon as the app mounts, even when the screen's own chunk is late. Two things guarantee it and are checked here:
//   1. main.tsx renders synchronously while it is evaluated (nothing awaited first), and
//   2. lazy screens sit inside a Suspense boundary, so the first commit happens at once and clears #root
//      ("The first time you call root.render, React will clear all the existing HTML content inside the React root").
// The late chunk is simulated by a /practice screen loader that never settles.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mainSource from '../../main.tsx?raw';
import App from '../App';
import { createAppServices, setAppServicesForTest } from '../composition';
import { createMemoryStorage } from '../testing/memory-storage';
import { readRepoFile } from '../testing/node-fs';
import { NOTICE_VERSION } from '../gate/notice';
import { PROFILE } from '../testing/render';

// The browser router reads the address when routes.tsx is evaluated: put the tab on /practice before any import.
vi.hoisted(() => window.history.replaceState(null, '', '/practice'));

vi.mock('../practice/warmup', async (importOriginal) => {
  const real = await importOriginal<typeof import('../practice/warmup')>();
  return {
    ...real,
    // The shell warm-up would spawn Workers; this test is about the first commit only.
    PracticeWarmup: ({ children }: { children?: React.ReactNode }) => children ?? null,
    loadPracticeScreen: () => new Promise<never>(() => undefined),
  };
});

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  setAppServicesForTest(null);
  document.body.replaceChildren();
});

function shellRoot(): HTMLElement {
  // app.html's #root markup, as the browser has it before the entry script runs.
  const parsed = new DOMParser().parseFromString(readRepoFile('frontend/app.html'), 'text/html');
  document.body.append(document.importNode(parsed.getElementById('root')!, true));
  return document.getElementById('root')!;
}

describe('static boot notice vs a late mount (O-R1-14)', () => {
  it('the first React commit removes .cp-boot-fallback while the /practice chunk is still pending', async () => {
    const el = shellRoot();
    expect(el.querySelectorAll('.cp-boot-fallback')).toHaveLength(1);
    setAppServicesForTest(createAppServices(createMemoryStorage({ profile: PROFILE, consentVersion: NOTICE_VERSION, lang: 'en' })));
    await act(async () => {
      root = createRoot(el);
      root.render(<App />);
    });
    expect(document.querySelectorAll('.cp-boot-fallback')).toHaveLength(0);
    // Past the gate (no G-01 / P-01) and the practice screen itself has not arrived: the commit came first.
    expect(document.querySelector('[data-testid="G-01.card"], [data-testid="P-01.card"]')).toBeNull();
    expect(window.location.pathname).toBe('/practice');
    expect(document.querySelector('[data-testid="PR-01.card"]')).toBeNull();
  });

  it('main.tsx renders without awaiting anything first', () => {
    const code = mainSource.replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\bawait\b|\.then\(/);
    expect(code).toMatch(/createRoot\(root\)\.render\(<App \/>\)/);
  });
});
