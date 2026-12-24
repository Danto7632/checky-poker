// WinBanner: who won the hand, in the middle of the felt where the pot was — "Moss wins 5,920", "You win 5,920", "Moss
// and June split 5,920" — with the winning hand under it. It pops in once the chips have reached the winner (theme.css
// .motion-win). Hidden from assistive tech: HandResult and the announcer say the same.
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

export function WinBanner({ names, mine, amount, rank, small }: WinBannerProps) {
  const t = useT();
  const n = useChipFormat().format(amount);
  const title = mine ? t('result.youWin', { n }) : names.length > 1 ? t('result.splits', { names: names.join(t('common.listSep')), n }) : t('result.wins', { name: names[0] ?? '', n });
  return (
    <div aria-hidden="true" data-motion="scale" className={clsx('motion-win flex flex-col items-center text-center', small && 'px-9')} data-testid="T-01.win">
      <p className={clsx('num max-w-full truncate text-title-sm leading-tight font-bold text-foreground', !small && 'roomy:text-title')}>{title}</p>
      {rank !== null ? <p className={clsx('max-w-full truncate text-small leading-ui text-foreground', !small && 'roomy:text-body')}>{rank}</p> : null}
    </div>
  );
}
