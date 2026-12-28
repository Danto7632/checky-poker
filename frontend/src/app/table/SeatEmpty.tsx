// Empty seat (components.md 3.4). Participant and practice: dashed circle + "Open seat", not interactive. Friend-room
// host: the circle is a "+" button ("Add seat") opening the add-seat menu (T-04: House bot, and AI bot when the BYOK
// API is there — story 3-3). A guest never sees "+" (hidden, not disabled — US12 AC4 / US24 AC3); a full table has no
// empty seat, so no "+" (DV1). Layout B: 72 wide, like a compact seat (one place). Layout C: lying down, like a seat.
// ux37: while I only watch and the room's seats are open (`canSit`), the circle is a "Sit here" button
// (TableActions.sitAt — it asks "next hand / my big blind" once a game runs). A host without a seat gets both: the
// sit button and, under it, the small "+" for a bot.
import { Plus, UserPlus } from 'lucide-react';
import { AddSeatMenu } from '../bots/AddSeatMenu';
import { useT } from '../i18n/useT';
import { Popover } from '../ui/Popover';
import { useTableActions } from './TableActionsContext';

const CIRCLE = 'inline-flex size-(--avatar) min-h-11 min-w-11 items-center justify-center rounded-pill border border-dashed border-border-strong text-muted-foreground hover:text-foreground';

export function SeatEmpty({ seat, canSit = false, canAdd = true }: { seat: number; canSit?: boolean; canAdd?: boolean }) {
  const t = useT();
  const { role, addHouseBot, addAiBot, aiItem, sitAt } = useTableActions();
  const sit = canSit && sitAt !== undefined;
  // A running tournament takes nobody in, bots included (room.seatsOpen false).
  const add = role === 'host' && canAdd;
  const addMenu = (
    <Popover
      trigger={
        <button type="button" aria-label={t('seat.add')} className={sit ? 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-pill text-micro text-muted-foreground hover:text-foreground' : CIRCLE} data-testid={`T-01.addSeat${seat}`}>
          <Plus aria-hidden="true" width={sit ? 16 : 20} height={sit ? 16 : 20} />
          {sit ? <span>{t('seat.add')}</span> : null}
        </button>
      }
    >
      <AddSeatMenu onHouse={() => addHouseBot(seat)} ai={aiItem === null ? undefined : { hasKey: aiItem.hasKey, onPick: () => addAiBot(seat) }} />
    </Popover>
  );
  if (sit) {
    return (
      <div data-testid={`T-01.seatEmpty${seat}`} className="flex w-18 flex-col items-center gap-1 md:w-28 flat:w-auto flat:flex-row">
        <button type="button" onClick={() => sitAt(seat)} aria-label={`${t('seat.sitHere')} (${seat + 1})`} className={`${CIRCLE} border-primary text-primary`} data-testid={`T-01.sit${seat}`}>
          <UserPlus aria-hidden="true" width={20} height={20} />
        </button>
        <span className="text-micro font-semibold text-foreground">{t('seat.sitHere')}</span>
        {add ? addMenu : null}
      </div>
    );
  }
  return (
    <div data-testid={`T-01.seatEmpty${seat}`} className="flex w-18 flex-col items-center gap-1 md:w-28 flat:w-auto flat:flex-row">
      {add ? addMenu : <span aria-hidden="true" className="size-(--avatar) rounded-pill border border-dashed border-border-strong" />}
      <span className="text-micro text-muted-foreground">{t(add ? 'seat.add' : 'seat.open')}</span>
    </div>
  );
}
