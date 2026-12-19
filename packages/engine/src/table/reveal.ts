// The after-hand bot reveal (SS16, D16) and its size budget (bot.io.v1 reveal_budget, T2-012).
//
// When a hand is COMPLETE the sealed BotMemory becomes BotReveal[] — once, at hand end, trimmed to the budget — and is
// kept sealed with the hand until the next one starts. Every viewer (host screen, guests, records) gets that same
// array, so the trim is decided in one place and is deterministic.
import { cardString } from '../cards/card';
import type { HandState } from '../hand/state';
import type { BotReveal, Card } from '../protocol/view-types';
import { utf8Encode } from '../util/utf8';
import type { TableState } from './state';

/** First `max` code points (never splits a surrogate pair). */
export const cutCodePoints = (text: string, max: number): string => [...text].slice(0, max).join('');

// ponytail: the budget only cuts thoughts and drops chat — cards, numbers and metrics stay — so a hand-end view passes
// the 65,536 B envelope cap only up to about 115-120 bot decisions in one hand (fail-closed above: that view, its
// reveal and its record are lost; ArenaView.size_rule ceiling ⓐ, lead R2-L24). Upgrade: null the oldest decisions'
// metrics as a last budget step, or send reveals in a separate message (contract change); trigger = one
// E-PROTO-TOO-LARGE at hand end in W6 measurement or field logs.
export const REVEAL_BUDGET_BYTES = 40_000;
/** A trimmed thought: 39 code points + '…' (40 code points). */
const TRIMMED_CP = 40;

const jsonBytes = (v: unknown): number => utf8Encode(JSON.stringify(v)).byteLength;

/**
 * BotReveal[] for a COMPLETE hand: every bot seat dealt into it (folded bots included), seat order; humans never.
 * Name and spec are the ones this hand was played with (an UPDATE_BOT waits for the next hand).
 */
export function assembleReveals(t: TableState, hand: HandState): BotReveal[] {
  const out: BotReveal[] = [];
  for (const p of hand.seats) {
    const s = t.seats[p.seat];
    if (s === null || s === undefined || s.kind !== 'bot' || s.bot === null) continue;
    const mem = t.bots.seats[p.seat] ?? { decisions: [], chat: [] };
    out.push({
      seat: p.seat,
      name: s.nick,
      engine: s.bot.engine,
      provider: s.bot.provider,
      model: s.bot.model,
      style: s.bot.style,
      holeCards: [cardString(p.hole[0]), cardString(p.hole[1])] as [Card, Card],
      decisions: mem.decisions.map(({ actionIndex, street, action, amount, thought, metrics, fallback, fallbackCode }) => ({
        actionIndex,
        street,
        action,
        amount,
        thought,
        metrics: metrics === null ? null : { ...metrics, potOdds: metrics.potOdds === null ? null : [metrics.potOdds[0], metrics.potOdds[1]] },
        fallback,
        fallbackCode,
      })),
      chat: mem.chat.map((c) => ({ ...c })),
    });
  }
  return trimReveals(out, REVEAL_BUDGET_BYTES);
}

/**
 * reveal_budget: while the UTF-8 JSON of `reveals` is over `budget` bytes, cut the longest thought (code points; ties
 * by seat, then actionIndex) to 39 code points + '…'; once no thought is longer than 40, drop the longest chat line
 * (same ties). Cards, numbers and metrics never change, and the same input always gives the same output.
 * The size is tracked by difference (a string's JSON length before and after), not re-serialised per step.
 * Example: 5 bots x 14 decisions x 200 ja characters (~48 KB) -> every thought at 40 code points (~33 KB).
 */
export function trimReveals(reveals: BotReveal[], budget: number): BotReveal[] {
  let size = jsonBytes(reveals);
  if (size <= budget) return reveals;
  const out = reveals.map((r) => ({ ...r, decisions: r.decisions.map((d) => ({ ...d })), chat: r.chat.map((c) => ({ ...c })) }));
  const cps = (s: string): number => [...s].length;
  const longest = <T extends { actionIndex: number }>(pick: (r: BotReveal) => T[], text: (x: T) => string, min: number): { r: BotReveal; x: T } | null => {
    let best: { r: BotReveal; x: T; n: number } | null = null;
    // `out` is in seat order and each list in actionIndex order, so the first of equal lengths wins the tie.
    for (const r of out) {
      for (const x of pick(r)) {
        const n = cps(text(x));
        if (n > min && (best === null || n > best.n)) best = { r, x, n };
      }
    }
    return best;
  };
  // ponytail: rescans every decision per cut, O(cuts x N) (N <= ~100 per hand, AC-14); sort once by (length, seat,
  // actionIndex) and cut in that order if a hand-end trim ever shows in the Worker profile (p95 > 20 ms, ADR-0007).
  while (size > budget) {
    const thought = longest((r) => r.decisions, (d) => d.thought, TRIMMED_CP);
    if (thought !== null) {
      const cut = `${cutCodePoints(thought.x.thought, TRIMMED_CP - 1)}…`;
      size -= jsonBytes(thought.x.thought) - jsonBytes(cut);
      thought.x.thought = cut;
      continue;
    }
    const line = longest((r) => r.chat, (c) => c.text, -1);
    if (line === null) break; // nothing left to cut: cards, numbers and metrics stay (the sender's 64 KB guard remains)
    const i = line.r.chat.indexOf(line.x);
    // Removing an element also removes its JSON comma (one byte) unless it was the only one.
    size -= jsonBytes(line.x) + (line.r.chat.length > 1 ? 1 : 0);
    line.r.chat.splice(i, 1);
  }
  return out;
}
