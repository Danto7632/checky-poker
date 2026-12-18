// The bot decisions of the hand an arena view shows, from the two places the arena projection carries them (lead
// R2-L2, contract p6): during the hand `view.arena.bots[].thoughts`; once the hand is COMPLETE those are empty and the
// whole hand's decisions are in `view.result.botReveals[].decisions` (the same decision once, within the reveal
// budget — sending both made the arena's hand-end view 65,990 B). The decision that ends a hand only ever appears in
// the COMPLETE view (view coalescing), so reading only the arena field would drop it from the feed and blank the
// MiniOdds at hand end. Both sources share one key, `handId:seat:actionIndex`, so a decision seen during the hand and
// again in the reveal is one entry. Works whether or not the engine empties the arena field at COMPLETE.
import type { BotEngine, MetricsLite, PlayerView, ProviderId, Street } from '@checky/engine/protocol';

export interface HandThought {
  key: string;
  seat: number;
  actionIndex: number;
  street: Street;
  text: string;
  fallback: boolean;
  metrics: MetricsLite | null;
  name: string;
  engine: BotEngine;
  provider: ProviderId | null;
}

/** This view's decisions, oldest first (by actionIndex). Empty with no hand or outside the arena. */
export function handThoughts(view: PlayerView): HandThought[] {
  const out = new Map<string, HandThought>();
  const handId = view.result?.handId ?? view.hand?.handId ?? null;
  if (handId === null) return [];
  for (const b of view.arena?.bots ?? []) {
    const occ = view.seats.find((s) => s.seat === b.seat)?.occupant ?? null;
    for (const th of b.thoughts) {
      const key = `${handId}:${b.seat}:${th.actionIndex}`;
      out.set(key, { key, seat: b.seat, actionIndex: th.actionIndex, street: th.street, text: th.text, fallback: th.fallback, metrics: th.metrics, name: occ?.name ?? '', engine: occ?.bot?.engine ?? 'rule', provider: occ?.bot?.provider ?? null });
    }
  }
  // Only for an arena view: a player's result also carries botReveals, which belong to RevealPanel, not to a feed.
  if (view.arena !== null) {
    for (const r of view.result?.botReveals ?? []) {
      for (const d of r.decisions) {
        const key = `${handId}:${r.seat}:${d.actionIndex}`;
        if (!out.has(key)) out.set(key, { key, seat: r.seat, actionIndex: d.actionIndex, street: d.street, text: d.thought, fallback: d.fallback, metrics: d.metrics, name: r.name, engine: r.engine, provider: r.provider });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.actionIndex - b.actionIndex);
}
