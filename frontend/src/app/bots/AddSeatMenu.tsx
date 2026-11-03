// T-04 add a seat, house bot only (ui-spec T-04, US4 AC4, D-B11). The host's empty-seat "+" opens this menu (it lives
// inside that Popover); the
// R-02 "Add a bot while you wait" seats one directly. A house bot needs no sheet: style Balanced, named "House {n}"
// in the host's UI language once (bot names are data, like nicknames — not re-translated for other viewers). The
// AI bot item is 3-3's. A refused addBot (E-ROOM-SEATS-FULL: a waiting player reserved the seat — capacity_rule) is
// the caller's toast.
import type { BotSpec, PlayerView } from '@checky/engine/protocol';
import { useT } from '../i18n/useT';
import { PopoverClose } from '../ui/Popover';

/** The house bot for the next free "House n" name on this table. */
export function houseBotSpec(view: PlayerView, name: (n: number) => string): BotSpec {
  const taken = new Set(view.seats.map((s) => s.occupant?.name));
  let n = 1;
  while (taken.has(name(n))) n += 1;
  return { engine: 'rule', style: 'balanced', provider: null, model: null, label: name(n) };
}

export function AddSeatMenu({ onHouse }: { onHouse: () => void }) {
  const t = useT();
  return (
    <ul className="flex flex-col" data-testid="T-04.menu">
      <li>
        {/* Inside the "+" popover: choosing closes it. */}
        <PopoverClose asChild>
          <button type="button" onClick={onHouse} className="flex min-h-11 w-full flex-col items-start rounded-md px-3 py-2 text-left hover:bg-input" data-testid="T-04.house">
            <span className="text-body font-semibold text-foreground">{t('addSeat.house')}</span>
            <span className="text-small text-muted-foreground">{t('addSeat.house.sub')}</span>
          </button>
        </PopoverClose>
      </li>
    </ul>
  );
}
