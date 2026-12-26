// HandListItem (components.md 8, ui-spec V-01): one stored hand as a row — the contract list item (api.storage.v1
// HandListItem, AF-11: imported as HandListItemData because it shares the component's name). Shows when (relative,
// the absolute time as tooltip), the mode tag, my position and two mini cards, my net (+/−, tabular, never a currency
// sign; in BB against that hand's own big blind), a small "Bots" mark when bots sat in, and the favourite star. The row opens V-02 (`/history#h=<id>`, not a
// secret — the id is local to this browser); the star is a separate button next to it so the two never nest.
import { Bot, Star } from 'lucide-react';
import { Link } from 'react-router';
import type { HandListItem as HandListItemData } from '@/storage';
import { PlayingCard } from '../cards/PlayingCard';
import { useI18n } from '../i18n/useT';
import { useChipFormat } from '../table/chips';
import { Badge } from '../ui/Badge';
import { IconButton } from '../ui/IconButton';
import { Tooltip } from '../ui/Tooltip';
import { absoluteTime, MODE_KEY, relativeTime } from './format';

export const reviewPath = (id: string): string => `/history#h=${encodeURIComponent(id)}`;

export interface HandListItemProps {
  item: HandListItemData;
  now: Date;
  /** Absent on H-01's strip (the star lives in the history list). */
  onFavorite?: ((on: boolean) => void) | undefined;
  testId: string;
}

export function HandListItem({ item, now, onFavorite, testId }: HandListItemProps) {
  const { t, lang } = useI18n();
  const chips = useChipFormat(item.bigBlind);
  const net = item.myNet;
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-surface pr-1" data-testid={testId} data-hand-id={item.id}>
      <Link to={reviewPath(item.id)} className="press-row flex min-h-14 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2">
        <Tooltip content={absoluteTime(item.playedAt, lang)}>
          <span className="num text-small text-muted-foreground">{relativeTime(item.playedAt, now, lang)}</span>
        </Tooltip>
        <Badge>{t(MODE_KEY[item.mode])}</Badge>
        {item.myPosition !== null ? <span className="num text-small text-muted-foreground">{item.myPosition}</span> : null}
        {item.myCards !== null ? (
          <span className="flex gap-1">
            <PlayingCard card={item.myCards[0]} size="mini" />
            <PlayingCard card={item.myCards[1]} size="mini" />
          </span>
        ) : null}
        {net !== null ? <span className={`num text-body font-semibold ${net > 0 ? 'text-good' : net < 0 ? 'text-critical' : 'text-muted-foreground'}`}>{chips.delta(net)}</span> : null}
        {item.botCount > 0 ? (
          <span className="inline-flex items-center gap-1 text-micro text-muted-foreground">
            <Bot aria-hidden="true" width={14} height={14} />
            {t('history.bots')}
          </span>
        ) : null}
      </Link>
      {onFavorite !== undefined ? (
        // The name says the action, so no aria-pressed (same rule as V-02's star, w5-r3-design-pre §12.1 ⑤).
        <IconButton
          label={t(item.favorite ? 'history.fav.remove' : 'history.fav.add')}
          icon={<Star className={item.favorite ? 'fill-current text-warn' : undefined} />}
          onClick={() => onFavorite(!item.favorite)}
          data-testid={`${testId}Fav`}
        />
      ) : null}
    </div>
  );
}
