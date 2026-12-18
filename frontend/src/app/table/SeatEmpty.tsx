// Empty seat (components.md 3.4). Participant and practice: dashed circle + "Open seat", not interactive. Friend-room
// host: the circle is a "+" button ("Add seat") opening the add-seat menu (T-04: House bot, and AI bot when the BYOK
// API is there — story 3-3). A guest never sees "+" (hidden, not disabled — US12 AC4 / US24 AC3); a full table has no
// empty seat, so no "+" (DV1). Layout B: 72 wide, like a compact seat (one place).
import { Plus } from 'lucide-react';
import { AddSeatMenu } from '../bots/AddSeatMenu';
import { useT } from '../i18n/useT';
import { Popover } from '../ui/Popover';
import { useTableActions } from './TableActionsContext';

export function SeatEmpty({ seat }: { seat: number }) {
  const t = useT();
  const { role, addHouseBot, addAiBot, aiItem } = useTableActions();
  return (
    <div data-testid={`T-01.seatEmpty${seat}`} className="flex w-18 flex-col items-center gap-1 md:w-28">
      {role === 'host' ? (
        <Popover
          trigger={
            <button type="button" aria-label={t('seat.add')} className="inline-flex size-(--avatar) min-h-11 min-w-11 items-center justify-center rounded-pill border border-dashed border-border-strong text-muted-foreground hover:text-foreground" data-testid={`T-01.addSeat${seat}`}>
              <Plus aria-hidden="true" width={20} height={20} />
            </button>
          }
        >
          <AddSeatMenu onHouse={() => addHouseBot(seat)} ai={aiItem === null ? undefined : { hasKey: aiItem.hasKey, onPick: () => addAiBot(seat) }} />
        </Popover>
      ) : (
        <span aria-hidden="true" className="size-(--avatar) rounded-pill border border-dashed border-border-strong" />
      )}
      <span className="text-micro text-muted-foreground">{t(role === 'host' ? 'seat.add' : 'seat.open')}</span>
    </div>
  );
}
