// X-01 "screen did not load" (ui-spec-settings-landing X-01 load failure, lead review 3 O-6, AC-16). Not the boot text
// ("browser may be out of date") — the two real causes: the connection dropped before this screen was downloaded, or
// a deploy replaced the chunk this tab asks for. Only `navigator.onLine === false` can be told for sure, so:
//   online    loadFail.body (both causes) · Try again (primary) · Reload · Go home (ghost)
//   offline   loadFail.offline · Try again · Go home — no Reload: reloading offline lands on the browser's own error
//             page, with no way back into the app
// The body follows `online` / `offline` events. Try again shows loading while it re-imports (`onRetry` resolves or
// rejects). Icon --warn; no Details or code (nothing the user can act on). The title takes focus (ErrorState),
// and an alert region reads it once on entry. Words: no "offline", chunk, module or script (AC-14 copy rule).
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export function LoadFailScreen({ onRetry, onHome }: { onRetry: () => Promise<void>; onHome: () => void }) {
  const { t } = useI18n();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const retry = () => {
    setBusy(true);
    void onRetry().catch(() => setBusy(false));
  };
  return (
    <main className="min-h-(--app-h) bg-background">
      <div role="alert" className="sr-only">
        {t('loadFail.title')}
      </div>
      <ErrorState
        testId="X-01.loadFail"
        tone="warn"
        title={t('loadFail.title')}
        body={t(online ? 'loadFail.body' : 'loadFail.offline')}
        actions={
          <>
            <Button variant="primary" onClick={retry} loading={busy} data-testid="X-01.loadRetry">
              {t('fail.retry')}
            </Button>
            {online ? (
              <Button onClick={() => window.location.reload()} data-testid="X-01.loadReload">
                {t('boot.reload')}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={onHome} data-testid="X-01.loadHome">
              {t('notFound.cta')}
            </Button>
          </>
        }
      />
    </main>
  );
}
