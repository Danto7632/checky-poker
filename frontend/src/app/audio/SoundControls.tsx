// Mute and the two volumes: Settings #sound and the popover of the header's sound button show the same three controls.
// The sliders are native range inputs, so arrow keys, Page Up/Down, Home and End work without code. Letting go of the
// effects slider plays a card sound, because that volume cannot be judged otherwise; the music is already playing.
import { useId } from 'react';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { Toggle } from '../ui/Toggle';
import { playEffect } from './sounds';

function VolumeSlider({ label, value, onChange, onDone, testId }: { label: string; value: number; onChange: (v: number) => void; onDone?: () => void; testId: string | undefined }) {
  const { lang } = useI18n();
  const id = useId();
  const shown = new Intl.NumberFormat(lang, { style: 'percent' }).format(value / 100);
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-body text-foreground">
          {label}
        </label>
        <span aria-hidden="true" className="num text-small text-muted-foreground" data-testid={testId && `${testId}Value`}>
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

/** `screen`: the test ids' screen part ("S-01"). */
export function SoundControls({ screen }: { screen?: string | undefined }) {
  const { t } = useI18n();
  const { prefs, update } = usePreferences();
  const id = (name: string) => (screen === undefined ? undefined : `${screen}.${name}`);
  return (
    <>
      <Toggle label={t('sound.mute')} checked={prefs.muted} onCheckedChange={(muted) => update({ muted })} testId={id('mute')} />
      <VolumeSlider label={t('sound.music')} value={prefs.musicVolume} onChange={(musicVolume) => update({ musicVolume })} testId={id('musicVolume')} />
      <VolumeSlider label={t('sound.effects')} value={prefs.effectsVolume} onChange={(effectsVolume) => update({ effectsVolume })} onDone={() => playEffect('deal')} testId={id('effectsVolume')} />
    </>
  );
}
