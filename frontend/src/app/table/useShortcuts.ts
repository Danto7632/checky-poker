// Single-key table shortcuts (patterns section 12, WCAG 2.1.4): ignored while typing in a field and while a sheet,
// popover or dialog is open. The player chooses the key of each action and can switch the whole set off
// (preferences shortcutKeys, shortcutsOn; ShortcutEditor in Settings and in the table menu).
//
// Why the modal rule lives here and not in each caller: Fold, Call and Pause send game actions that cannot be undone.
// Behind the Leave confirmation or the menu sheet the user has not chosen them (focus sits on "Stay"), and a screen
// reader in focus mode passes letter keys straight through (review M2). Every caller goes through this hook, so one
// guard covers them all, including dialogs later stories add. A held key counts once: a repeat could fold the next hand.
import { useEffect, useRef } from 'react';
import type { ShortcutAction } from '@/storage';
import { usePreferences } from '../shell/preferences';

// Radix renders Sheet and Dialog content with role="dialog" / "alertdialog"; aria-modal covers any other modal.
const MODAL = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]';

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * True while a sheet or dialog is in the document. This also covers key events from inside one: a modal traps
 * focus, so its events only exist while it is open.
 */
export function modalOpen(): boolean {
  return document.querySelector(MODAL) !== null;
}

/**
 * The key a press stands for: the character in lower case, or the name of a key without one ("Escape"). With a Korean
 * or Japanese input method on, the F key reports a Hangul letter or "Process"; the physical key says it was F.
 */
export function pressedKey(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (/^[ -~]$/.test(e.key)) return e.key.toLowerCase();
  const physical = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
  return physical === null ? e.key : (physical[1] ?? physical[2] ?? '').toLowerCase();
}

export function useShortcuts(enabled: boolean, map: Readonly<Record<string, () => void>>): void {
  // Keep the latest handlers without re-binding the listener on every render.
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || modalOpen()) return;
      const key = pressedKey(e);
      const handler = Object.hasOwn(ref.current, key) ? ref.current[key] : undefined;
      if (handler === undefined) return;
      e.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

/** The same for named actions, on the keys the player chose. */
export function useActionShortcuts(enabled: boolean, actions: Partial<Record<ShortcutAction, () => void>>): void {
  const { shortcutsOn, shortcutKeys } = usePreferences().prefs;
  const map: Record<string, () => void> = {};
  // B has always opened the bet sizer too. It keeps doing so until the player gives B or the bet another key.
  if (actions.raise !== undefined && shortcutKeys.raise === 'r') map.b = actions.raise;
  for (const [action, key] of Object.entries(shortcutKeys) as [ShortcutAction, string][]) {
    if (key === 'b') delete map.b;
    const run = actions[action];
    if (run !== undefined) map[key] = run;
  }
  useShortcuts(enabled && shortcutsOn, map);
}

export const keyLabel = (key: string): string => key.toUpperCase();

/** The key to show on a button, or null while shortcuts are off. */
export function useKeyHint(action: ShortcutAction): string | null {
  const { shortcutsOn, shortcutKeys } = usePreferences().prefs;
  return shortcutsOn ? keyLabel(shortcutKeys[action]) : null;
}

/** aria-keyshortcuts for a button whose action has a shortcut; "+" separates keys there, so it is spelled out. */
export function useAriaKey(action: ShortcutAction): string | undefined {
  const hint = useKeyHint(action);
  return hint === null ? undefined : hint === '+' ? 'Plus' : hint;
}
