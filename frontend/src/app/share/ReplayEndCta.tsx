// ReplayEndCta (components.md 8, ui-spec SH-02): the ways on after a shared hand — "Play with friends" (primary, H-01)
// · "Practice" · "Get an AI verdict" (only when Hero made a decision; shown with or without a key — D-43-8) · "Save to
// my history" (Could). Save puts the decoder's record as it is (D-43-7: id 'shared:…', mode 'shared', no number, the
// bots' metadata — the screen changes nothing); the same link saved twice is one row (same id). After saving the
// button reads "Saved to your history" and stays inert; a refused write says why in a toast (err.<code>) and the
// button stays available to try again.
import { Link } from 'react-router';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';

const PRIMARY = 'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-body font-semibold text-primary-foreground';
const SECONDARY = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border-strong bg-input px-4 text-body font-semibold text-foreground';

export interface ReplayEndCtaProps {
  onVerdict: (() => void) | null;
  saved: boolean;
  saving: boolean;
  onSave: () => void;
}

export function ReplayEndCta({ onVerdict, saved, saving, onSave }: ReplayEndCtaProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2 md:flex-row md:flex-wrap" data-testid="SH-02.endCta">
      <Link to="/app" className={PRIMARY} data-testid="SH-02.friends">
        {t('replay.end.friends')}
      </Link>
      <Link to="/practice" className={SECONDARY} data-testid="SH-02.practice">
        {t('replay.end.practice')}
      </Link>
      {onVerdict !== null ? (
        <Button onClick={onVerdict} data-testid="SH-02.verdictEnd">
          {t('replay.end.verdict')}
        </Button>
      ) : null}
      <Button variant="ghost" onClick={onSave} disabled={saved} loading={saving} data-testid="SH-02.save">
        {t(saved ? 'replay.end.saved' : 'replay.end.save')}
      </Button>
    </div>
  );
}
