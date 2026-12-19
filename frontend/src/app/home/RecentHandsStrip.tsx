// H-01 RecentHandsStrip (ui-spec H-01, M3A-09): the three newest stored hands and "See all" -> /history. While they are
// read, three skeleton rows (the mode cards above are already there); with no hand at all the strip is not drawn — the
// empty state is V-01's. Rows open V-02 like the history list (HandListItem without the star).
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { HandListItem as HandListItemData } from '@/storage';
import { HandListItem } from '../history/HandListItem';
import { useT } from '../i18n/useT';
import { useServices } from '../shell/ServicesProvider';
import { Skeleton } from '../ui/Skeleton';

export function RecentHandsStrip() {
  const t = useT();
  const { services } = useServices();
  const [items, setItems] = useState<HandListItemData[] | null>(null);
  useEffect(() => {
    let live = true;
    services.storage.hands.list({ limit: 3 }).then(
      (page) => live && setItems(page.items),
      () => live && setItems([]),
    );
    return () => {
      live = false;
    };
  }, [services]);
  if (items !== null && items.length === 0) return null;
  const now = new Date();
  return (
    <section aria-labelledby="H-01-recent" className="flex flex-col gap-2" data-testid="H-01.recent">
      <div className="flex items-center justify-between gap-2">
        <h2 id="H-01-recent" className="text-body font-semibold">
          {t('home.recent')}
        </h2>
        <Link to="/history" className="inline-flex min-h-11 items-center px-1 text-small text-info underline" data-testid="H-01.seeAll">
          {t('home.seeAll')}
        </Link>
      </div>
      {items === null ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {[0, 1, 2].map((k) => (
            <Skeleton key={k} className="h-14 w-full" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((h, k) => (
            <li key={h.id}>
              <HandListItem item={h} now={now} testId={`H-01.recentRow${k}`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
