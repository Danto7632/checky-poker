// Hand ranks (play comfort 9): a table-menu entry that opens a sheet with the nine hands, best first, each with five
// example cards (the shared PlayingCard, mini size) and one line of text. Opens over the menu, which stays open below.
import { useState } from 'react';
import type { Card } from '@checky/engine/protocol';
import { PlayingCard } from '../cards/PlayingCard';
import { useT, type MessageKey } from '../i18n/useT';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';

/** Best first. The key names the hand; `${key}.line` is its one-line text. */
export const HAND_RANKS: readonly { key: MessageKey; cards: readonly Card[] }[] = [
  { key: 'ranks.sf', cards: ['9h', '8h', '7h', '6h', '5h'] },
  { key: 'ranks.quads', cards: ['Qs', 'Qh', 'Qd', 'Qc', '4s'] },
  { key: 'ranks.fh', cards: ['Ks', 'Kh', 'Kd', '7c', '7s'] },
  { key: 'ranks.flush', cards: ['Ad', 'Jd', '8d', '6d', '2d'] },
  { key: 'ranks.straight', cards: ['Ts', '9d', '8c', '7h', '6s'] },
  { key: 'ranks.trips', cards: ['8s', '8h', '8d', 'Kc', '3s'] },
  { key: 'ranks.twoPair', cards: ['Js', 'Jd', '4c', '4h', 'As'] },
  { key: 'ranks.pair', cards: ['Th', 'Tc', 'Ks', '6d', '2c'] },
  { key: 'ranks.high', cards: ['Ah', 'Jc', '8s', '5d', '3h'] },
];

export function HandRanksSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('ranks.title')} closeLabel={t('common.close')} testId="T-13.sheet">
      <p className="text-small text-muted-foreground">{t('ranks.intro')}</p>
      <ol className="mt-3 flex flex-col gap-4">
        {HAND_RANKS.map(({ key, cards }, i) => (
          <li key={key} className="flex flex-col gap-1.5" data-testid="T-13.rank">
            <span className="text-body font-semibold">
              <span className="num text-muted-foreground">{i + 1}. </span>
              {t(key)}
            </span>
            <span className="flex gap-1">
              {cards.map((c) => (
                <PlayingCard key={c} card={c} size="mini" />
              ))}
            </span>
            <span className="text-small text-muted-foreground">{t(`${key}.line` as MessageKey)}</span>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

/** The menu row plus its sheet. */
export function HandRanksEntry() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" className="justify-start" onClick={() => setOpen(true)} data-testid="T-05.handRanks">
        {t('ranks.open')}
      </Button>
      <HandRanksSheet open={open} onOpenChange={setOpen} />
    </>
  );
}
