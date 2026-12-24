// Mute button for every screen that plays music: the TopBar, the table and arena HUDs, the setup cards and the shared
// replay's header. While it is mounted the screen may play music (music.ts), so removing it also silences the screen.
// It mutes music and effects together and keeps both volumes. The name stays "Mute sound"; aria-pressed and the crossed
// speaker carry the state.
import { useEffect } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useT } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { IconButton } from '../ui/IconButton';
import { enterMusicScreen } from './music';

export function SoundButton({ testId }: { testId?: string }) {
  const t = useT();
  const { prefs, update } = usePreferences();
  useEffect(() => enterMusicScreen(), []);
  return (
    <IconButton
      label={t('sound.mute')}
      aria-pressed={prefs.muted}
      icon={prefs.muted ? <VolumeX width={20} height={20} /> : <Volume2 width={20} height={20} />}
      onClick={() => update({ muted: !prefs.muted })}
      data-testid={testId}
    />
  );
}
