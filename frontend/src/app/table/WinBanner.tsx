// WinBanner: who won the hand, in the middle of the felt where the pot was — "Moss wins 5,920", "You win 5,920", "Moss
// and June split 5,920" — with the winning hand under it. One line each: long names are cut, never the amount, because a
// second line would reach the seat over the board; on a low felt the lines also stay clear of the plates beside them.
// It pops in once the chips have reached the winner (theme.css .motion-win). Hidden from assistive tech: HandResult and
// the announcer say the same.
import { clsx } from 'clsx';
import { useT } from '../i18n/useT';
import { useChipFormat } from './chips';

export interface WinBannerProps {
  names: readonly string[];
  /** I am the only winner. */
  mine: boolean;
  amount: number;
  rank: string | null;
  small: boolean;
}

/** Stands for the names while the sentence is translated, so they can be a box of their own. */
const NAMES = '{}';

export function WinBanner({ names, mine, amount, rank, small }: WinBannerProps) {
  const t = useT();
  const n = useChipFormat().format(amount);
  const title = mine ? t('result.youWin', { n }) : names.length > 1 ? t('result.splits', { names: NAMES, n }) : t('result.wins', { name: NAMES, n });
  const [before, after] = title.split(NAMES);
  return (
    <div aria-hidden="true" data-motion="scale" className={clsx('motion-win flex flex-col items-center text-center', small ? 'px-9' : 'roomy:px-5 high:px-0')} data-testid="T-01.win">
      <p className={clsx('num flex max-w-full text-title-sm leading-tight font-bold text-foreground', !small && 'roomy:text-title')}>
        {/* On the spans, not the <p>: tokens.css lets every paragraph wrap, and that beats a class on it. */}
        <span className="whitespace-pre">{before}</span>
        {after === undefined ? null : (
          <>
            <span className="truncate">{names.join(t('common.listSep'))}</span>
            <span className="whitespace-pre">{after}</span>
          </>
        )}
      </p>
      {rank !== null ? <p className={clsx('max-w-full truncate text-small leading-ui text-foreground', !small && 'roomy:text-body')}>{rank}</p> : null}
    </div>
  );
}
