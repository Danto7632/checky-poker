// Display, sound and shortcut preferences (the AppSettings keys below) as live state, because the table, the header
// and Settings must all change in the same render. storage.settings stays the stored copy; the other
// AppSettings fields are read and patched by the screens that own them.
//
// A change shows at once and is written afterwards. Writes are merged while one is running: dragging a volume slider
// fires many changes, and only the newest value has to reach IndexedDB. A failed write keeps the choice for this page
// (storage reports its own issue banner).
// Without the provider (bare unit trees) usePreferences returns the defaults, `ready: false` and an inert update.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppSettings, SettingsStore } from '@/storage';

const PREFERENCE_KEYS = ['musicVolume', 'effectsVolume', 'muted', 'chipUnit', 'shortcutsOn', 'shortcutKeys', 'thoughtsOpen'] as const;
export type Preferences = Pick<AppSettings, (typeof PREFERENCE_KEYS)[number]>;

/** Same values as storage's defaultSettings (preferences.test.tsx compares them). */
export const DEFAULT_PREFERENCES: Preferences = {
  musicVolume: 40,
  effectsVolume: 100,
  muted: false,
  chipUnit: 'chips',
  shortcutsOn: true,
  shortcutKeys: { fold: 'f', call: 'c', raise: 'r', unit: 'u', pause: 'p', mute: 'm', thoughts: 't' },
  thoughtsOpen: true,
};

interface PreferencesValue {
  prefs: Preferences;
  /** False until the stored values were read: nothing may play before we know whether the player muted the app. */
  ready: boolean;
  update(partial: Partial<Preferences>): void;
  /** Reads the stored values again (an import replaced them). */
  reload(): Promise<void>;
}

const PreferencesContext = createContext<PreferencesValue>({
  prefs: DEFAULT_PREFERENCES,
  ready: false,
  update: () => undefined,
  reload: () => Promise.resolve(),
});

const pick = (s: AppSettings) => Object.fromEntries(PREFERENCE_KEYS.map((k) => [k, s[k]])) as unknown as Preferences;

export function PreferencesProvider({ store, children }: { store: SettingsStore; children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  /** Changes not yet stored; they win over a read that finishes later. */
  const unsaved = useRef<Partial<Preferences>>({});
  const writing = useRef(false);

  const reload = useCallback(async () => {
    try {
      const stored = pick(await store.get());
      setPrefs({ ...stored, ...unsaved.current });
    } catch {
      // Unreadable storage: keep what is on the screen.
    }
    setReady(true);
  }, [store]);
  useEffect(() => void reload(), [reload]);

  const flush = useCallback(async () => {
    if (writing.current) return;
    writing.current = true;
    while (Object.keys(unsaved.current).length > 0) {
      const batch = unsaved.current;
      await store.patch(batch).catch(() => undefined);
      // Keep only what changed again while this batch was being written.
      const rest = Object.entries(unsaved.current).filter(([k, v]) => batch[k as keyof Preferences] !== v);
      unsaved.current = Object.fromEntries(rest) as Partial<Preferences>;
    }
    writing.current = false;
  }, [store]);

  const update = useCallback(
    (partial: Partial<Preferences>) => {
      unsaved.current = { ...unsaved.current, ...partial };
      setPrefs((p) => ({ ...p, ...partial }));
      void flush();
    },
    [flush],
  );

  const value = useMemo<PreferencesValue>(() => ({ prefs, ready, update, reload }), [prefs, ready, update, reload]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesValue {
  return useContext(PreferencesContext);
}
