// H-01 install row: a quiet bordered row near the bottom of home that offers the home screen app (shell/install.ts).
//   'prompt'  "Install" opens the browser's own install dialog with the saved event (Chrome / Edge).
//   'ios'     "How to add" opens H-02 (AddToHomeSheet): Safari's Share > Add to Home Screen steps.
//   'none'    not drawn (already installed, or this browser offers neither way).
// The event is spent by one prompt, so the row goes away on press; `onGone` lets H-01 put focus on its heading
// instead of leaving it on <body> (same rule as StillSeatedBanner). Nothing is stored: no "don't show again".
import { useId, useState } from 'react';
import { MonitorSmartphone, Smartphone } from 'lucide-react';
import { useT } from '../i18n/useT';
import { AddToHomeSheet } from '../shell/AddToHomeSheet';
import { useInstall } from '../shell/install';
import { Button } from '../ui/Button';

export function InstallRow({ onGone }: { onGone?: () => void }) {
  const t = useT();
  const { kind, prompt } = useInstall();
  const [howTo, setHowTo] = useState(false);
  const titleId = useId();
  if (kind === 'none') return null;
  const Icon = kind === 'ios' ? Smartphone : MonitorSmartphone;
  return (
    <section aria-labelledby={titleId} className="flex items-start gap-3 rounded-lg border border-border p-4" data-testid="H-01.install">
      <span aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground">
        <Icon width={24} height={24} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3 md:flex-row md:items-center md:gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id={titleId} className="text-body font-semibold">
            {t('install.title')}
          </h2>
          <p className="text-small text-muted-foreground">{t('install.body')}</p>
        </div>
        {kind === 'prompt' ? (
          <Button
            className="self-start md:shrink-0 md:self-auto"
            onClick={() => {
              // prompt() must start inside this click (user activation); the row unmounts right after.
              void prompt();
              onGone?.();
            }}
            data-testid="H-01.installCta"
          >
            {t('install.cta')}
          </Button>
        ) : (
          <Button className="self-start md:shrink-0 md:self-auto" onClick={() => setHowTo(true)} data-testid="H-01.installHowTo">
            {t('install.howTo')}
          </Button>
        )}
      </div>
      {kind === 'ios' ? <AddToHomeSheet open={howTo} onOpenChange={setHowTo} /> : null}
    </section>
  );
}
