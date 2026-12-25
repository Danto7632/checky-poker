// S-01 #sound and #table: the preferences that take effect at once and are saved without a button (shell/preferences).
//   #sound      mute and two volumes (audio/SoundControls), also behind the sound button of the headers
//   #table      the unit of chip amounts (table/chips), also on the table HUD and a shortcut
//   #shortcuts  the table's keys (table/ShortcutEditor), also in the table menu
import { useId } from 'react';
import { SoundControls } from '../audio/SoundControls';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { ShortcutEditor } from '../table/ShortcutEditor';
import { Segmented } from '../ui/Segmented';
import { Toggle } from '../ui/Toggle';

export function SoundSection() {
  const { t } = useI18n();
  return (
    <section id="sound" aria-labelledby="settings-sound" className="flex flex-col gap-4 rounded-lg bg-surface p-5">
      <h2 id="settings-sound" className="text-title-sm font-semibold">
        {t('sound.title')}
      </h2>
      <SoundControls screen="S-01" />
    </section>
  );
}

export function TableSection() {
  const { t } = useI18n();
  const { prefs, update } = usePreferences();
  const noteId = useId();
  return (
    <section id="table" aria-labelledby="settings-table" className="flex flex-col gap-3 rounded-lg bg-surface p-5">
      <h2 id="settings-table" className="text-title-sm font-semibold">
        {t('settings.table')}
      </h2>
      <Segmented
        label={t('chips.unit')}
        options={[
          { value: 'chips', label: t('chips.unit.chips'), testId: 'S-01.unitChips' },
          { value: 'bb', label: t('chips.unit.bb'), testId: 'S-01.unitBb' },
        ]}
        value={prefs.chipUnit}
        onChange={(chipUnit) => update({ chipUnit })}
        describedBy={noteId}
      />
      <p id={noteId} className="text-small text-muted-foreground">
        {t('chips.unit.note')}
      </p>
    </section>
  );
}

export function ShortcutsSection() {
  const { t } = useI18n();
  const { prefs, update } = usePreferences();
  return (
    <section id="shortcuts" aria-labelledby="settings-shortcuts" className="flex flex-col gap-3 rounded-lg bg-surface p-5">
      <h2 id="settings-shortcuts" className="text-title-sm font-semibold">
        {t('menu.shortcuts')}
      </h2>
      <Toggle label={t('shortcuts.on')} description={t('shortcuts.note')} checked={prefs.shortcutsOn} onCheckedChange={(shortcutsOn) => update({ shortcutsOn })} testId="S-01.shortcuts" />
      <ShortcutEditor screen="S-01" />
    </section>
  );
}
