// SH-03 link errors (ui-spec SH-03, US41, SS26 rule 2): what decodeShare reported, with two ways out — home and practice
// (every failure screen has at least two exits). Nothing is saved, nothing is fetched, nobody is redirected (US41 AC1):
//   E-SHR-CORRUPT      damaged link, or a fragment that is not a Checky Poker hand link (the decoder sends both here)
//   E-SHR-NEWER        made by a newer version -> reload to update
//   E-SHR-UNSUPPORTED  this browser lacks DecompressionStream('deflate-raw') -> update or another browser (D-43-2)
// The titles are the canonical err.E-SHR-* strings (ui-spec linkErr.*.title holds the same text).
import { Link } from 'react-router';
import { useI18n, type MessageKey } from '../i18n/useT';
import { ErrorState } from '../ui/ErrorState';

export type LinkErrorCode = 'E-SHR-CORRUPT' | 'E-SHR-NEWER' | 'E-SHR-UNSUPPORTED';

const BODY: Record<LinkErrorCode, MessageKey> = {
  'E-SHR-CORRUPT': 'linkErr.corrupt.body',
  'E-SHR-NEWER': 'linkErr.newer.body',
  'E-SHR-UNSUPPORTED': 'linkErr.unsupported.body',
};
const ID: Record<LinkErrorCode, string> = { 'E-SHR-CORRUPT': 'corrupt', 'E-SHR-NEWER': 'newer', 'E-SHR-UNSUPPORTED': 'unsupported' };

const PRIMARY = 'inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-body font-semibold text-primary-foreground';
const SECONDARY = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border-strong bg-input px-4 text-body font-semibold text-foreground';

export function LinkErrorScreen({ code }: { code: LinkErrorCode }) {
  const { t, td } = useI18n();
  return (
    <ErrorState
      testId={`SH-03.${ID[code]}`}
      title={td(`err.${code}`)}
      body={t(BODY[code])}
      actions={
        <>
          <Link to="/app" className={PRIMARY} data-testid="SH-03.home">
            {t('notFound.cta')}
          </Link>
          <Link to="/practice" className={SECONDARY} data-testid="SH-03.practice">
            {t('replay.end.practice')}
          </Link>
        </>
      }
    />
  );
}
