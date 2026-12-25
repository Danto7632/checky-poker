// settings store (A-STO-SETTINGS, Q-014/D-P9): one row {key:'app', values: AppSettings}. API keys live only in
// Web Storage under ai/keys (ADR-0009), so a settings value carrying a key-like field is a programming error:
// assertNoForbiddenFields rejects apiKey/key/secret/token anywhere under `values` (nested included) — the row's
// own `key: 'app'` is the keyPath and is not part of values. 4-1 importAll reuses the same function.
// normalizeSettings is the one reader of a stored row (settings.get and exportAll): unknown keys are dropped and a
// missing or malformed value reads as its default, so an export always carries a valid AppSettings.
import { defaults } from '@/config';
import type { Backend } from './db';
import { SETTING_KEYS, SchemaError, checkSettingValue } from './import-schema';
import type { AppSettings, SettingsStore } from './types';

export const FORBIDDEN_FIELDS: readonly string[] = ['apiKey', 'key', 'secret', 'token'];

/** Throws TypeError naming the path of the first forbidden field found (values are not echoed). */
export function assertNoForbiddenFields(values: unknown, path = 'values'): void {
  if (Array.isArray(values)) {
    values.forEach((v, i) => assertNoForbiddenFields(v, `${path}[${i}]`));
    return;
  }
  if (typeof values !== 'object' || values === null) return;
  for (const [k, v] of Object.entries(values)) {
    if (FORBIDDEN_FIELDS.includes(k)) throw new TypeError(`forbidden settings field at ${path}.${k}`);
    assertNoForbiddenFields(v, `${path}.${k}`);
  }
}

export function defaultSettings(): AppSettings {
  return {
    sound: false,
    musicVolume: 40,
    effectsVolume: 100,
    muted: false,
    chipUnit: 'chips',
    shortcutsOn: true,
    shortcutKeys: { fold: 'f', call: 'c', raise: 'r', unit: 'u', pause: 'p', mute: 'm', thoughts: 't' },
    thoughtsOpen: true,
    liveEquityPractice: defaults.DV27.practice,
    lastRoomSettings: null,
    lastPracticeBots: null,
    providerModels: {},
    llmCap: defaults.DV10,
  };
}

const KNOWN: readonly string[] = SETTING_KEYS;

/** AppSettings from a stored `values` (or anything): known keys only, each valid or its default. */
export function normalizeSettings(stored: unknown): AppSettings {
  const out: Record<string, unknown> = { ...defaultSettings() };
  if (typeof stored !== 'object' || stored === null) return out as unknown as AppSettings;
  for (const k of SETTING_KEYS) {
    if (!Object.hasOwn(stored, k)) continue; // forward-compatible: a key this version does not have yet
    const v = (stored as Record<string, unknown>)[k];
    try {
      checkSettingValue(k, v);
      assertNoForbiddenFields(v);
      out[k] = v;
    } catch (e) {
      if (!(e instanceof SchemaError || e instanceof TypeError)) throw e;
      // keep the default: a value written around patch() must not reach the screen or an export file
    }
  }
  return out as unknown as AppSettings;
}

export function createSettingsStore(backend: () => Promise<Backend>): SettingsStore {
  const read = async (): Promise<AppSettings> => normalizeSettings((await (await backend()).get('settings', 'app'))?.values);
  const write = async (partial: Partial<AppSettings>): Promise<AppSettings> => {
    const next: AppSettings = { ...(await read()), ...partial };
    assertNoForbiddenFields(next);
    await (await backend()).put('settings', { key: 'app', values: next });
    return next;
  };
  // A patch reads the whole row and writes it back, so two at once (a volume drag while "Deal me in" stores the bots)
  // would lose one. They run one after another; a failed one does not stop the next.
  let tail: Promise<unknown> = Promise.resolve();
  return {
    get: read,
    async patch(partial) {
      assertNoForbiddenFields(partial);
      for (const k of Object.keys(partial)) {
        if (!KNOWN.includes(k)) throw new TypeError(`unknown settings field ${k}`);
      }
      const run = tail.then(() => write(partial));
      tail = run.catch(() => undefined);
      return run;
    },
  };
}
