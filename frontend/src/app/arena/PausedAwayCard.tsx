// PausedAwayCard (components.md 8, ui-spec A-02 pause table): the arena stopped because this tab was hidden (the
// session paused it — W.VISIBILITY is session's job; the app only remembers that it was hidden while running).
// On the felt's centre (the table's `overlay` slot): --ink-850 card, 360 wide — "Paused while you were away", why it
// matters ("No new AI calls are made while this tab is hidden.") and Resume (primary). It does not resume by itself
// when the tab is shown again. The sentence is read once when the user comes back (`announce`), not while hidden.
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';

export function PausedAwayCard({ onResume, announce }: { onResume: () => void; announce: boolean }) {
  const t = useT();
  return (
    <section aria-labelledby="A-02-away" className="motion-fade-in-base flex w-90 max-w-full flex-col gap-3 rounded-lg bg-raised p-5 shadow-e2" data-testid="A-02.pausedAway">
      <h2 id="A-02-away" className="text-title-sm font-semibold">
        {t('arena.pausedAway')}
      </h2>
      <p className="text-body text-muted-foreground">{t('arena.pausedAway.body')}</p>
      <Button variant="primary" onClick={onResume} data-testid="A-02.awayResume">
        {t('table.resume')}
      </Button>
      <p role="status" className="sr-only">
        {announce ? t('arena.pausedAway') : null}
      </p>
    </section>
  );
}
