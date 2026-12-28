// "N watching" chip in a friend room's HUD (ux37 item 11). It opens the list of names. When the room shows cards to
// watchers (settings.spectatorCards 'live' / 'after') the chip carries an eye mark and everybody at the table — seated
// people too — reads the plain sentence in the list and as the chip's accessible description: nobody plays without
// knowing the watchers may see their cards.
import clsx from 'clsx';
import { Eye } from 'lucide-react';
import type { SpectatorCards, WatcherView } from '@checky/engine/protocol';
import { useI18n } from '../i18n/useT';
import { Popover } from '../ui/Popover';

export function watchCardsKey(cards: SpectatorCards): 'watch.cardsLive' | 'watch.cardsAfter' | null {
  return cards === 'live' ? 'watch.cardsLive' : cards === 'after' ? 'watch.cardsAfter' : null;
}

export function WatchersChip({ list, cards }: { list: readonly WatcherView[]; cards: SpectatorCards }) {
  const { t, lang } = useI18n();
  const note = watchCardsKey(cards);
  const count = t('watch.count', { n: new Intl.NumberFormat(lang).format(list.length) });
  return (
    <Popover
      label={t('watch.listTitle')}
      trigger={
        <button
          type="button"
          aria-label={note === null ? count : `${count}. ${t(note)}`}
          // Nobody watching: a phone's header has no room to say so (the line on the table still says who may see cards).
          // Held sideways (layout C) that line is gone, so there the chip stays whenever watchers may see cards.
          className={clsx('num inline-flex min-h-11 shrink-0 items-center gap-1 rounded-pill border border-border px-2 text-small text-muted-foreground hover:text-foreground', list.length === 0 && 'max-md:hidden', list.length === 0 && note !== null && 'flat:inline-flex')}
          data-testid="T-01.watchers"
          data-cards={cards}
        >
          {note !== null ? <Eye aria-hidden="true" width={16} height={16} className="text-warn" /> : null}
          <span aria-hidden="true">{list.length}</span>
          <span className="sr-only md:not-sr-only">{t('watch.listTitle')}</span>
        </button>
      }
    >
      <div className="flex max-w-64 flex-col gap-2 p-1">
        {note !== null ? (
          <p className="text-small font-semibold text-foreground" data-testid="T-01.watchCardsList">
            {t(note)}
          </p>
        ) : null}
        {list.length === 0 ? (
          <p className="text-small text-muted-foreground">{t('watch.none')}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-small" data-testid="T-01.watcherList">
            {list.map((w, i) => (
              <li key={`${w.name}-${i}`} className="truncate">
                {w.name}
                {w.isHost ? ` · ${t('watch.hostTag')}` : ''}
                {w.isMe ? ` · ${t('watch.you')}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Popover>
  );
}
