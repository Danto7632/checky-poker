// Chip amounts in the player's unit: whole chips ("2,400") or big blinds ("24 BB"). Every amount a player reads on the
// table, in a replay and in the history goes through useChipFormat, so one switch changes them all in one render.
// Amounts stay whole chips everywhere else; this is display only (format.ts chipFormatter does the arithmetic).
//
// The big blind comes from the nearest BigBlindProvider: the room's on a table, the record's own in a replay, review
// or history row. Without one, amounts stay in chips, because a conversion against a guessed blind would be wrong.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { IconButton } from '../ui/IconButton';
import { chipFormatter, type ChipFormat } from './format';
import { useAriaKey } from './useShortcuts';

const BigBlindContext = createContext<number | null>(null);

export function BigBlindProvider({ bigBlind, children }: { bigBlind: number | null; children: ReactNode }) {
  return <BigBlindContext.Provider value={bigBlind}>{children}</BigBlindContext.Provider>;
}

/**
 * `unit` is the unit in use: 'chips' while no big blind is known, even if the player chose BB. `own` is a big blind
 * the caller already holds (a history row's), in place of the provider's.
 */
export function useChipFormat(own?: number): ChipFormat {
  const { lang } = useI18n();
  const { chipUnit } = usePreferences().prefs;
  const provided = useContext(BigBlindContext);
  const bigBlind = own ?? provided;
  return useMemo(() => chipFormatter(chipUnit, bigBlind, lang), [chipUnit, bigBlind, lang]);
}

/** The big blind amounts are measured against here, or null where none is known. */
export function useBigBlind(): number | null {
  return useContext(BigBlindContext);
}

/** Switches between chips and BB for every screen (the HUD button and its shortcut). */
export function useToggleChipUnit(): () => void {
  const { prefs, update } = usePreferences();
  const next = prefs.chipUnit === 'bb' ? 'chips' : 'bb';
  return useCallback(() => update({ chipUnit: next }), [update, next]);
}

/** HUD toggle. The name is fixed and aria-pressed carries the state; the filled mark is the cue that is not colour. */
export function UnitButton({ testId }: { testId: string }) {
  const { t } = useI18n();
  const on = usePreferences().prefs.chipUnit === 'bb';
  return (
    <IconButton
      label={t('chips.showBb')}
      aria-pressed={on}
      aria-keyshortcuts={useAriaKey('unit')}
      onClick={useToggleChipUnit()}
      icon={<span className={clsx('rounded-xs border px-0.5 text-micro font-bold', on ? 'border-foreground bg-foreground text-background' : 'border-border-strong')}>BB</span>}
      data-testid={testId}
    />
  );
}
