// HandResult (components.md 3.11, ui-spec T-02, US10). One row per pot with its amount and winners, split pots
// marked "Split" with each share as given, returned bets on their own rows, and the showdown hand-rank line from the
// engine's RankCode (rank.<code>) with rank names read from best5 (format.rankParts). People's folded or unshown
// cards never appear here (D16); with no showdown the panel says so, unless only bots play: their cards are open.
// ResultRows is the same block from plain values, so a hand record's last replay frame (V-02, SH-02) shows exactly the
// live rows with the same keys (w5-r3-design-pre §7.3): the record has no best5, so its rank parts come from the
// engine's rankDetail instead (format.rankPartsFromDetail) — the sentence is built by the same useRankSentence.
// Phones (play comfort 5): below 768 px the live panel is compact — the first pot's line only, the rest behind a
// chevron (aria-expanded) — so the reveal sheet stays short and does not cover my seat plate and cards. The same on a
// phone held sideways (`flat`), where the panel stands in the slot's narrow column.
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PlayerView, ShowdownEntry } from '@checky/engine/protocol';
import { useI18n, type MessageKey } from '../i18n/useT';
import { Badge } from '../ui/Badge';
import { IconButton } from '../ui/IconButton';
import { useChipFormat } from './chips';
import { rankParts, rankVarKeys, type RankParts } from './format';

/** rank.<key> with its rank names filled in ("Full house, kings over sevens"). */
export function useRankSentence(): (parts: RankParts) => string {
  const { td } = useI18n();
  return (parts) => {
    const keys = rankVarKeys(parts);
    const vars: Record<string, string> = {};
    for (const [name, key] of Object.entries(keys) as [string, MessageKey][]) vars[name] = td(key);
    return td(`rank.${parts.key}`, vars);
  };
}

export function useRankText(): (entry: ShowdownEntry) => string {
  const sentence = useRankSentence();
  return (entry) => sentence(rankParts(entry.rank, entry.best5));
}

export interface ResultRowsProps {
  pots: readonly { kind: 'main' | 'side'; amount: number; winners: readonly number[]; shares: readonly number[] }[];
  returned: readonly { seat: number; amount: number }[];
  /** Whether any hand was shown down (false -> result.noShowdown, when `people` play). */
  showdown: boolean;
  /** Someone at the table is a person. */
  people: boolean;
  nameOf: (seat: number) => string;
  /** The rank sentence of a seat that showed its cards, else null. */
  rankOf: (seat: number) => string | null;
  /** Test-id screen prefix: 'T-02' on the table, 'V-02' in a replay. */
  screen: 'T-02' | 'V-02';
  /** Phone-compact: details behind a chevron below 768 px (the live table only). */
  compact?: boolean;
}

export function ResultRows({ pots, returned, showdown, people, nameOf, rankOf, screen, compact = false }: ResultRowsProps) {
  const { t } = useI18n();
  const chips = useChipFormat();
  const sep = t('common.listSep');
  const [open, setOpen] = useState(false);
  // Rows after the first pot's line: hidden on phones until the chevron opens them.
  const more = compact && !open ? 'max-md:hidden flat:hidden' : '';
  return (
    <section className={`motion-fade-in-base relative flex w-full max-w-sm flex-col gap-2 rounded-lg bg-raised/95 p-4 text-small shadow-e2 ${compact ? 'max-md:gap-1 max-md:py-2 max-md:pr-12 flat:gap-1 flat:p-2 flat:pr-10 flat:text-micro' : ''}`} data-testid={`${screen}.result`} data-compact={compact && !open}>
      {compact ? (
        <span className="absolute top-0 right-0 md:hidden flat:block">
          <IconButton label={t('result.details')} icon={<ChevronDown width={20} height={20} className={open ? 'rotate-180' : ''} />} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="T-02.resultMore" />
        </span>
      ) : null}
      {pots.map((pot, i) => {
        const split = pot.winners.length > 1;
        const winners = pot.winners
          .map((w, j) => (split ? `${nameOf(w)} ${chips.format(pot.shares[j] ?? 0)}` : nameOf(w)))
          .join(sep);
        const ranks = pot.winners.map(rankOf).filter((r): r is string => r !== null);
        return (
          <div key={i} className={`flex flex-col gap-0.5 ${i > 0 ? more : ''}`} data-testid={`${screen}.pot${i}`}>
            <p className="num flex flex-wrap items-center gap-2 font-semibold text-foreground">
              {t(pot.kind === 'main' ? 'result.main' : 'result.side', { n: chips.format(pot.amount), winners })}
              {split ? <Badge tone="info">{t('result.split')}</Badge> : null}
            </p>
            {ranks.length > 0 ? <p className={`text-muted-foreground ${more}`}>{[...new Set(ranks.map((rank) => t('result.handRank', { rank })))].join(sep)}</p> : null}
          </div>
        );
      })}
      {returned.map((r) => (
        <p key={`r${r.seat}`} className={`num text-muted-foreground ${more}`} data-testid={`${screen}.returned${r.seat}`}>
          {t('result.returned', { n: chips.format(r.amount), name: nameOf(r.seat) })}
        </p>
      ))}
      {showdown || !people ? null : <p className={`text-muted-foreground ${more}`}>{t('result.noShowdown')}</p>}
    </section>
  );
}

export function HandResult({ view }: { view: PlayerView }) {
  const rankText = useRankText();
  const result = view.result;
  if (result === null) return null;
  const nameOf = (seat: number) => view.seats.find((s) => s.seat === seat)?.occupant?.name ?? '';
  const rankOf = (seat: number) => {
    const entry = result.showdown.find((s) => s.seat === seat);
    return entry === undefined ? null : rankText(entry);
  };
  const people = view.seats.some((s) => s.occupant !== null && s.occupant.kind !== 'bot');
  return <ResultRows pots={result.pots} returned={result.returned} showdown={result.showdown.length > 0} people={people} nameOf={nameOf} rankOf={rankOf} screen="T-02" compact />;
}
