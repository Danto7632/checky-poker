// Background music: one looping <audio> for the life of the page. It plays only while all of these hold: the level is
// above 0, the tab is visible, and the screen has a mute button. Screens never start music themselves; a mounted
// SoundButton is what allows it, so there is no screen with music and no way to stop it (WCAG 1.4.2).
//
// The file (1.4 MB) is requested when the music first really plays: never on page load, while muted or at volume 0.
// Browsers refuse sound until the page gets a gesture they accept, and which events count differs (a touch
// pointerdown does not). So every gesture asks again until it plays; asking costs nothing once it does.
// iOS ignores `volume` on media elements: there the slider only switches the music on and off, the phone's buttons set
// the loudness.
import { unlockEffects } from './sounds';

const SRC = '/sound/bgm.mp3';
const GESTURES = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;
/** A route change unmounts one button before the next mounts, often across a chunk load. Under 1.4.2's 3 seconds. */
const LEAVE_MS = 2000;

let el: HTMLAudioElement | null = null;
let level = 0;
let screens = 0;
let gestured = false;
let leaving: ReturnType<typeof setTimeout> | undefined;

function sync(): void {
  if (level <= 0 || document.hidden || (screens === 0 && leaving === undefined)) {
    el?.pause();
    return;
  }
  if (!gestured || typeof Audio === 'undefined') return;
  try {
    if (el === null) {
      el = new Audio(SRC);
      el.loop = true;
    }
    el.volume = level;
    // Refused (no accepted gesture yet) or interrupted by a pause: the next gesture asks again.
    if (el.paused) void (el.play() as Promise<void> | undefined)?.catch(() => undefined);
  } catch {
    // No usable media support: the app is complete without music.
  }
}

/** 0..1, already 0 while muted. Called by AudioController only. */
export function setMusicLevel(next: number): void {
  level = next;
  sync();
}

/** Allows music while a mute button is on screen; returns the release. */
export function enterMusicScreen(): () => void {
  screens += 1;
  clearTimeout(leaving);
  leaving = undefined;
  sync();
  return () => {
    screens -= 1;
    if (screens > 0) return;
    leaving = setTimeout(() => {
      leaving = undefined;
      sync();
    }, LEAVE_MS);
  };
}

/** Listens for gestures and tab visibility; the returned stop also silences the music. */
export function startMusic(): () => void {
  const onGesture = () => {
    gestured = true;
    if (screens > 0) unlockEffects(); // not on the gate: nothing is requested before the notice is accepted
    sync();
  };
  // Capture: a handler that stops propagation (a dialog, the slider) must not hide the gesture.
  for (const type of GESTURES) window.addEventListener(type, onGesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', sync);
  return () => {
    for (const type of GESTURES) window.removeEventListener(type, onGesture, { capture: true });
    document.removeEventListener('visibilitychange', sync);
    clearTimeout(leaving);
    leaving = undefined;
    el?.pause();
  };
}

/** Test hook: forget the element and every state. */
export function resetMusicForTest(): void {
  clearTimeout(leaving);
  leaving = undefined;
  el = null;
  level = 0;
  screens = 0;
  gestured = false;
}
