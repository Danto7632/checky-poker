// Sound button for every screen that plays music: the TopBar, the table and arena HUDs, the setup cards and the shared
// replay's header. While it is mounted the screen may play music (music.ts), so removing it also silences the screen.
// It opens mute and the two volumes (SoundControls); at a table the mute key does the first without opening it. The
// crossed speaker and the name ("Sound, muted") carry the state.
import { useCallback, useEffect } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useT } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { IconButton } from '../ui/IconButton';
import { Popover } from '../ui/Popover';
import { enterMusicScreen } from './music';
import { SoundControls } from './SoundControls';

export function SoundButton({ testId }: { testId?: string }) {
  const t = useT();
  const { muted } = usePreferences().prefs;
  useEffect(() => enterMusicScreen(), []);
  return (
    <Popover
      label={t('sound.title')}
      trigger={
        <IconButton
          label={t(muted ? 'sound.titleMuted' : 'sound.title')}
          icon={muted ? <VolumeX width={20} height={20} /> : <Volume2 width={20} height={20} />}
          data-testid={testId}
        />
      }
    >
      <div className="flex w-60 flex-col gap-2">
        <SoundControls screen={testId?.split('.')[0]} />
      </div>
    </Popover>
  );
}

/** Mutes and unmutes everything (the table's mute key). */
export function useToggleMute(): () => void {
  const { prefs, update } = usePreferences();
  const next = !prefs.muted;
  return useCallback(() => update({ muted: next }), [update, next]);
}
