// Connects the stored preferences to the two audio modules. Mounted once, next to the router, so music goes on across
// routes and stops when the app is left (the landing and legal pages are separate documents without it).
import { useEffect } from 'react';
import { usePreferences } from '../shell/preferences';
import { setMusicLevel, startMusic } from './music';
import { setEffectsLevel } from './sounds';

export function AudioController() {
  const { prefs, ready } = usePreferences();
  // Silent until the stored values are read: a muted player must not hear the first second.
  const music = ready && !prefs.muted ? prefs.musicVolume / 100 : 0;
  const effects = ready && !prefs.muted ? prefs.effectsVolume / 100 : 0;
  useEffect(() => startMusic(), []);
  useEffect(() => {
    setEffectsLevel(effects);
    setMusicLevel(music);
  }, [music, effects]);
  return null;
}
