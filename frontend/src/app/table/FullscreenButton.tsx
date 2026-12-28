// The HUD's full-screen button on a phone held sideways (layout C, `flat`): there the browser's bars cost the most —
// a quarter of the height — and the HUD has the room for one more button. One tap hides them (ui/useFullscreen: the
// Fullscreen API on the whole page), the next brings them back; aria-pressed says which. Not drawn where the page
// cannot go full screen (iPhone Safari): the table menu's "Full screen" row explains the Home Screen app there, and
// has the same switch at every other size.
import { Maximize, Minimize } from 'lucide-react';
import { useT } from '../i18n/useT';
import { IconButton } from '../ui/IconButton';
import { useFullscreen } from '../ui/useFullscreen';
import { useFlat } from './useFlat';

export function FullscreenButton({ testId }: { testId: string }) {
  const t = useT();
  const flat = useFlat();
  const full = useFullscreen();
  if (!flat || !full.supported) return null;
  return (
    <IconButton
      label={t('big.fullscreen')}
      icon={full.on ? <Minimize width={20} height={20} /> : <Maximize width={20} height={20} />}
      aria-pressed={full.on}
      onClick={full.toggle}
      data-testid={testId}
    />
  );
}
