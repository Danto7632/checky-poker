// Story 5-3 AC-5 and AC-6 (SS31, US46, motion-spec §4 M-DEMO): the landing demo plays the real demo file
// (public/demo/<lang>.txt, read from disk — no copy) at the M-DEMO tempo, holds on Pause, on hover and while keyboard
// focus is inside the stage (Thomas 5-3 L-3), ends with the bots' reveal and, 3 s later, the CTA overlay; reduced
// motion starts nothing by itself; a missing or broken file leaves the poster (nothing rendered); ja falls back to en.
// The poster leaves the accessibility tree while the live stage covers it, and only then (w5-r4-design-pre §10.6).
// The only request is the demo file, and nothing touches storage.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayFrames, type ReplayFrame } from '@checky/engine/record';
import { decodeShare } from '@/share';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { stepDelay } from '../../review/record';
import { readRepoFile } from '../../testing/node-fs';
import { installDomShims } from '../../testing/setup-dom';
import { CTA_DELAY_MS, DemoRoot, mountDemo } from '../DemoReplay';

installDomShims();
const FILES: Record<string, string> = { en: readRepoFile('frontend/public/demo/en.txt'), ja: readRepoFile('frontend/public/demo/ja.txt') };

let fetched: string[] = [];
let missing: string[] = [];
let storageCalls = 0;
let idbOpens = 0;

function setMotion(reduce: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  fetched = [];
  missing = [];
  storageCalls = 0;
  idbOpens = 0;
  setMotion(false);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(url);
      const lang = /\/demo\/(\w+)\.txt$/.exec(url)?.[1] ?? '';
      return missing.includes(lang) || FILES[lang] === undefined ? new Response('', { status: 404 }) : new Response(FILES[lang], { status: 200 });
    }),
  );
  for (const m of ['getItem', 'setItem', 'removeItem', 'clear', 'key'] as const) {
    vi.spyOn(Storage.prototype, m).mockImplementation(() => {
      storageCalls += 1;
      return null;
    });
  }
  vi.stubGlobal('indexedDB', {
    open: () => {
      idbOpens += 1;
      throw new Error('the landing must not open IndexedDB');
    },
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

async function framesOf(lang: 'en' | 'ja'): Promise<ReplayFrame[]> {
  const r = await decodeShare(FILES[lang]!.trim());
  if (!r.ok) throw new Error(r.code);
  return replayFrames(r.record);
}

/**
 * Lets the demo file load and decode (the decoder's stream work finishes on a later task) inside act(), so React applies
 * the result when the scope closes, and repeats until `done`. Only setTimeout is faked, so setInterval is a real tick.
 */
async function settle(done: () => boolean) {
  for (let k = 0; k < 200; k++) {
    await act(async () => {
      await new Promise<void>((resolve) => {
        const id = setInterval(() => {
          clearInterval(id);
          resolve();
        }, 1);
      });
    });
    if (done()) return;
  }
  throw new Error('the demo did not settle');
}

/** The static poster as pages.ts draws it (the demo's `poster` slot). */
let poster: HTMLImageElement;

/** Renders the demo with its control target and the poster, as entry.ts mounts it, and waits until the load has finished. */
async function mount(lang: 'en' | 'ja' = 'en', expectLive = true) {
  const control = document.createElement('span');
  poster = document.createElement('img');
  poster.className = 'lp-poster';
  poster.alt = en['land.demo.alt'];
  document.body.append(poster, control);
  render(<DemoRoot lang={lang} control={control} poster={poster} />);
  if (expectLive) await settle(() => screen.queryByTestId('L-01.demoLive') !== null);
  else await settle(() => fetched.length > 0);
  return control;
}

const frame = () => Number(screen.getByTestId('L-01.demoLive').dataset.frame);
/** One act() per call: a step that fires schedules the next one when React re-renders at the end of the scope. */
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** Plays every step at its own delay, so the clock reaches the last frame exactly. */
const playToEnd = (frames: readonly ReplayFrame[]) => frames.slice(1).forEach((f) => advance(stepDelay(f, 1)));
const toggle = () => screen.getByTestId('L-01.demoToggle');

describe('DemoReplay (L-01)', () => {
  it('plays the demo hand from frame 0 at the M-DEMO tempo (stepDelay: 900 / +1,200 thought / +600 deal)', async () => {
    const frames = await framesOf('en');
    await mount('en');
    expect(frame()).toBe(0);
    expect(toggle().textContent).toBe(en['land.demo.pause']);
    for (let i = 0; i < 4; i++) {
      const wait = stepDelay(frames[i + 1]!, 1);
      advance(wait - 1);
      expect(frame()).toBe(i);
      advance(1);
      expect(frame()).toBe(i + 1);
    }
  });

  it('Pause holds the frame and Play resumes from it (WCAG 2.2.2 — the control is always there)', async () => {
    await mount('en');
    advance(5000);
    const at = frame();
    fireEvent.click(toggle());
    expect(toggle().textContent).toBe(en['land.demo.play']);
    advance(60_000);
    expect(frame()).toBe(at);
    fireEvent.click(toggle());
    expect(toggle().textContent).toBe(en['land.demo.pause']);
    advance(5000);
    expect(frame()).toBeGreaterThan(at);
  });

  it('the pointer over the stage holds the clock; leaving lets it go (the control keeps saying Pause)', async () => {
    await mount('en');
    const live = screen.getByTestId('L-01.demoLive');
    fireEvent.pointerEnter(live);
    advance(60_000);
    expect(frame()).toBe(0);
    expect(toggle().textContent).toBe(en['land.demo.pause']);
    fireEvent.pointerLeave(live);
    advance(5000);
    expect(frame()).toBeGreaterThan(0);
  });

  it('keyboard focus inside the stage holds the clock, moving within it keeps holding, leaving lets it go (L-3)', async () => {
    await mount('en');
    const live = screen.getByTestId('L-01.demoLive');
    const [first, second] = [...live.querySelectorAll('div')];
    fireEvent.focus(first!);
    advance(60_000);
    expect(frame()).toBe(0);
    fireEvent.blur(first!, { relatedTarget: second! }); // focus moves to another element of the stage
    advance(60_000);
    expect(frame()).toBe(0);
    expect(toggle().textContent).toBe(en['land.demo.pause']); // held, not paused: the control shows the viewer's choice
    fireEvent.blur(second!, { relatedTarget: toggle() }); // out of the stage, to the Pause control in the caption bar
    advance(5000);
    expect(frame()).toBeGreaterThan(0);
  });

  it('the poster leaves the accessibility tree while the live stage covers it (§10.6)', async () => {
    await mount('en');
    expect(screen.getByTestId('L-01.demoLive')).toBeTruthy();
    expect(poster.getAttribute('aria-hidden')).toBe('true');
    cleanup(); // the stage goes away with the demo: the poster is read again
    expect(poster.getAttribute('aria-hidden')).toBeNull();
  });

  it('the end: the last frame and the bots\' reveal, 3 s later the CTA overlay; no loop; Watch again starts over', async () => {
    const frames = await framesOf('en');
    await mount('en');
    playToEnd(frames);
    expect(frame()).toBe(frames.length - 1);
    expect(screen.getByTestId('T-02.revealPanel')).toBeTruthy();
    expect(toggle().textContent).toBe(en['land.demo.replay']);
    expect(screen.queryByTestId('L-01.demoEnd')).toBeNull();
    advance(CTA_DELAY_MS - 1);
    expect(screen.queryByTestId('L-01.demoEnd')).toBeNull();
    advance(1);
    const end = screen.getByTestId('L-01.demoEnd');
    expect([...end.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      [en['land.cta.friends'], '/app'],
      [en['land.cta.practice'], '/practice'],
      [en['home.arena.title'], '/arena'], // VITE_FEATURE_ARENA is on by default
    ]);
    advance(60_000);
    expect(frame()).toBe(frames.length - 1); // no loop
    fireEvent.click(screen.getByTestId('L-01.demoReplay'));
    expect(frame()).toBe(0);
    expect(screen.queryByTestId('L-01.demoEnd')).toBeNull();
    expect(toggle().textContent).toBe(en['land.demo.pause']);
  });

  it('reduced motion: nothing plays by itself — the poster stays with "Play demo"; pressing it starts the hand', async () => {
    setMotion(true);
    const control = await mount('en', false);
    await settle(() => control.querySelector('button') !== null);
    expect(screen.queryByTestId('L-01.demoLive')).toBeNull();
    expect(toggle().textContent).toBe(en['land.demo.play']);
    advance(60_000);
    expect(screen.queryByTestId('L-01.demoLive')).toBeNull();
    expect(poster.getAttribute('aria-hidden')).toBeNull(); // the poster is the demo until Play (§10.6)
    fireEvent.click(toggle());
    expect(frame()).toBe(0);
    expect(toggle().textContent).toBe(en['land.demo.pause']);
    expect(poster.getAttribute('aria-hidden')).toBe('true');
  });

  it('no demo file at all, or a broken one: nothing is drawn over the poster and there is no control (no error text)', async () => {
    missing = ['en', 'ja'];
    const control = await mount('en', false);
    await settle(() => true);
    await settle(() => true);
    expect(fetched).toEqual(['/demo/en.txt']);
    advance(1000);
    expect(screen.queryByTestId('L-01.demoLive')).toBeNull();
    expect(control.childElementCount).toBe(0);
    expect(poster.getAttribute('aria-hidden')).toBeNull(); // the poster stays the demo, alt and all
    cleanup();
    missing = [];
    FILES.en = '1.this-is-not-a-hand';
    try {
      const again = await mount('en', false);
      await settle(() => true);
      await settle(() => true);
      advance(1000);
      expect(screen.queryByTestId('L-01.demoLive')).toBeNull();
      expect(again.childElementCount).toBe(0);
    } finally {
      FILES.en = readRepoFile('frontend/public/demo/en.txt');
    }
  });

  it('ja plays ja.txt with ja labels; without a ja file it falls back to en.txt (US46 AC5)', async () => {
    await mount('ja');
    expect(fetched).toEqual(['/demo/ja.txt']);
    expect(toggle().textContent).toBe(ja['land.demo.pause']);
    cleanup();
    fetched = [];
    missing = ['ja'];
    await mount('ja');
    expect(fetched).toEqual(['/demo/ja.txt', '/demo/en.txt']);
  });

  it('AC-6: one request (the demo file) and no storage or IndexedDB access, from load to the end overlay', async () => {
    const frames = await framesOf('en');
    await mount('en');
    playToEnd(frames);
    advance(CTA_DELAY_MS);
    expect(screen.getByTestId('L-01.demoEnd')).toBeTruthy();
    expect(fetched).toEqual(['/demo/en.txt']);
    expect(storageCalls).toBe(0);
    expect(idbOpens).toBe(0);
  });

  it('mountDemo adds its own layer inside the poster box, leaves the poster where it is and hides it from readers', async () => {
    const stage = document.createElement('div');
    const img = document.createElement('img');
    img.className = 'lp-poster';
    stage.append(img);
    const control = document.createElement('span');
    document.body.append(stage, control);
    act(() => mountDemo(stage, control, 'en'));
    await settle(() => stage.querySelector('[data-testid="L-01.demoLive"]') !== null);
    expect(stage.firstElementChild).toBe(img);
    expect(stage.querySelector('.lp-demo-layer')).not.toBeNull();
    expect(control.querySelector('button')?.textContent).toBe(en['land.demo.pause']);
    expect(img.getAttribute('aria-hidden')).toBe('true');
  });
});
