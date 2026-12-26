// Taking and leaving a seat in a friend room (ux37 rules 1-3). Everybody comes in watching; an empty seat is a
// "Sit here" button (SeatEmpty) that calls `sitAt`:
//   game not started (no hand yet, handsPlayed 0)  -> takeSeat(seat, 'now') at once
//   game running                                    -> the T-08 sheet: "Play from the next hand" / "Wait for my big blind"
// A refused seat (taken a moment ago, seats closed) is a toast; the next snapshot shows the truth.
// `standUp` asks first when it costs something: a hand I am still in folds, and in a running tournament standing up
// ends my tournament. Otherwise it stands up at once. `line` is the plain "You're watching" sentence for the banners.
import { useCallback, useState, type ReactNode } from 'react';
import type { PlayerView, SeatEntry, SeatIndex } from '@checky/engine/protocol';
import type { TableClient } from '@/session';
import { useT } from '../i18n/useT';
import { inLiveHand } from '../table/format';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { showToast } from '../ui/Toast';

export interface SeatChoice {
  sitAt(seat: SeatIndex): void;
  standUp(): void;
  layers: ReactNode;
  line: ReactNode;
}

/** A game runs once a hand was dealt; before that a seat is taken without a question (rule 2). */
export function gameStarted(view: PlayerView): boolean {
  return view.hand !== null || view.room.handsPlayed > 0;
}

/** Standing up costs something: a hand I am still in folds, or a running tournament ends for me. */
export function standUpCost(view: PlayerView): 'none' | 'fold' | 'tournament' {
  if (view.room.tournament?.running === true) return 'tournament';
  // Waiting for a hand (next hand / big blind) is never dealt in, whatever the last hand left on the seat.
  if (view.me.status === 'WAITING_NEXT' || view.me.status === 'WAITING_BB') return 'none';
  return inLiveHand(view) ? 'fold' : 'none';
}

export function useSeatChoice(client: TableClient, view: PlayerView | null): SeatChoice {
  const t = useT();
  const [ask, setAsk] = useState<SeatIndex | null>(null);
  const [standAsk, setStandAsk] = useState(false);
  const take = useCallback(
    (seat: SeatIndex, entry: SeatEntry) => {
      setAsk(null);
      void client.takeSeat(seat, entry).then(
        (ack) => {
          if (!ack.ok) showToast(t('sit.refused'));
        },
        () => showToast(t('sit.refused')),
      );
    },
    [client, t],
  );
  const sitAt = useCallback(
    (seat: SeatIndex) => {
      const v = client.getSnapshot().view;
      if (v === null) return;
      if (gameStarted(v)) setAsk(seat);
      else take(seat, 'now');
    },
    [client, take],
  );
  const standUp = useCallback(() => {
    const v = client.getSnapshot().view;
    if (v === null) return;
    if (standUpCost(v) === 'none') client.standUp();
    else setStandAsk(true);
  }, [client]);

  const cost = view === null ? 'none' : standUpCost(view);
  const watching = view !== null && view.me.seat === null;
  const line = watching ? (
    <p className="rounded-md bg-raised px-3 py-2 text-small text-foreground" role="status" data-testid="T-01.watching">
      {t(view.room.seatsOpen === true && view.seats.some((s) => s.occupant === null) ? 'watch.line' : 'watch.lineClosed')}
    </p>
  ) : null;
  const layers = (
    <>
      <Sheet open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} title={t('sit.title')} closeLabel={t('common.close')} testId="T-08.sheet" variant="modal">
        <div className="flex flex-col gap-3">
          <Button onClick={() => ask !== null && take(ask, 'now')} data-testid="T-08.now">
            {t('sit.now')}
          </Button>
          <Button variant="secondary" onClick={() => ask !== null && take(ask, 'next_bb')} data-testid="T-08.nextBb">
            {t('sit.nextBB')}
          </Button>
        </div>
      </Sheet>
      <Sheet open={standAsk} onOpenChange={setStandAsk} title={t('watch.standUpTitle')} closeLabel={t('common.close')} testId="T-05.standUpDialog" variant="modal">
        <div className="flex flex-col gap-3">
          <p className="text-body">{t(cost === 'tournament' ? 'watch.standUpTournament' : 'watch.standUpBody')}</p>
          <Button
            variant="danger"
            onClick={() => {
              setStandAsk(false);
              client.standUp();
            }}
            data-testid="T-05.standUpConfirm"
          >
            {t('watch.standUp')}
          </Button>
          <Button variant="secondary" onClick={() => setStandAsk(false)}>
            {t('watch.stay')}
          </Button>
        </div>
      </Sheet>
    </>
  );
  return { sitAt, standUp, layers, line };
}
