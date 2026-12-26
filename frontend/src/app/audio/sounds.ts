// Table sound effects. The table decides WHEN a sound belongs to a moment; this module decides WHETHER it is heard:
// playEffect never throws and does nothing while muted, at volume 0, in a hidden tab or without Audio support.
//
// The level is 0 until AudioController has read the stored settings, so someone who muted the app never hears a sound
// that slipped in before the settings arrived. Browsers also refuse sound before the first gesture; that refusal is a
// rejected play() promise and is ignored.
// iOS ties the permission to each media element, not to the page: an element made after the gesture (a card dealt by
// a timer) stays silent. unlockEffects() therefore makes the elements and load()s them inside the gesture.
export type EffectName = 'deal' | 'board' | 'chip' | 'win';

interface Effect {
  src: string;
  /** Share of the effects volume. */
  gain: number;
}

// 'chip' borrows the card sound, quieter, because the old app had no chip sound (ATTRIBUTIONS.md lists the files).
const EFFECTS: Record<EffectName, Effect> = {
  deal: { src: '/sound/card-place.m4a', gain: 1 },
  board: { src: '/sound/card-slide.m4a', gain: 1 },
  chip: { src: '/sound/card-place.m4a', gain: 0.4 },
  win: { src: '/sound/victory.mp3', gain: 1 },
};

/**
 * Elements per file. A card sound lasts 0.7 s and cards land 60 ms apart, so one element would cut itself off; three
 * overlap well enough, and a fourth card restarts the oldest. The fanfare never overlaps itself.
 */
const VOICES: Record<string, number> = { '/sound/card-place.m4a': 3, '/sound/card-slide.m4a': 3, '/sound/victory.mp3': 1 };

interface Pool {
  voices: HTMLAudioElement[];
  next: number;
}

const pools = new Map<string, Pool>();
let level = 0;

function poolOf(src: string): Pool {
  let pool = pools.get(src);
  if (pool === undefined) {
    const voices = Array.from({ length: VOICES[src] ?? 1 }, () => {
      const el = new Audio(src);
      el.preload = 'auto';
      return el;
    });
    pools.set(src, (pool = { voices, next: 0 }));
  }
  return pool;
}

/** 0..1, already 0 while muted. Called by AudioController only. */
export function setEffectsLevel(next: number): void {
  level = next;
}

/** Call inside a user gesture. Loads the effect files (under 80 KB together); nothing is requested at level 0. */
export function unlockEffects(): void {
  if (level <= 0 || pools.size > 0 || typeof Audio === 'undefined') return;
  try {
    for (const { src } of Object.values(EFFECTS)) {
      if (!pools.has(src)) for (const el of poolOf(src).voices) el.load();
    }
  } catch {
    // Sound is decoration: an odd media implementation must not break the click that got us here.
  }
}

export function playEffect(name: EffectName): void {
  if (level <= 0 || typeof Audio === 'undefined' || typeof document === 'undefined' || document.hidden) return;
  try {
    const { src, gain } = EFFECTS[name];
    const pool = poolOf(src);
    const el = pool.voices[pool.next]!;
    pool.next = (pool.next + 1) % pool.voices.length;
    el.volume = Math.min(1, level * gain);
    if (el.currentTime > 0) el.currentTime = 0;
    // Old engines return undefined instead of a promise.
    void (el.play() as Promise<void> | undefined)?.catch(() => undefined);
  } catch {
    // Same reason as above.
  }
}

/**
 * Play comfort 1: a short two-note chime when my turn starts. Made with WebAudio (no file to download) and, unlike
 * playEffect, also heard in a hidden tab — that is when it matters. Muted / volume 0 stays silent.
 */
let chimeCtx: AudioContext | null = null;
export function playTurnChime(): void {
  const Ctx = typeof window === 'undefined' ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (level <= 0 || Ctx === undefined) return;
  try {
    chimeCtx ??= new Ctx();
    const ctx = chimeCtx;
    void ctx.resume?.().catch(() => undefined);
    const start = ctx.currentTime;
    for (const [i, freq] of [880, 1320].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = start + i * 0.12;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.25 * level), at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.3);
    }
  } catch {
    // Sound is decoration.
  }
}

/** Test hook: drop the elements and go back to silent. */
export function resetEffectsForTest(): void {
  pools.clear();
  level = 0;
  chimeCtx = null;
}
