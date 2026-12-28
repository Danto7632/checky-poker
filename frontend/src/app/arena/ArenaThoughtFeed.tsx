// ArenaThoughtFeed (components.md 8, ui-spec A-02): every bot decision as it happens, newest first — avatar, name,
// street tag, the thought (model output: a text node), "Backup move" (warn) for a house-rules backup, and the bot's
// numbers as CalcChips `compact` (Win + "vs n random hands") when the decision carried metrics. When a hand ends a
// divider "Hand #12 — Ada wins 1,200" goes in (reveal.hand + result.wins: the winners of the main pot). Header info
// chip "Bots only · every card visible". No tallies, win rates or rankings anywhere (N24, US47 AC8).
// The decisions come from arena/thoughts (the arena field during the hand, result.botReveals at its end — R2-L2).
// The view only holds the current hand's, so the list is kept across hands by useArenaFeed, which ArenaTable calls:
// the list outlives this component, so crossing the 1024 breakpoint (side panel <-> under the felt, a remount) loses
// nothing (3-3 re-review O-5, lead R2-L19). This page only, newest 200 entries — ponytail: a fixed cap, page through
// older ones if a long session needs them.
// The divider of the hand on screen carries "Share this hand" while that hand is COMPLETE (ui-spec A-02 success state,
// story 4-3 — share/ShareFromResult decides when, and shows share.notSaved under it if the record is missing).
import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import type { BotEngine, MetricsLite, PlayerView, ProviderId } from '@checky/engine/protocol';
import { BotAvatar } from '../bots/BotAvatar';
import { useI18n, type TFunction } from '../i18n/useT';
import { CalcChips } from '../reveal/CalcChips';
import { streetLabel } from '../reveal/format';
import { useChipFormat } from '../table/chips';
import { FoldButton } from '../table/FoldButton';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { handThoughts } from './thoughts';

const MAX = 200;

export type FeedEntry =
  | { key: string; kind: 'thought'; seat: number; name: string; street: string | null; text: string; fallback: boolean; metrics: MetricsLite | null; engine: BotEngine; provider: ProviderId | null }
  | { key: string; kind: 'divider'; label: string; won: { name: string; amount: number } | null };

function newEntries(view: PlayerView, known: ReadonlySet<string>, t: TFunction, lang: PlayerView['room']['lang']): FeedEntry[] {
  const out: FeedEntry[] = [];
  for (const th of handThoughts(view)) {
    if (known.has(th.key)) continue;
    out.push({ key: th.key, kind: 'thought', seat: th.seat, name: th.name, street: streetLabel(th.street, t), text: th.text, fallback: th.fallback, metrics: th.metrics, engine: th.engine, provider: th.provider });
  }
  const result = view.result;
  const hand = view.hand;
  if (result !== null && hand !== null && !known.has(`end:${result.handId}`)) {
    const main = result.pots[0];
    const winner = main?.winners[0];
    const name = view.seats.find((s) => s.seat === winner)?.occupant?.name;
    const won = main?.shares[0] ?? 0;
    const label = t('reveal.hand', { no: new Intl.NumberFormat(lang).format(hand.no) });
    // The amount stays a number until it is drawn, so switching chips / BB also changes the hands already listed.
    out.push({ key: `end:${result.handId}`, kind: 'divider', label, won: name === undefined ? null : { name, amount: won } });
  }
  return out;
}

/** The feed's list for this page, newest first: what each new view adds, kept across hands. */
export function useArenaFeed(view: PlayerView | null): FeedEntry[] {
  const { t, lang } = useI18n();
  const [entries, setEntries] = useState<FeedEntry[]>([]);
  useEffect(() => {
    if (view === null) return;
    setEntries((prev) => {
      const known = new Set(prev.map((e) => e.key));
      const added = newEntries(view, known, t, lang);
      return added.length === 0 ? prev : [...added.reverse(), ...prev].slice(0, MAX);
    });
  }, [view, t, lang]);
  return entries;
}

export interface FeedShare {
  handId: string;
  onShare: () => void;
  note: string | null;
}

export interface ArenaThoughtFeedProps {
  entries: readonly FeedEntry[];
  share?: FeedShare | null;
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Under the felt (< 1024): folded, only the heading row stays. In the side panel it is a rail with the button. */
  stacked: boolean;
}

export function ArenaThoughtFeed({ entries, share = null, open, onOpen, stacked }: ArenaThoughtFeedProps) {
  const { t } = useI18n();
  const chips = useChipFormat();
  return (
    <section aria-labelledby="A-02-feed" className="flex min-h-0 flex-1 flex-col" data-testid="A-02.thoughtFeed">
      <header className={clsx('flex items-center border-border', open && 'border-b', open || stacked ? 'justify-between pr-1 pl-4 flat:pl-2' : 'justify-center')}>
        <h2 id="A-02-feed" className={clsx('text-small font-semibold', !open && !stacked && 'sr-only')}>
          {t('arena.feed')}
        </h2>
        <FoldButton open={open} onOpen={onOpen} what="thoughts" stacked={stacked} testId="A-02.fold" />
      </header>
      <ol hidden={!open} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3 flat:px-2 flat:py-2">
        {entries.map((e) =>
          e.kind === 'divider' ? (
            <li key={e.key} className="flex flex-col gap-2 border-t border-border pt-2">
              <p className="num text-small font-semibold text-muted-foreground">{e.won === null ? e.label : `${e.label} — ${t('result.wins', { name: e.won.name, n: chips.format(e.won.amount) })}`}</p>
              {share !== null && e.key === `end:${share.handId}` ? (
                <div className="flex flex-col gap-1">
                  <Button size="sm" onClick={share.onShare} disabled={share.note !== null} aria-describedby={share.note !== null ? 'A-02-share-note' : undefined} data-testid="A-02.share">
                    {t('reveal.share')}
                  </Button>
                  <p id="A-02-share-note" role="status" className="text-small text-muted-foreground">
                    {share.note}
                  </p>
                </div>
              ) : null}
            </li>
          ) : (
            <li key={e.key} className="flex flex-col gap-1">
              <p className="flex flex-wrap items-center gap-2 text-small">
                <BotAvatar seat={e.seat} size={20} engine={e.engine} />
                <span className="font-semibold text-foreground">{e.name}</span>
                {e.street !== null ? <Badge tone="neutral">{e.street}</Badge> : null}
                {e.fallback ? (
                  <Badge tone="warn" caps={false}>
                    {t('seat.backup')}
                  </Badge>
                ) : null}
              </p>
              <p className="text-small break-words whitespace-pre-wrap text-foreground">{e.text}</p>
              {e.metrics !== null ? <CalcChips metrics={e.metrics} compact /> : null}
            </li>
          ),
        )}
      </ol>
    </section>
  );
}
