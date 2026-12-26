// ActionTimeline (components.md 8): every logged action grouped by street — seat name, the action sentence with its
// amount (the log's `to`, the same reveal/format.decisionText the bot panel uses), blinds as "SB 50" / "BB 100" like
// the seat badges. The row of the frame on stage is highlighted (accent-soft, aria-current), the recording seat's
// decisions carry a dot, and pressing a row moves the replay there. Below 1024 it starts folded (ui-spec V-02 layout:
// native <details>, so open / close needs no script and works with every input).
import type { Street } from '@checky/engine/protocol';
import type { ActionLogEntry, HandRecordV1 } from '@checky/engine/record';
import { clsx } from 'clsx';
import { useT } from '../i18n/useT';
import { decisionText, streetLabel } from '../reveal/format';
import { useChipFormat } from '../table/chips';
import { useMinWidth } from '../ui/useMinWidth';
import { isBlind } from './record';

const STREETS: readonly Street[] = ['PREFLOP', 'FLOP', 'TURN', 'RIVER'];

/**
 * `title` is the summary line: a FIXED name (V-02 passes replay.timeline "All actions", w5-r3-design-pre §12.1 ②), so the
 * disclosure keeps one name while autoplay moves the frame; where the replay is, the progress bar says.
 */
export function ActionTimeline({ record, current, onSelect, title }: { record: HandRecordV1; current: number | null; onSelect: (actionIndex: number) => void; title: string }) {
  const t = useT();
  const chips = useChipFormat();
  const wide = useMinWidth(1024);
  const nameOf = (seat: number) => record.seats.find((s) => s.seat === seat)?.name ?? '';
  const mine = (a: ActionLogEntry) => record.me.seat !== null && a.seat === record.me.seat && !isBlind(a);
  const text = (a: ActionLogEntry) => (isBlind(a) ? `${a.type === 'post_sb' ? 'SB' : 'BB'} ${chips.format(a.to)}` : decisionText(a.type, a.to, t, chips));
  return (
    // key: the open default follows the breakpoint the screen opened at; the user's own toggle is kept afterwards.
    <details key={String(wide)} open={wide} className="w-full rounded-md border border-border" data-testid="V-02.timeline">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-small font-semibold">{title}</summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        {STREETS.map((street) => {
          const rows = record.actions.filter((a) => a.street === street);
          if (rows.length === 0) return null;
          return (
            <section key={street}>
              <h2 className="label-caps text-micro text-muted-foreground">{streetLabel(street, t)}</h2>
              <ol className="mt-1 flex flex-col">
                {rows.map((a) => (
                  <li key={a.i}>
                    <button
                      type="button"
                      onClick={() => onSelect(a.i)}
                      aria-current={current === a.i ? 'step' : undefined}
                      className={clsx('press-row flex min-h-11 w-full items-center gap-2 rounded-sm px-2 text-left text-small', current === a.i ? 'bg-primary-soft text-foreground' : 'text-muted-foreground hover:bg-input')}
                      data-testid={`V-02.row${a.i}`}
                    >
                      <span aria-hidden="true" className={clsx('size-2 shrink-0 rounded-pill', mine(a) ? 'bg-primary' : 'bg-transparent')} />
                      <span className="font-medium text-foreground">{nameOf(a.seat)}</span>
                      <span className="num">{text(a)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </details>
  );
}
