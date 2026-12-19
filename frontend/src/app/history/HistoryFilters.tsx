// V-01 filter chips (ui-spec V-01): All · Practice · Friends · Bots only · Shared with me · Favorites, one row that
// scrolls sideways when it does not fit. Single choice, so a radio group (Radix RadioGroup: arrow keys move and
// select, one tab stop). "Bots only" is left out when the arena is off (w5-r3-design-pre §7.5 — a filter that can only
// ever be empty is a dead entry point, R0-L3). Each filter maps to one hands.list query (filterQuery).
import * as RadioGroup from '@radix-ui/react-radio-group';
import { flags } from '@/config';
import type { HandListOptions } from '@/storage';
import { useT, type MessageKey } from '../i18n/useT';

export type HistoryFilter = 'all' | 'practice' | 'friend' | 'arena' | 'shared' | 'fav';

const ORDER: readonly HistoryFilter[] = ['all', 'practice', 'friend', 'arena', 'shared', 'fav'];
const LABEL: Record<HistoryFilter, MessageKey> = {
  all: 'history.filter.all',
  practice: 'history.filter.practice',
  friend: 'history.filter.friend',
  arena: 'history.filter.arena',
  shared: 'history.filter.shared',
  fav: 'history.filter.fav',
};

/** The query of a filter (story developer_context): All {} · a mode · Favorites {favorite: true}. */
export function filterQuery(f: HistoryFilter): Pick<HandListOptions, 'mode' | 'favorite'> {
  if (f === 'all') return {};
  if (f === 'fav') return { favorite: true };
  return { mode: f };
}

export function HistoryFilters({ value, onChange }: { value: HistoryFilter; onChange: (f: HistoryFilter) => void }) {
  const t = useT();
  const shown = ORDER.filter((f) => f !== 'arena' || flags.FEATURE_ARENA);
  return (
    <RadioGroup.Root
      aria-label={t('history.title')}
      value={value}
      onValueChange={(v) => {
        const f = shown.find((x) => x === v);
        if (f !== undefined) onChange(f);
      }}
      orientation="horizontal"
      loop
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      data-testid="V-01.filters"
    >
      {shown.map((f) => (
        <RadioGroup.Item
          key={f}
          value={f}
          className="min-h-11 shrink-0 rounded-pill border border-border-strong px-4 text-small whitespace-nowrap text-muted-foreground transition-colors motion-transition hover:text-foreground data-[state=checked]:border-foreground data-[state=checked]:bg-ink-700 data-[state=checked]:text-foreground"
          data-testid={`V-01.filter${f.charAt(0).toUpperCase()}${f.slice(1)}`}
        >
          {t(LABEL[f])}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
