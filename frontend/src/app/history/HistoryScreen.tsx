// V-01 my history (ui-spec V-01, FS-HIS-1·5, US31). Everything is read from this browser's storage (hands.list) —
// opening the list makes no network request, needs no key and has no lock (the old PRO gate is gone).
// Layout: title + "Saved in this browser only." + Export -> filter chips -> rows grouped by local day, newest first ->
// the next 50 when the end of the list scrolls into view (status.loadMore while it loads).
// States: first read -> 6 skeleton rows · nothing stored -> history.empty.* + "Practice a hand" · a filter with no
//   rows -> Favorites: history.emptyFav.*, other filters: history.emptyFilter.<filter> + "Show all hands" (the
//   filter name is never put into a sentence, D-43-6) · storage issue -> the banner above (F-JN-S1 rule in
//   StorageBanner) · a row -> V-02. The star changes that one row only, and rolls back if storage refuses.
// Export: hands the file left out (R3-L1 ②) -> a warn banner under the title block, above the filters; a refusal with
// a failure -> a critical banner with its sentence under the title block (useExport.tsx, w5-r4-design-pre §3.2) — the
// storage banner only carries storage.issue().
// A query result that arrives after the filter changed again is dropped (a request token), so a slow first page
// can never overwrite the chosen filter's rows.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { HandListItem as HandListItemData } from '@/storage';
import { StorageBanner } from '../home/StorageBanner';
import { useI18n } from '../i18n/useT';
import { downloadExport } from '../settings/export-download';
import { ExportFailed, ExportSkipped, useExport } from '../settings/useExport';
import { useServices } from '../shell/ServicesProvider';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Skeleton } from '../ui/Skeleton';
import { groupByDay } from './format';
import { HandListItem } from './HandListItem';
import { filterQuery, HistoryFilters, type HistoryFilter } from './HistoryFilters';

const PAGE = 50;
const EMPTY_FILTER = {
  practice: 'history.emptyFilter.practice',
  friend: 'history.emptyFilter.friend',
  arena: 'history.emptyFilter.arena',
  shared: 'history.emptyFilter.shared',
  fav: 'history.emptyFav.title',
} as const;

interface ListState {
  items: HandListItemData[];
  next: string | null;
  /** First page still loading. */
  loading: boolean;
  more: boolean;
}

export function HistoryScreen() {
  const { t, lang } = useI18n();
  const { services } = useServices();
  const hands = services.storage.hands;
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [list, setList] = useState<ListState>({ items: [], next: null, loading: true, more: false });
  const token = useRef(0);
  const now = new Date();

  const load = useCallback(
    (f: HistoryFilter, cursor: string | null) => {
      const mine = ++token.current;
      setList((l) => (cursor === null ? { items: [], next: null, loading: true, more: false } : { ...l, more: true }));
      hands.list({ ...filterQuery(f), limit: PAGE, ...(cursor !== null ? { cursor } : {}) }).then(
        (page) => {
          if (mine !== token.current) return;
          setList((l) => ({ items: cursor === null ? page.items : [...l.items, ...page.items], next: page.next, loading: false, more: false }));
        },
        // A refused read leaves what is shown; the storage banner says why.
        () => mine === token.current && setList((l) => ({ ...l, loading: false, more: false, next: null })),
      );
    },
    [hands],
  );
  useEffect(() => load(filter, null), [filter, load]);

  // The next page when the list end comes into view (scrolling or tabbing down the rows).
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (el === null || list.next === null || list.more || typeof IntersectionObserver !== 'function') return undefined;
    const next = list.next;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) load(filter, next);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [list.next, list.more, filter, load]);

  const setFavorite = (id: string, on: boolean) => {
    const flip = (v: boolean) => setList((l) => ({ ...l, items: l.items.map((h) => (h.id === id ? { ...h, favorite: v } : h)) }));
    flip(on);
    hands.setFavorite(id, on).catch(() => flip(!on));
  };
  const exp = useExport(() => downloadExport(() => services.storage.exportAll()));

  let body;
  if (list.loading) {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" data-testid="V-01.loading">
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <Skeleton key={k} className="h-14 w-full" />
        ))}
      </div>
    );
  } else if (list.items.length === 0 && filter === 'all') {
    body = (
      <EmptyState
        title={t('history.empty.title')}
        body={t('history.empty.body')}
        actions={
          <Link to="/practice" className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-body font-semibold text-primary-foreground" data-testid="V-01.emptyCta">
            {t('history.empty.cta')}
          </Link>
        }
      />
    );
  } else if (list.items.length === 0) {
    body = (
      <EmptyState
        title={t(EMPTY_FILTER[filter === 'all' ? 'fav' : filter])}
        body={filter === 'fav' ? t('history.emptyFav.body') : undefined}
        actions={
          <Button onClick={() => setFilter('all')} data-testid="V-01.showAll">
            {t('history.emptyFav.cta')}
          </Button>
        }
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-4" data-testid="V-01.list">
        {groupByDay(list.items, now, lang).map((g) => (
          <section key={g.key} className="flex flex-col gap-2">
            <h2 className="label-caps text-micro text-muted-foreground">{g.label}</h2>
            <ul className="flex flex-col gap-2">
              {g.items.map((h) => (
                <li key={h.id}>
                  {/* Test ids are unique per screen (testids.test): the row's place in the list; the hand id is data-hand-id. */}
                  <HandListItem item={h} now={now} onFavorite={(on) => setFavorite(h.id, on)} testId={`V-01.row${list.items.indexOf(h)}`} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        <div ref={sentinel} aria-hidden={!list.more} data-testid="V-01.end">
          {list.more ? <p role="status" className="text-small text-muted-foreground">{t('status.loadMore')}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <>
      <StorageBanner screen="V-01" />
      <div className="flex flex-col gap-1">
        <h1 tabIndex={-1} className="text-title font-semibold outline-none">
          {t('history.title')}
        </h1>
        <p className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
          {t('history.local')}
          <Button variant="link" size="sm" loading={exp.exporting} onClick={exp.start} data-testid="V-01.export">
            {t('history.export')}
          </Button>
        </p>
      </div>
      <ExportSkipped count={exp.skipped} testId="V-01.exportSkipped" />
      <ExportFailed failure={exp.failure} testId="V-01.exportErr" />
      <HistoryFilters value={filter} onChange={setFilter} />
      {body}
    </>
  );
}
