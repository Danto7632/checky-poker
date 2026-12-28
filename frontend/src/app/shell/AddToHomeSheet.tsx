// H-02 "Add to Home Screen" (iPhone / iPad): Safari has no install event, so the app cannot open an install dialog
// itself; this sheet says where Safari's own command is. Opened from the H-01 install row ("How to add") and from the
// table menu's full-screen row (T-05), where it stacks over the menu like the hand-ranks sheet. Full screen on an
// iPhone exists only as the Home Screen app, hence the intro line.
// Steps as an ordered list with the number in the text (as HandRanks does): Safari drops list semantics from a list
// without markers, the visible "1." is read either way. The icons mirror Safari's buttons and are decorative.
import type { ReactNode } from 'react';
import { House, Share, SquarePlus } from 'lucide-react';
import { useT, type MessageKey } from '../i18n/useT';
import { Sheet } from '../ui/Sheet';

const STEPS: readonly { key: MessageKey; icon: ReactNode }[] = [
  { key: 'install.ios.step1', icon: <Share width={20} height={20} /> },
  { key: 'install.ios.step2', icon: <SquarePlus width={20} height={20} /> },
  { key: 'install.ios.step3', icon: <House width={20} height={20} /> },
];

export function AddToHomeSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('install.ios.title')} closeLabel={t('common.close')} testId="H-02.sheet">
      <p className="text-body text-muted-foreground">{t('install.ios.intro')}</p>
      <ol className="mt-4 flex flex-col gap-3" data-testid="H-02.steps">
        {STEPS.map(({ key, icon }, i) => (
          <li key={key} className="flex items-start gap-3 text-body">
            <span aria-hidden="true" className="mt-0.5 shrink-0 text-muted-foreground">
              {icon}
            </span>
            <span>
              <span className="num text-muted-foreground">{i + 1}. </span>
              {t(key)}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-small text-muted-foreground" data-testid="H-02.safari">
        {t('install.ios.safari')}
      </p>
    </Sheet>
  );
}
