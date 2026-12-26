// Story 5-2 (lead W5 R4 L10, D-53-5): where the landing demo hand comes from, reproducibly.
//
// The demo files (frontend/public/demo/{en,ja}.txt, Andrew 5-3) each hold one share payload, '1.<payload>'. The hand in
// them is not written by hand (US45: no made-up records or numbers). It is played by the product's own arena path:
// the real dealer shell (host/shell.ts, through the test-only scriptedShell with a seeded Rng and a scripted clock)
// deals and decides the rule bots exactly as the Worker does, the arena spectator's H.VIEW / H.CHAT envelopes go to
// the engine record builder as the session's record sink feeds them, and encodeShare makes the link. The bots are the
// arena's House bots as ArenaSetup builds them (rule engine, balanced style, label `bot.houseNames` = 'Moss',
// 'Vera', ... / 'モス', 'ヴェラ', ...), and the settings are ArenaTable's arenaSettings (DV2 blinds, DV3 default depth).
//
// Lead criteria (L10), each checked by `misses` below:
//   - only rule bots seated (an arena: no person, so no person's nickname can be in the link);
//   - one bot bluffs: a postflop bet with a hand weaker than an average random hand — its own recorded win chance
//     times (opponents + 1) is below 1, and the rule bot only bets below its value threshold in its bluff branch —
//     and that bot goes to showdown and wins no pot;
//   - 12 to 30 actions: at least 12 decisions (blind posts not counted) and at most 30 log entries (blinds counted),
//     so the hand fits either reading of "actions";
//   - the link (origin https://checkypoker.pages.dev) at most DV15 = 2,000 characters, nothing trimmed;
//   - no card the sharer did not see: every card in the link is one the arena spectator's views showed for that seat
//     during the hand (the record builder only reads views, so this is a check of the result, not a filter).
// en and ja are the same seed: the deal, the actions and the chips are equal, only the bot sentences and labels differ
// (the rule bot spends no Rng on text, so the language cannot move the deal).
//
// Two modes, one test:
//   - default (npm test): replays the pinned hand only, checks the criteria, prints the two payload lines, and once the
//     demo files exist checks that each decodes to exactly the record this replay encodes (provenance — the file is
//     this engine output, not an edited copy).
//   - CHECKY_DEMO_SEARCH=1: the search itself. Seeds 'demo-0', 'demo-1', ... in order, hands 1..HANDS_PER_SEED each;
//     the first hand that meets every criterion wins. It prints how many hands were looked at, each criterion's miss
//     count, and the winner's seed and hand number (copy them into PINNED).
//
// Reproduce: `npx vitest run --project frontend frontend/src/share/demo-hand.test.ts --silent=false` (the pinned hand)
// and `CHECKY_DEMO_SEARCH=1 npx vitest run --project frontend frontend/src/share/demo-hand.test.ts --silent=false`.
// ponytail: the provenance check pins the engine's seeded deal and the rule bot's thresholds; an intended engine or
// rule-bot change that moves this hand fails it. Then re-run the search and replace both demo files in that change
// (and Andrew's posters), or drop the provenance check once the demo is frozen as a plain golden.
import { APP_VERSION, defaults } from '@/config';
import { scriptedShell } from '@/host/testing';
import { createRecordBuilder, type HandRecordV1, type Lang } from '@checky/engine/record';
import { describe, expect, it } from 'vitest';
import { decodeShare } from './decode';
import { encodeShare } from './encode';

/** The winner of the CHECKY_DEMO_SEARCH run recorded in ml.md "R4 demo" (seed and 1-based hand number). */
const PINNED = { seed: 'demo-0', hand: 19, seats: 4 } as const;

const ORIGIN = 'https://checkypoker.pages.dev';
const SEARCH = import.meta.env.CHECKY_DEMO_SEARCH === '1';
const SEEDS = 200;
const HANDS_PER_SEED = 30;
/** ArenaSetup's default seat count is 4; the search also tries the other counts the arena offers. */
const SEAT_COUNTS = [4, 3, 5, 6, 2] as const;

/** The dictionary's bot names (share cannot import app). */
const NAMES = { en: ['Moss', 'Vera', 'Otis', 'June', 'Rook', 'Finn'], ja: ['モス', 'ヴェラ', 'オーティス', 'ジューン', 'ルーク', 'フィン'] } as const;
const LABEL: Record<'en' | 'ja', (n: number) => string> = { en: (n) => NAMES.en[n - 1]!, ja: (n) => NAMES.ja[n - 1]! };

interface Played {
  record: HandRecordV1;
  /** seat -> its two cards as the spectator's views of this hand showed them (joined, e.g. 'AhKd'). */
  seen: Map<number, string>;
}

/** Plays `hands` arena hands of `seats` House bots in `lang` from `seed`, the way the app's arena room does. */
function playArena(seed: string, lang: 'en' | 'ja', seats: number, hands: number): Played[] {
  const r = scriptedShell(seed);
  const d = defaults;
  r.send({
    t: 'W.INIT',
    host: null,
    config: {
      kind: 'arena',
      transport: 'none',
      // ArenaTable arenaSettings(bots): the arena has no fields for these.
      settings: { seatCount: seats, sb: d.DV2.sb, bb: d.DV2.bb, startStack: d.DV2.bb * d.DV3.defaultBb, turnSeconds: 30, liveEquity: true, botChatter: true },
      lang,
      nextHandDelayMs: d.DV5.nextHandMs,
      nextHandDelayWithRevealMs: d.DV5.withRevealMs,
      maxTimeoutStrikes: d.DV6,
      hostReconnectWaitMs: d.DV7,
      botThinkMs: d.DV25.thinkMs,
      llmDecisionTimeoutMs: d.DV9,
      chatMaxLen: d.DV12.maxLen,
      chatPerSec: d.DV12.perSec,
      botChatMaxLen: d.DV11.maxLen,
      thoughtMaxLen: d.DV13,
      botChatTail: d.DV14,
      arenaSeats: Array.from({ length: seats }, (_, i) => ({ engine: 'rule' as const, style: 'balanced' as const, provider: null, model: null, label: LABEL[lang](i + 1) })),
    },
  });
  const builder = createRecordBuilder({ mode: 'arena', appVersion: APP_VERSION });
  const seenByHand = new Map<string, Map<number, string>>();
  const played: Played[] = [];
  let read = 0;
  const drain = (): void => {
    for (; read < r.out.length; read += 1) {
      const m = r.out[read]!;
      if (m.t === 'W.ERROR' || m.t === 'W.FATAL') throw new Error(`demo: the shell reported ${m.code}`);
      if (m.t !== 'W.OUT' || m.to !== 'local') continue;
      const env = m.env;
      if (env.t === 'H.CHAT') builder.onChat(env.b.line);
      if (env.t !== 'H.VIEW') continue;
      const v = env.b.view;
      if (v.hand !== null) {
        const seen = seenByHand.get(v.hand.handId) ?? new Map<number, string>();
        for (const s of v.seats) if (s.occupant?.inHand?.cards) seen.set(s.seat, s.occupant.inHand.cards.join(''));
        seenByHand.set(v.hand.handId, seen);
      }
      const rec = builder.onView(v);
      if (rec !== null) played.push({ record: rec, seen: seenByHand.get(rec.handId) ?? new Map() });
    }
  };
  drain();
  // A hand takes well under a minute of table time (think 0.8-1.5 s per decision, 5-8 s between hands).
  for (let spent = 0; played.length < hands && spent < hands * 600_000; spent += 1000) {
    r.advance(1000);
    drain();
  }
  if (played.length < hands) throw new Error(`demo: ${seed} stalled after ${played.length} hands`);
  return played.slice(0, hands);
}

interface Bluff {
  seat: number;
  actionIndex: number;
  street: string;
  /** Recorded win chance x (opponents + 1): 1.0 = an average random hand. */
  strength: number;
}

/** The weak-hand postflop bets of bots that went to showdown and won nothing. */
function losingBluffs(rec: HandRecordV1): Bluff[] {
  const winners = new Set(rec.pots.flatMap((p) => p.winners));
  const shown = new Set(rec.showdown.map((s) => s.seat));
  const out: Bluff[] = [];
  for (const b of rec.botReveals) {
    if (!shown.has(b.seat) || winners.has(b.seat)) continue;
    for (const dcs of b.decisions) {
      const a = rec.actions[dcs.actionIndex];
      if (a === undefined || a.street === 'PREFLOP' || !['bet', 'raise', 'allin'].includes(a.type) || dcs.metrics === null) continue;
      const strength = dcs.metrics.equity * (dcs.metrics.opponents + 1);
      if (strength < 1) out.push({ seat: b.seat, actionIndex: dcs.actionIndex, street: a.street, strength });
    }
  }
  return out;
}

const decisionsOf = (rec: HandRecordV1): number => rec.actions.filter((a) => a.type !== 'post_sb' && a.type !== 'post_bb').length;

/** The criteria this hand misses (empty = a demo hand), with its encoded link. */
async function judge(p: Played): Promise<{ misses: string[]; url: string; bluffs: Bluff[] }> {
  const rec = p.record;
  const misses: string[] = [];
  if (!rec.seats.every((s) => s.kind === 'bot' && s.bot?.engine === 'rule') || rec.me.seat !== null) misses.push('not rule bots only');
  if (rec.showdown.length < 2) misses.push('no showdown');
  const bluffs = losingBluffs(rec);
  if (bluffs.length === 0) misses.push('no losing bluff');
  if (decisionsOf(rec) < 12) misses.push('fewer than 12 decisions');
  if (rec.actions.length > 30) misses.push('more than 30 actions');
  const enc = await encodeShare(rec, { origin: ORIGIN });
  if (enc.length > defaults.DV15 || enc.overLimit || enc.trimmed !== 'none') misses.push('link too long');
  for (const s of rec.showdown) if (p.seen.get(s.seat) !== s.cards.join('')) misses.push('a showdown card the spectator did not see');
  for (const b of rec.botReveals) if (p.seen.get(b.seat) !== b.holeCards.join('')) misses.push('a revealed card the spectator did not see');
  return { misses, url: enc.url, bluffs };
}

const payloadOf = (url: string): string => url.slice(url.indexOf('#') + 1);

/** The decoded record without what changes with the moment of decoding (as golden.test.ts compares). */
function stable(record: HandRecordV1): unknown {
  const { playedAt: _playedAt, appVersion: _appVersion, shared, ...rest } = record;
  return { ...rest, shared: shared === null ? null : { anonymized: shared.anonymized } };
}

/** The language-free part of a hand: deal, button, stacks, actions, board, cards shown, pots. */
function handShape(rec: HandRecordV1): unknown {
  return {
    table: rec.table,
    seats: rec.seats.map((s) => [s.seat, s.kind, s.startStack, s.bot?.engine, s.bot?.style]),
    actions: rec.actions,
    board: rec.board,
    showdown: rec.showdown,
    pots: rec.pots,
    endStacks: rec.endStacks,
    reveals: rec.botReveals.map((b) => [b.seat, b.holeCards, b.decisions.map((x) => [x.actionIndex, x.action, x.amount])]),
  };
}

const demos = import.meta.glob('../../public/demo/*.txt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('landing demo hand (lead L10): played by the real arena path, never written by hand', () => {
  it(SEARCH ? 'searches seeds for the first hand that meets the lead criteria' : 'the pinned hand meets the lead criteria, en and ja are the same hand, and the demo files are this hand', async () => {
    if (SEARCH) {
      const missCount = new Map<string, number>();
      let looked = 0;
      let found: { seed: string; hand: number; seats: number; bluffs: Bluff[]; length: number; decisions: number; actions: number } | null = null;
      search: for (const seats of SEAT_COUNTS) {
        for (let k = 0; k < SEEDS; k += 1) {
          const seed = `demo-${k}`;
          const hands = playArena(seed, 'en', seats, HANDS_PER_SEED);
          for (const [i, p] of hands.entries()) {
            looked += 1;
            const j = await judge(p);
            for (const m of new Set(j.misses)) missCount.set(m, (missCount.get(m) ?? 0) + 1);
            if (j.misses.length === 0) {
              found = { seed, hand: i + 1, seats, bluffs: j.bluffs, length: j.url.length, decisions: decisionsOf(p.record), actions: p.record.actions.length };
              break search;
            }
          }
        }
      }
      console.info(`demo search: looked=${looked} misses=${JSON.stringify(Object.fromEntries(missCount))}`);
      console.info(`demo search: found=${JSON.stringify(found)}`);
      expect(found).not.toBeNull();
      return;
    }

    const [en, ja] = (['en', 'ja'] as const).map((lang) => playArena(PINNED.seed, lang, PINNED.seats, PINNED.hand)[PINNED.hand - 1]!);
    const jEn = await judge(en!);
    const jJa = await judge(ja!);
    expect(jEn.misses).toEqual([]);
    expect(jJa.misses).toEqual([]);
    expect(handShape(ja!.record)).toEqual(handShape(en!.record));
    expect(ja!.record.lang).toBe('ja');
    expect(ja!.record.botReveals.flatMap((b) => b.decisions.map((x) => x.thought))).not.toEqual(en!.record.botReveals.flatMap((b) => b.decisions.map((x) => x.thought)));
    const line: Record<Lang, string> = { en: payloadOf(jEn.url), ja: payloadOf(jJa.url), ko: '' };
    console.info(`demo pinned: seed=${PINNED.seed} seats=${PINNED.seats} hand=${PINNED.hand} actions=${en!.record.actions.length} decisions=${decisionsOf(en!.record)} bluffs=${JSON.stringify(jEn.bluffs)}`);
    console.info(`demo pinned: en length=${jEn.url.length} ja length=${jJa.url.length}`);
    // A readable copy of the hand for the reviewer: seat:action:to per log entry, the board, cards shown, pots.
    const r0 = en!.record;
    console.info(`demo pinned: log=${r0.actions.map((a) => `${a.seat}:${a.type}${a.to > 0 ? `:${a.to}` : ''}`).join(' ')} board=${r0.board.join('')}`);
    console.info(`demo pinned: showdown=${r0.showdown.map((s) => `${s.seat}:${s.cards.join('')}:${s.rank}`).join(' ')} pots=${JSON.stringify(r0.pots.map((p) => [p.amount, p.winners]))}`);
    console.info(`demo pinned: thoughts en=${JSON.stringify(r0.botReveals.flatMap((b) => b.decisions.map((x) => `${b.seat}@${x.actionIndex}: ${x.thought}`)))}`);
    console.info(`demo en.txt: ${line.en}`);
    console.info(`demo ja.txt: ${line.ja}`);

    // Provenance: a demo file that exists decodes to exactly the record this replay's link decodes to.
    for (const [file, text] of Object.entries(demos)) {
      const lang = file.replace(/^.*\//, '').replace(/\.txt$/, '') as Lang;
      expect(['en', 'ja'], file).toContain(lang);
      const fromFile = await decodeShare(text.trim());
      const fromReplay = await decodeShare(line[lang]);
      expect(fromFile.ok && fromReplay.ok, file).toBe(true);
      if (fromFile.ok && fromReplay.ok) expect(stable(fromFile.record), file).toEqual(stable(fromReplay.record));
    }
  }, 600_000);
});
