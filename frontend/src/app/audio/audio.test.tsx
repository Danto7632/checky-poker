// Music and effects with a fake Audio: nothing is requested or played before a gesture, while muted, at volume 0, in a
// hidden tab, or on a screen without the mute button (WCAG 1.4.2), and one <audio> plays the music for the page.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '@/storage';
import { renderRoutes, servicesWith } from '../testing/render';
import { usePreferences } from '../shell/preferences';
import { AudioController } from './AudioController';
import { resetMusicForTest } from './music';
import { SoundButton } from './SoundButton';
import { playEffect, resetEffectsForTest } from './sounds';

class FakeAudio {
  static made: FakeAudio[] = [];
  static refuse = false;
  paused = true;
  loop = false;
  preload = '';
  volume = 1;
  currentTime = 0;
  plays = 0;
  loads = 0;
  constructor(readonly src: string) {
    FakeAudio.made.push(this);
  }
  play(): Promise<void> {
    if (FakeAudio.refuse) return Promise.reject(new DOMException('no gesture', 'NotAllowedError'));
    this.plays += 1;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  load(): void {
    this.loads += 1;
  }
}

const music = () => FakeAudio.made.filter((a) => a.src === '/sound/bgm.mp3');
const effects = () => FakeAudio.made.filter((a) => a.src !== '/sound/bgm.mp3');
const effectPlays = () => effects().reduce((n, a) => n + a.plays, 0);
let hidden = false;
const setHidden = (next: boolean) => {
  hidden = next;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  FakeAudio.made = [];
  FakeAudio.refuse = false;
  hidden = false;
  vi.stubGlobal('Audio', FakeAudio);
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  resetMusicForTest();
  resetEffectsForTest();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function Probe() {
  const { ready, update } = usePreferences();
  return (
    <>
      <button type="button" onClick={() => update({ musicVolume: 0 })}>
        music off
      </button>
      <button type="button" onClick={() => update({ musicVolume: 80, effectsVolume: 50 })}>
        louder
      </button>
      {ready ? <p data-testid="X-01.ready" /> : null}
    </>
  );
}

async function open(settings: Partial<AppSettings> = {}, page = <SoundButton />) {
  const made = servicesWith();
  await made.storage.settings.patch(settings);
  const element = (body: typeof page) => (
    <>
      <AudioController />
      <Probe />
      {body}
    </>
  );
  const h = renderRoutes(
    [
      { path: '/app', element: element(page) },
      { path: '/quiet', element: element(<p>no mute button here</p>) },
    ],
    '/app',
    made,
  );
  await screen.findByTestId('X-01.ready');
  return h;
}
const gesture = () => fireEvent.pointerDown(document.body);

describe('music', () => {
  it('starts on the first gesture, loops, at the default 40 %, from one element made only then', async () => {
    await open();
    expect(FakeAudio.made).toHaveLength(0); // nothing requested on load
    gesture();
    expect(music()).toHaveLength(1);
    expect(music()[0]).toMatchObject({ loop: true, volume: 0.4, plays: 1, paused: false });
    gesture();
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(music()).toHaveLength(1);
    expect(music()[0]!.plays).toBe(1);
  });

  it('a gesture the browser does not count (touch pointerdown) is retried on the next event', async () => {
    await open();
    FakeAudio.refuse = true;
    gesture();
    expect(music()[0]!.paused).toBe(true);
    FakeAudio.refuse = false;
    fireEvent.pointerUp(document.body);
    expect(music()[0]!.paused).toBe(false);
    expect(music()).toHaveLength(1);
  });

  it.each([{ muted: true }, { musicVolume: 0 }])('%o: never requested', async (settings) => {
    await open(settings);
    gesture();
    expect(music()).toHaveLength(0);
  });

  it('pauses in a hidden tab and goes on when it is shown again', async () => {
    await open();
    gesture();
    setHidden(true);
    expect(music()[0]!.paused).toBe(true);
    setHidden(false);
    expect(music()[0]!.paused).toBe(false);
  });

  it('the sound button opens mute and the two volumes; mute stops it at once, is stored, and starts it again', async () => {
    const { storage } = await open({}, <SoundButton testId="T-01.sound" />);
    gesture();
    const button = screen.getByRole('button', { name: 'Sound' });
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Sound' })).toBeTruthy();
    const mute = screen.getByRole('switch', { name: 'Mute sound' });
    fireEvent.click(mute);
    expect(button.getAttribute('aria-label')).toBe('Sound, muted');
    expect(music()[0]!.paused).toBe(true);
    await waitFor(async () => expect((await storage.settings.get()).muted).toBe(true));
    fireEvent.click(mute);
    expect(button.getAttribute('aria-label')).toBe('Sound');
    expect(music()[0]).toMatchObject({ paused: false, volume: 0.4 });
  });

  it('its two sliders are separate: music alone, then effects alone, whose release plays a card at the new volume', async () => {
    const { storage } = await open({}, <SoundButton testId="T-01.sound" />);
    gesture();
    fireEvent.click(screen.getByTestId('T-01.sound'));
    fireEvent.change(await screen.findByRole('slider', { name: 'Music volume' }), { target: { value: '10' } });
    expect(music()[0]!.volume).toBe(0.1);
    const slider = screen.getByRole('slider', { name: 'Effects volume' });
    expect((slider as HTMLInputElement).value).toBe('100');
    fireEvent.change(slider, { target: { value: '30' } });
    expect(effectPlays()).toBe(0);
    fireEvent.pointerUp(slider);
    expect(effects().find((a) => a.plays === 1)).toMatchObject({ src: '/sound/card-place.m4a', volume: 0.3 });
    expect(music()[0]!.volume).toBe(0.1);
    await waitFor(async () => expect(await storage.settings.get()).toMatchObject({ musicVolume: 10, effectsVolume: 30, muted: false }));
  });

  it('follows the volume, and volume 0 pauses it', async () => {
    await open();
    gesture();
    fireEvent.click(screen.getByText('louder'));
    expect(music()[0]!.volume).toBe(0.8);
    fireEvent.click(screen.getByText('music off'));
    expect(music()[0]!.paused).toBe(true);
  });

  it('stops within 3 s on a screen without the mute button; a screen change with one does not interrupt it', async () => {
    const { router } = await open();
    gesture();
    vi.useFakeTimers();
    await act(() => router.navigate('/quiet'));
    expect(music()[0]!.paused).toBe(false);
    await act(() => router.navigate('/app'));
    act(() => void vi.advanceTimersByTime(5000));
    expect(music()[0]).toMatchObject({ paused: false, plays: 1 });
    await act(() => router.navigate('/quiet'));
    act(() => void vi.advanceTimersByTime(2999));
    expect(music()[0]!.paused).toBe(true);
  });

  it('stops when the app goes away', async () => {
    const { unmount } = await open();
    gesture();
    unmount();
    expect(music()[0]!.paused).toBe(true);
  });
});

describe('playEffect', () => {
  it('is silent until the stored settings are read, then plays at the effects volume; chip is quieter', async () => {
    playEffect('deal');
    expect(FakeAudio.made).toHaveLength(0);
    await open({ effectsVolume: 50 });
    playEffect('deal');
    expect(effects().find((a) => a.plays === 1)).toMatchObject({ src: '/sound/card-place.m4a', volume: 0.5 });
    playEffect('chip');
    expect(effects().filter((a) => a.plays === 1).map((a) => a.volume)).toEqual([0.5, 0.2]);
  });

  it('cards landing together overlap on three elements; the fourth reuses the oldest from its start', async () => {
    await open();
    for (let i = 0; i < 3; i += 1) playEffect('deal');
    const place = effects().filter((a) => a.src === '/sound/card-place.m4a');
    expect(place.map((a) => a.plays)).toEqual([1, 1, 1]);
    place[0]!.currentTime = 0.4;
    playEffect('deal');
    expect(place.map((a) => a.plays)).toEqual([2, 1, 1]);
    expect(place[0]!.currentTime).toBe(0);
  });

  it.each([{ muted: true }, { effectsVolume: 0 }])('%o: no element, no request, not even on a gesture', async (settings) => {
    await open(settings);
    gesture();
    playEffect('win');
    expect(effects()).toHaveLength(0);
  });

  it('a gesture loads the effect files once, for iOS', async () => {
    await open();
    gesture();
    gesture();
    expect(new Set(effects().map((a) => a.src))).toEqual(new Set(['/sound/card-place.m4a', '/sound/card-slide.m4a', '/sound/victory.mp3']));
    expect(effects().every((a) => a.loads === 1 && a.plays === 0)).toBe(true);
  });

  it('does nothing in a hidden tab', async () => {
    await open();
    setHidden(true);
    playEffect('board');
    expect(effectPlays()).toBe(0);
  });

  it('never throws: refused, broken or missing Audio', async () => {
    await open();
    FakeAudio.refuse = true;
    expect(() => playEffect('deal')).not.toThrow();
    resetEffectsForTest();
    vi.stubGlobal('Audio', class { constructor() { throw new Error('no codec'); } });
    fireEvent.click(screen.getByText('louder')); // sets the level again after the reset
    expect(() => playEffect('deal')).not.toThrow();
    vi.stubGlobal('Audio', undefined);
    expect(() => playEffect('win')).not.toThrow();
  });
});
