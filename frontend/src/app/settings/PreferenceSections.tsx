// S-01 #sound and #table: the preferences that take effect at once and are saved without a button (shell/preferences).
//   #sound  Mute sound (the same switch as the header's button) and two volumes. The sliders are native range inputs:
//           arrow keys, Page Up/Down, Home and End work without code. Letting go of the effects slider plays a card
//           sound, because that volume cannot be judged otherwise; the music is already playing.
//   #table  the unit of chip amounts (table/chips), also on the table HUD and the U key.
import { useId } from 'react';
import { playEffect } from '../audio/sounds';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { Segmented } from '../ui/Segmented';
import { Toggle } from '../ui/Toggle';

function VolumeSlider({ label, value, onChange, onDone, testId }: { label: string; value: number; onChange: (v: number) => void; onDone?: () => void; testId: string }) {
  const { lang } = useI18n();
  const id = useId();
  const shown = new Intl.NumberFormat(lang, { style: 'percent' }).format(value / 100);
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-body text-foreground">
          {label}
        </label>
        <span aria-hidden="true" className="num text-small text-muted-foreground" data-testid={`${testId}Value`}>
          {shown}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        aria-valuetext={shown}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onDone}
        onKeyUp={onDone}
        className="h-11 w-full cursor-pointer accent-foreground"
        data-testid={testId}
      />
    </div>
  );
}

export function SoundSection() {
  const { t } = useI18n();
  const { prefs, update } = usePreferences();
  return (
    <section id="sound" aria-labelledby="settings-sound" className="flex flex-col gap-4 rounded-lg bg-surface p-5">
      <h2 id="settings-sound" className="text-title-sm font-semibold">
        {t('sound.title')}
      </h2>
      <Toggle label={t('sound.mute')} checked={prefs.muted} onCheckedChange={(muted) => update({ muted })} testId="S-01.mute" />
      <VolumeSlider label={t('sound.music')} value={prefs.musicVolume} onChange={(musicVolume) => update({ musicVolume })} testId="S-01.musicVolume" />
      <VolumeSlider label={t('sound.effects')} value={prefs.effectsVolume} onChange={(effectsVolume) => update({ effectsVolume })} onDone={() => playEffect('deal')} testId="S-01.effectsVolume" />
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
