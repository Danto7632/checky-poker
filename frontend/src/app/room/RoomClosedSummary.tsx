// R-07 room closed (ui-spec-entry R-07, US15 AC3/AC5, FS-HL-3/4, FS-CLOSE-1). A single-task screen from
// ClientSnapshot.closed (RoomSummary) alone — no loading, everything is already here: title per reason, the info
// banner when a hand was cancelled, the seat table (seat · player, bots with their badge · final chips, tabular),
// hands played, the G-2 footnote, then "Same settings, new room" (primary), Practice alone and Home.
// No gain/loss or settlement column (G-6, N19): only finalStack. worker_fatal is the only error title (a Worker that
// died); E-ENG-INVARIANT never closes a room (MA-R1-06).
// "Same settings, new room" hands the caller closed.settings; bots do not follow (SS12 rule 6), and the caller
// disposes the old client first.
// Bot badges: RoomSummary.seats says only kind 'bot' (no engine or provider — the contract stays as is, lead R2-L5), so
// the badge reads the BotInfo of the same seat in the last view this client holds, when that seat's occupant is a bot
// with the same name (a bot swapped in later must not lend its badge). Not found (no view yet, a different bot, a
// crash before any view): the plain default badge, "House".
import type { BotInfo, PlayerView, RoomSummary } from '@checky/engine/protocol';
import { BotBadge } from '../bots/BotBadge';
import { useI18n, type MessageKey } from '../i18n/useT';
import { formatChips } from '../table/format';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';

const TITLE: Record<RoomSummary['reason'], MessageKey> = {
  host_lost: 'closed.title.host_lost',
  host_closed: 'closed.title.host_closed',
  host_closed_now: 'closed.title.host_closed_now',
  worker_fatal: 'closed.title.worker_fatal',
};

export interface RoomClosedSummaryProps {
  summary: RoomSummary;
  /** The client's last view (ClientSnapshot.view — the session keeps it after H.CLOSED); null when there is none. */
  lastView: PlayerView | null;
  onNewRoom: () => void;
  onPractice: () => void;
  onHome: () => void;
}

/** The BotInfo of `seat` in the last view if the same bot (kind and name) still sat there, else null. */
export function summaryBot(lastView: PlayerView | null, seat: number, name: string): BotInfo | null {
  const occ = lastView?.seats.find((s) => s.seat === seat)?.occupant ?? null;
  return occ !== null && occ.kind === 'bot' && occ.name === name ? occ.bot : null;
}

export function RoomClosedSummary({ summary, lastView, onNewRoom, onPractice, onHome }: RoomClosedSummaryProps) {
  const { t, lang } = useI18n();
  return (
    <main className="flex min-h-(--app-h) justify-center bg-background px-4 py-10" data-testid="R-07.screen">
      <section className="flex w-full max-w-gate flex-col gap-6">
        <h1 tabIndex={-1} className="font-display text-h2 font-bold" data-testid="R-07.title">
          {t(TITLE[summary.reason])}
        </h1>
        {summary.voidedHandId !== null ? (
          <Banner tone="info" testId="R-07.voided">
            {t('closed.voided')}
          </Banner>
        ) : null}
        <table className="num w-full text-left text-body" data-testid="R-07.table">
          <thead className="text-small text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 font-medium">{t('closed.col.seat')}</th>
              <th scope="col" className="py-2 font-medium">{t('closed.col.player')}</th>
              <th scope="col" className="py-2 text-right font-medium">{t('closed.col.chips')}</th>
            </tr>
          </thead>
          <tbody>
            {summary.seats.map((s) => {
              const bot = s.kind === 'bot' ? summaryBot(lastView, s.seat, s.name) : null;
              return (
                <tr key={s.seat} className="border-t border-border">
                  <td className="py-2">{s.seat + 1}</td>
                  <td className="py-2">
                    <span className="inline-flex items-center gap-2">
                      {s.name}
                      {s.kind === 'bot' ? <BotBadge engine={bot?.engine} provider={bot?.provider} /> : null}
                    </span>
                  </td>
                  <td className="py-2 text-right">{formatChips(s.finalStack, lang)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="text-body text-muted-foreground">{t('closed.hands', { n: new Intl.NumberFormat(lang).format(summary.handsPlayed) })}</p>
        <p className="text-small text-muted-foreground">{t('closed.noCash')}</p>
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <Button variant="primary" onClick={onNewRoom} data-testid="R-07.newRoom">
            {t('closed.newRoom')}
          </Button>
          <Button onClick={onPractice} data-testid="R-07.practice">
            {t('fail.practice')}
          </Button>
          <Button variant="link" onClick={onHome} data-testid="R-07.home">
            {t('closed.home')}
          </Button>
        </div>
      </section>
    </main>
  );
}
