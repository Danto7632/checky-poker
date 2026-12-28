// R-05 admission rejected (ui-spec-entry R-05, FS-JOIN-5, FS-REC-3, SS5-AC1). Title + body + buttons per variant
// (room/reject-variant.ts); nothing private is drawn — no host name, no seat list. Variants and exits:
//   full, locked      Try again · Practice alone
//   kicked            Open a room · Practice alone
//   version           Reload · Practice alone
//   other_tab         Use this tab · Close
//   other_tab_host    Home · Practice alone     (no "Use this tab": the host's own tab is rejected again, PH-03)
// "Practice alone" on version and other_tab_host follows exceptions.md section 0 (every screen error has two or more
// exits) and the R-04 / R-05 pair "primary + Practice alone" — confirmed in w5-r1-design-pre 9.7.
// Close tries window.close(); a tab the script did not open usually stays, and then the caller goes home (/app).
// The body of "full" has no seat count: H.REJECT carries only the code (err.E-JOIN-FULL.body, confirmed in 9.7).
import type { ReactNode } from 'react';
import { useT, type MessageKey } from '../i18n/useT';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';
import type { RejectVariant } from './reject-variant';

export interface RejectActions {
  retry: () => void;
  useHere: () => void;
  openRoom: () => void;
  practice: () => void;
  home: () => void;
  reload: () => void;
  close: () => void;
}

const COPY: Record<RejectVariant, [MessageKey, MessageKey]> = {
  full: ['err.E-JOIN-FULL', 'err.E-JOIN-FULL.body'],
  locked: ['err.E-JOIN-LOCKED', 'err.E-JOIN-LOCKED.body'],
  kicked: ['err.E-JOIN-KICKED', 'err.E-JOIN-KICKED.body'],
  version: ['err.E-JOIN-VERSION', 'err.E-JOIN-VERSION.body'],
  other_tab: ['err.E-JOIN-OTHER-TAB', 'err.E-JOIN-OTHER-TAB.body'],
  other_tab_host: ['reject.hostTab.title', 'reject.hostTab.body'],
};

/** data-testid element names are lowerCamel (E2E selector convention). */
const TEST_ID: Record<RejectVariant, string> = { full: 'full', locked: 'locked', kicked: 'kicked', version: 'version', other_tab: 'otherTab', other_tab_host: 'otherTabHost' };

export function JoinRejected({ variant, actions }: { variant: RejectVariant; actions: RejectActions }) {
  const t = useT();
  const primary = (label: MessageKey, onClick: () => void, id: string) => (
    <Button key={id} variant="primary" onClick={onClick} data-testid={`R-05.${id}`}>
      {t(label)}
    </Button>
  );
  const secondary = (label: MessageKey, onClick: () => void, id: string) => (
    <Button key={id} onClick={onClick} data-testid={`R-05.${id}`}>
      {t(label)}
    </Button>
  );
  const practice = secondary('fail.practice', actions.practice, 'practice');
  const buttons: Record<RejectVariant, ReactNode> = {
    full: [primary('fail.retry', actions.retry, 'retry'), practice],
    locked: [primary('fail.retry', actions.retry, 'retry'), practice],
    kicked: [primary('reject.openRoom', actions.openRoom, 'openRoom'), practice],
    version: [primary('reject.reload', actions.reload, 'reload'), practice],
    other_tab: [primary('reject.useHere', actions.useHere, 'useHere'), secondary('common.close', actions.close, 'close')],
    other_tab_host: [primary('closed.home', actions.home, 'home'), practice],
  };
  const [title, body] = COPY[variant];
  return (
    <main className="min-h-(--app-h) bg-background">
      <ErrorState testId={`R-05.${TEST_ID[variant]}`} title={t(title)} body={t(body)} actions={<>{buttons[variant]}</>} />
    </main>
  );
}
