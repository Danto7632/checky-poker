// The key of each table shortcut, with a button to change it (Settings #shortcuts and the table menu). Press the
// button, then the new key: a letter, number or symbol. A key another action uses is swapped with it, so no action is
// ever left without a key and none shares one. Esc, Tab, a second press or leaving the button cancels.
//
// The key is read on window in the capture phase, before anything else sees it: Radix closes a sheet on Esc from a
// capture listener on document, and there Esc means "keep the old key" while a row waits.
import { useEffect, useId, useState } from 'react';
import { clsx } from 'clsx';
import { isShortcutKey, type ShortcutAction } from '@/storage';
import { useI18n, type MessageKey } from '../i18n/useT';
import { DEFAULT_PREFERENCES, usePreferences } from '../shell/preferences';
import { Button } from '../ui/Button';
import { keyLabel, pressedKey } from './useShortcuts';

const DEFAULT_KEYS = DEFAULT_PREFERENCES.shortcutKeys;
export const SHORTCUT_ACTIONS = Object.keys(DEFAULT_KEYS) as ShortcutAction[];
export const SHORTCUT_NAME: Record<ShortcutAction, MessageKey> = {
  fold: 'table.fold',
  call: 'shortcut.call',
  raise: 'shortcut.raise',
  unit: 'shortcut.unit',
  pause: 'shortcut.pause',
  mute: 'sound.mute',
  thoughts: 'shortcut.thoughts',
};

export function ShortcutEditor({ screen }: { screen: 'S-01' | 'T-05' }) {
  const { t } = useI18n();
  const id = useId();
  const { prefs, update } = usePreferences();
  const keys = prefs.shortcutKeys;
  const [waiting, setWaiting] = useState<ShortcutAction | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (waiting === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return setWaiting(null); // and let the focus move on
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') return setWaiting(null);
      const key = pressedKey(e);
      if (!isShortcutKey(key)) return setStatus(t('shortcuts.only'));
      const old = keys[waiting];
      const other = SHORTCUT_ACTIONS.find((a) => a !== waiting && keys[a] === key);
      update({ shortcutKeys: { ...keys, ...(other === undefined ? {} : { [other]: old }), [waiting]: key } });
      const names = { action: t(SHORTCUT_NAME[waiting]), key: keyLabel(key) };
      setStatus(other === undefined ? t('shortcuts.set', names) : t('shortcuts.swapped', { ...names, other: t(SHORTCUT_NAME[other]), old: keyLabel(old) }));
      setWaiting(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [waiting, keys, update, t]);

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1">
        {SHORTCUT_ACTIONS.map((action) => {
          const on = waiting === action;
          return (
            <li key={action} className="flex min-h-11 items-center justify-between gap-4">
              <span id={`${id}-${action}`} className="text-body">
                {t(SHORTCUT_NAME[action])}
              </span>
              <button
                type="button"
                id={`${id}-${action}-key`}
                aria-labelledby={`${id}-${action} ${id}-${action}-key`}
                onClick={(e) => {
                  e.currentTarget.focus(); // Safari does not focus a clicked button, and leaving it is what cancels
                  setStatus('');
                  setWaiting(on ? null : action);
                }}
                onBlur={() => setWaiting(null)}
                className={clsx(
                  'press min-h-11 min-w-11 shrink-0 rounded-md border bg-input px-3 text-small font-semibold hover:bg-ink-700',
                  on ? 'border-foreground' : 'border-border-strong font-mono',
                )}
                data-testid={`${screen}.key${action.charAt(0).toUpperCase()}${action.slice(1)}`}
              >
                {on ? t('shortcuts.press') : keyLabel(keys[action])}
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className="min-h-5 text-small text-muted-foreground" data-testid={`${screen}.keyStatus`}>
        {status}
      </p>
      <Button
        size="sm"
        className="self-start"
        disabled={SHORTCUT_ACTIONS.every((a) => keys[a] === DEFAULT_KEYS[a])}
        onClick={() => {
          update({ shortcutKeys: DEFAULT_KEYS });
          setStatus(t('shortcuts.resetDone'));
        }}
        data-testid={`${screen}.keyReset`}
      >
        {t('shortcuts.reset')}
      </Button>
    </div>
  );
}
