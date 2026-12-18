// Lead R2-L2 (Thomas R2 m-1): every arena view fits one envelope (MAX_ENVELOPE_BYTES 65,536 — the size the local
// receiver's validateEnvelope accepts).
//   ① hand end (option A): from COMPLETE the arena view carries no thoughts; result.botReveals (within reveal_budget)
//      has every decision under the key the feed uses (handId:seat:actionIndex). Thomas's case — 6 LLM bots, 200-character
//      ja thoughts, 33 decisions — was 65,990 B with the thoughts carried twice.
//   ② in hand: the thoughts get the room the rest of the view leaves. The worst case the app's arena settings allow
//      (100 BB; six LLM bots min-raising with callers -> 500 actions, validate's limit) fits in every view, every
//      thought reaches the spectator whole in the view of its decision, and each bot's newest stays.
//   ③ at most 200 thoughts per bot (validate's maxItems), the oldest dropped.
import { describe, expect, it } from 'vitest';
import { legalActions } from '../../src/hand/legal';
import type { HandState } from '../../src/hand/state';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import { MAX_ENVELOPE_BYTES, encodeEnvelope, envelope, validateEnvelope, type PlayerView } from '../../src/protocol';
import type { LegalActions, MetricsLite } from '../../src/protocol/view-types';
import type { TableBotDecision } from '../../src/table/state';
import { testLog } from '../helpers/log';
import { Harness, arenaConfig, llmBot } from '../helpers/table';

const ARENA = { kind: 'arena' } as const;
const JA200 = 'あいうえおかきくけこ'.repeat(20); // 200 code points, 600 B of UTF-8
const METRICS: MetricsLite = { equity: 0.4321, opponents: 5, method: 'mc', samples: 1000, halfWidth95: 0.0307, exact: false, potOdds: [12_500, 4000], required: 0.2424, spr: 7.25, position: 'UTG+1', inPosition: false };
/** The wire size with the largest `s` the sender could ever use. */
const wireBytes = (v: PlayerView): number => encodeEnvelope(envelope('H.VIEW', Number.MAX_SAFE_INTEGER, { view: v })).byteLength;
/** The local receiver's check (session local-room): JSON in, validateEnvelope('to_guest'). */
const accepted = (v: PlayerView): boolean => {
  try {
    validateEnvelope(JSON.parse(JSON.stringify(envelope('H.VIEW', Number.MAX_SAFE_INTEGER, { view: v }))), 'to_guest');
    return true;
  } catch {
    return false;
  }
};
const passive = (legal: LegalActions): TableBotDecision => (legal.check ? { action: 'check', amount: null } : { action: 'call', amount: null });

type Pick = (hand: HandState, legal: LegalActions) => TableBotDecision;
interface Made {
  seat: number;
  actionIndex: number;
}

/**
 * Six LLM bots play one arena hand, each request answered by `pick` with a 200-character ja thought and full
 * metrics. Returns the arena view after every input until the hand has ended (the BETWEEN_HANDS views of the
 * finished hand included) and the decisions made, read from the bots' memory as the reducer stored them.
 */
function playHand(startStack: number, pick: Pick): { views: PlayerView[]; made: Made[]; h: Harness } {
  const h = new Harness(arenaConfig(Array.from({ length: 6 }, (_, i) => llmBot(`Bot ${i + 1}`)), { sb: 50, bb: 100, startStack }), 'arena-size', null);
  h.bots = 'manual';
  h.cmd({ t: 'START' });
  const views: PlayerView[] = [];
  const made: Made[] = [];
  for (let k = 0; k < 20_000 && h.table.handsPlayed < 1; k += 1) {
    const p = h.table.pendingBot;
    const answered = p !== null && !p.arrived ? p.seat : null;
    if (p !== null && answered !== null) {
      const hand = h.table.hand!;
      h.answerBot(p.reqId, { ...pick(hand, legalActions(hand, hand.toAct!)!), thought: JA200, metrics: METRICS, chat: null, fallbackCode: null });
    }
    h.advance(1500); // a bot acts once its answer is in and its think time (<= 1,500 ms) is over
    if (answered !== null) made.push({ seat: answered, actionIndex: h.table.bots.seats[answered]!.decisions.at(-1)!.actionIndex });
    const v = projectView(h.table, ARENA);
    verifyView(v, h.table, ARENA);
    views.push(v);
  }
  // Two more views of the finished hand on screen (the next-hand countdown).
  for (let k = 0; k < 2; k += 1) {
    h.advance(1000);
    views.push(projectView(h.table, ARENA));
  }
  return { views, made, h };
}

const key = (m: Made): string => `${m.seat}:${m.actionIndex}`;

describe('R2-L2 ① the arena hand-end view (option A)', () => {
  it('6 LLM bots x 200 ja thoughts, 10 min-raises per street: the COMPLETE view has no thoughts, fits, and its reveal has every decision', () => {
    // Thomas's measured case (65,990 B, one view refused): raise while fewer than 10 raises on this street.
    const { views, made } = playHand(20_000, (hand, legal) =>
      legal.raise !== null && hand.actions.filter((a) => a.street === hand.street && a.type === 'raise').length < 10 ? { action: 'raise', amount: legal.raise.minTo } : passive(legal),
    );
    const ended = views.filter((v) => v.hand?.street === 'COMPLETE');
    expect(ended.length).toBeGreaterThanOrEqual(2);
    testLog(`[R2-L2] hand end: ${made.length} decisions, view ${Math.max(...ended.map(wireBytes))} B (limit ${MAX_ENVELOPE_BYTES})`);
    expect(made.length).toBeGreaterThanOrEqual(30);
    for (const v of ended) {
      expect(v.arena!.bots.flatMap((b) => b.thoughts)).toEqual([]);
      expect(v.arena!.bots.every((b) => b.holeCards !== null)).toBe(true); // the cards stay on the felt
      expect(wireBytes(v)).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
      expect(accepted(v)).toBe(true);
      // The feed's hand-end source: the same keys, every decision of the hand.
      const revealed = v.result!.botReveals.flatMap((r) => r.decisions.map((d) => key({ seat: r.seat, actionIndex: d.actionIndex })));
      expect(revealed.sort()).toEqual(made.map(key).sort());
    }
  });
});

describe('R2-L2 ② the arena in-hand view: worst case at the app arena settings (100 BB)', () => {
  // A min-raise war with callers: after a raise every other live seat but the last calls and the last re-raises, so each
  // raise makes the whole table act again — the longest hand 100 BB stacks allow (six live: 500 actions, validate's
  // limit). With `foldFirst` seat 5 folds at once, so its one thought is the oldest of the hand all along and must stay
  // as that bot's newest.
  it.each([
    ['six bots in the war', false, 490],
    ['seat 5 folds at once', true, 390],
  ])('%s: every in-hand view fits and is accepted, every thought arrives whole once, each bot keeps its newest', (name, foldFirst, minActions) => {
    const { views, made, h } = playHand(10_000, (hand, legal) => {
      if (foldFirst && hand.toAct === 5) return { action: 'fold', amount: null };
      const street = hand.actions.filter((a) => a.street === hand.street);
      const since = street.length - 1 - street.map((a) => a.type).lastIndexOf('raise');
      const live = hand.seats.filter((p) => !p.folded && !p.allIn).length;
      return legal.raise !== null && since >= live - 2 ? { action: 'raise', amount: legal.raise.minTo } : passive(legal);
    });
    const inHand = views.filter((v) => v.hand !== null && v.hand.street !== 'COMPLETE');
    const actions = Math.max(...inHand.map((v) => v.hand!.actions.length));
    // The hand-end view of this extreme is a separate, known ceiling for every room kind (reveal_budget never cuts
    // numbers or metrics: impl-notes backend §21, -> @Paul), so only its size is printed here.
    const end = views.find((v) => v.hand?.street === 'COMPLETE')!;
    testLog(`[R2-L2] in hand (${name}): ${made.length} decisions, ${actions} actions, largest in-hand view ${Math.max(...inHand.map(wireBytes))} B (limit ${MAX_ENVELOPE_BYTES}); hand-end view ${wireBytes(end)} B`);
    expect(actions).toBeGreaterThanOrEqual(minActions); // the extreme really happened
    expect(actions).toBeLessThanOrEqual(500); // ... and stayed a hand the contract can carry
    expect(h.table.handsPlayed).toBe(1);

    const feed = new Map<string, string>(); // ArenaThoughtFeed: the first copy of each key wins
    let dropping = false;
    for (const v of inHand) {
      expect(wireBytes(v)).toBeLessThanOrEqual(MAX_ENVELOPE_BYTES);
      expect(accepted(v)).toBe(true);
      const shown = v.arena!.bots.flatMap((b) => b.thoughts.map((th) => ({ seat: b.seat, actionIndex: th.actionIndex, text: th.text })));
      for (const s of shown) if (!feed.has(key(s))) feed.set(key(s), s.text);
      // Made so far = every decision up to the newest one in the log; the view must keep each bot's newest of them.
      const upTo = v.hand!.actions.length;
      const so = made.filter((m) => m.actionIndex < upTo);
      if (shown.length < so.length) dropping = true;
      for (const b of v.arena!.bots) {
        const newest = so.filter((m) => m.seat === b.seat).at(-1);
        if (newest !== undefined) expect(b.thoughts.at(-1)?.actionIndex).toBe(newest.actionIndex);
      }
      // Oldest out first: every thought left out is older than every kept one that is not its bot's newest.
      const kept = new Set(shown.map(key));
      const newestKept = new Set(v.arena!.bots.flatMap((b) => (b.thoughts.length > 0 ? [`${b.seat}:${b.thoughts.at(-1)!.actionIndex}`] : [])));
      const out = so.filter((m) => !kept.has(key(m))).map((m) => m.actionIndex);
      const rest = shown.filter((x) => !newestKept.has(key(x))).map((x) => x.actionIndex);
      if (out.length > 0 && rest.length > 0) expect(Math.max(...out)).toBeLessThan(Math.min(...rest));
    }
    expect(dropping).toBe(true); // the fitting ran (unfitted, the largest in-hand view is ~470 KB)
    for (const m of made) expect(feed.get(key(m))).toBe(JA200);
  }, 120_000);
});

describe('R2-L2 ③ at most 200 thoughts per bot', () => {
  it('a bot with 250 short thoughts in the hand: the newest 200 are shown, the other bots untouched', () => {
    const h = new Harness(arenaConfig([llmBot('A'), llmBot('B')], { sb: 50, bb: 100, startStack: 10_000 }), 'arena-cap', null);
    h.bots = 'manual';
    h.cmd({ t: 'START' });
    const memo = (actionIndex: number) => ({ actionIndex, street: 'PREFLOP' as const, action: 'call' as const, amount: 100, thought: '', metrics: null, fallback: false, fallbackCode: null });
    // Memory as a very long hand would leave it (actionIndex values only need to be unique and ordered).
    h.table = { ...h.table, bots: { ...h.table.bots, seats: { 0: { decisions: Array.from({ length: 250 }, (_, i) => memo(2 * i)), chat: [] }, 1: { decisions: [memo(1), memo(3)], chat: [] } } } };
    const v = projectView(h.table, ARENA);
    const [a, b] = v.arena!.bots;
    expect(a!.thoughts.map((th) => th.actionIndex)).toEqual(Array.from({ length: 200 }, (_, i) => 2 * (i + 50)));
    expect(b!.thoughts.map((th) => th.actionIndex)).toEqual([1, 3]);
    expect(accepted(v)).toBe(true);
  });
});
