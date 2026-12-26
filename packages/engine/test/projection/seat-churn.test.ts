// Thomas R2 re-review n-3 (lead R2-L11): an identity-based regression net for "whose cards are these". Projection,
// verifyView and the other test oracles all read the deal record (TableSeat.dealt, TableState.handBots); a future path
// that hands an old seat object to a new owner ({...seat} on a seat move, a host transfer, a snapshot restore) would
// fool all of them together. This test keeps its own record instead: a human is its rpk, a bot gets a fresh id at
// every ADD_BOT, and who held each seat is snapshotted when the hand is dealt.
// A friend room of 5 seats churns at random — joins, G.LEAVE, a drop and reconnect with the same rpk, KICK, ADD_BOT into
// a chosen empty seat, REMOVE_BOT, PAUSE/RESUME, folds, raises and calls — and every viewer's view at every step must:
//   pass verifyView · show only cards the identity oracle allows · give the dealt identity its own two cards ·
//   reveal exactly the bots dealt in at COMPLETE · build records whose me.seat and seat kinds match the deal.
// 30 seeds (~1.5 s); Thomas ran 300 (150,000 steps) green, and the pre-fix projection/verify fail at seed 0.
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import { legalActions } from '../../src/hand/legal';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import { createRecordBuilder } from '../../src/record/builder';
import type { TableState, Viewer } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { testLog } from '../helpers/log';
import { llmBot, ruleBot } from '../helpers/table';

const SEEDS = 30;
const STEPS = 500;

/** mulberry32: the input choices only (the table has its own seeded rng). */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Stats {
  hands: number;
  views: number;
  ownChecks: number;
  revealChecks: number;
  records: number;
  removedBotFolds: number;
}

function runSeed(seed: number, stats: Stats): void {
  const r = mulberry(seed * 7919 + 1);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
  const f = new Friend({ seatCount: 5 }, `churn-${seed}`);
  f.bots = 'manual';

  // ---- the test's own identity record ----------------------------------------------------------------------------
  let botN = 0;
  const botId = new Map<number, string>(); // seat -> the bot sitting there now
  let prev: TableState = f.table;
  /** After every input: a seat that turned into a bot got a new bot; a seat that is no longer a bot lost it. */
  const track = (): void => {
    const t = f.table;
    for (let s = 0; s < t.seats.length; s += 1) {
      const was = prev.seats[s] ?? null;
      const now = t.seats[s] ?? null;
      if (now?.kind === 'bot' && was?.kind !== 'bot') botId.set(s, `bot:${botN++}`);
      if (now?.kind !== 'bot') botId.delete(s);
    }
    prev = t;
  };
  const idOf = (t: TableState, s: number): string | null => {
    const x = t.seats[s];
    if (x === null || x === undefined) return null;
    return x.kind === 'human' ? `h:${x.rpk}` : botId.get(s)!;
  };
  const step = (fn: () => void): void => {
    fn();
    track();
  };

  let dealtFor = '';
  let dealt = new Map<number, string>(); // seat -> identity dealt into the current hand
  let conns: string[] = [];
  let connN = 3;
  const builders = new Map<string, ReturnType<typeof createRecordBuilder>>();
  const recorded = new Set<string>();

  for (const c of ['c1', 'c2']) {
    step(() => f.hello(c));
    conns.push(c);
  }
  step(() => f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot(`L${botN}`) }));
  step(() => f.cmd({ t: 'START' }));

  for (let i = 0; i < STEPS && f.table.phase !== 'CLOSED'; i += 1) {
    const t = f.table;
    const hand = t.hand;
    if (hand !== null && hand.handId !== dealtFor && hand.street !== 'VOIDED') {
      dealtFor = hand.handId;
      dealt = new Map(hand.seats.map((p) => [p.seat, idOf(t, p.seat)!]));
      stats.hands += 1;
    }

    // ---- every viewer of this state --------------------------------------------------------------------------------
    const viewers: { v: Viewer; id: string }[] = [];
    t.seats.forEach((s, seat) => {
      if (s !== null) viewers.push({ v: s.kind === 'human' ? { kind: 'seat', seat } : { kind: 'bot', seat }, id: idOf(t, seat)! });
    });
    for (const [conn, c] of Object.entries(t.conns)) if (c.seat === null) viewers.push({ v: { kind: 'watcher', conn }, id: `h:${c.rpk}` });
    if (hand !== null) {
      for (const { v, id } of viewers) {
        stats.views += 1;
        const at = `seed ${seed} step ${i} ${JSON.stringify(v)} ${t.phase}/${hand.street}`;
        const view = projectView(t, v);
        expect(() => verifyView(view, t, v), at).not.toThrow();
        // The oracle: the board; my cards if this identity was dealt into my seat; live seats at SHOWDOWN; at COMPLETE
        // the showdown seats and every seat a bot was dealt into. A voided hand shows no hole cards at all.
        const allowed = new Set(hand.board.map(cardString));
        const voided = hand.street === 'VOIDED';
        const mySeat = v.kind === 'seat' || v.kind === 'bot' ? v.seat : null;
        for (const p of hand.seats) {
          const mine = mySeat === p.seat && dealt.get(p.seat) === id;
          const showdown = hand.street === 'SHOWDOWN' && !p.folded;
          const complete = hand.street === 'COMPLETE' && ((hand.result?.showdown ?? []).some((x) => x.seat === p.seat) || (dealt.get(p.seat) ?? '').startsWith('bot:'));
          if (!voided && (mine || showdown || complete)) for (const c of p.hole) allowed.add(cardString(c));
        }
        const seen = [
          ...(view.me.holeCards ?? []),
          ...view.seats.flatMap((s) => s.occupant?.inHand?.cards ?? []),
          ...(view.result?.showdown ?? []).flatMap((x) => x.cards),
          ...(view.result?.botReveals ?? []).flatMap((b) => b.holeCards),
        ];
        for (const c of seen) expect(allowed.has(c), `${at} saw ${c}`).toBe(true);
        // Liveness: the identity dealt into my seat still gets its own two cards.
        if (mySeat !== null && !voided && dealt.get(mySeat) === id) {
          stats.ownChecks += 1;
          expect(view.me.holeCards, `${at} own cards`).toEqual(hand.seats.find((p) => p.seat === mySeat)!.hole.map(cardString));
        }
        if (view.result !== null && hand.street === 'COMPLETE') {
          stats.revealChecks += 1;
          const bots = [...dealt.entries()].filter(([, x]) => x.startsWith('bot:')).map(([s]) => s);
          expect(view.result.botReveals.map((b) => b.seat).sort(), `${at} reveals`).toEqual(bots.sort());
          if (v.kind !== 'bot') {
            const b = builders.get(id) ?? createRecordBuilder({ mode: 'friend', appVersion: 't' });
            builders.set(id, b);
            const rec = b.onView(view);
            if (rec !== null && !recorded.has(`${id}:${rec.id}`)) {
              recorded.add(`${id}:${rec.id}`);
              stats.records += 1;
              const iWasDealt = v.kind === 'seat' && dealt.get(v.seat) === id;
              expect(rec.me.seat, `${at} record me.seat`).toBe(iWasDealt ? v.seat : null);
              for (const s of rec.seats) if (s.kind !== 'me') expect(s.kind, `${at} record seat ${s.seat}`).toBe(dealt.get(s.seat)!.startsWith('bot:') ? 'bot' : 'human');
            }
          }
        }
      }
    }

    // ---- the next input ---------------------------------------------------------------------------------------------
    const x = r();
    const running = t.phase === 'IN_HAND' || t.phase === 'CLOSING_AFTER_HAND';
    if (x < 0.06) {
      const c = `c${connN++}`;
      step(() => f.hello(c));
      conns.push(c);
    } else if (x < 0.1 && conns.length > 0) {
      const c = pick(conns);
      step(() => f.msg(c, 'G.LEAVE', {}));
      conns = conns.filter((y) => y !== c);
    } else if (x < 0.13 && conns.length > 0) {
      // A drop and a reconnect on a new conn with the same rpk: the same person, who keeps its seat and cards.
      const c = pick(conns);
      const again = `c${connN++}`;
      step(() => f.gone(c));
      step(() => f.hello(again, { rpk: `rpk-${c}` }));
      conns = conns.map((y) => (y === c ? again : y));
    } else if (x < 0.15) {
      const seats = t.seats.flatMap((s) => (s?.kind === 'human' && !s.isHost ? [s.seat] : []));
      if (seats.length > 0) step(() => f.cmd({ t: 'KICK', seat: pick(seats) }));
    } else if (x < 0.22) {
      const free = t.seats.flatMap((s, seat) => (s === null ? [seat] : []));
      if (free.length > 0) step(() => f.cmd({ t: 'ADD_BOT', seat: pick(free), bot: r() < 0.5 ? llmBot(`L${botN}`) : ruleBot(`R${botN}`) }));
    } else if (x < 0.28) {
      const bots = t.seats.flatMap((s) => (s?.kind === 'bot' ? [s.seat] : []));
      if (bots.length > 0) step(() => f.cmd({ t: 'REMOVE_BOT', seat: pick(bots) }));
    } else if (x < 0.3) {
      step(() => f.cmd({ t: t.paused ? 'RESUME' : 'PAUSE' }));
    } else if (running && hand !== null && hand.toAct !== null) {
      const seat = hand.toAct;
      const s = t.seats[seat];
      const legal = legalActions(hand, seat);
      const choose = (): { type: 'fold' | 'check' | 'call' | 'raise'; to?: number } => {
        const y = r();
        if (y < 0.3 && legal?.check !== true) return { type: 'fold' };
        if (y < 0.4 && legal?.raise) return { type: 'raise', to: legal.raise.minTo };
        return legal?.check ? { type: 'check' } : legal?.call ? { type: 'call' } : { type: 'fold' };
      };
      const pending = t.pendingBot;
      if (s?.kind === 'bot' && pending !== null && !pending.arrived) {
        const c = choose();
        if (c.type === 'fold' && s.leaving === true) stats.removedBotFolds += 1;
        step(() => f.answerBot(pending.reqId, { action: c.type, amount: c.to ?? null, thought: 't' }));
      } else if (seat === 0 && s?.kind === 'human') {
        const c = choose();
        step(() => f.act(c.type, c.to));
      } else if (s?.kind === 'human') {
        const conn = Object.entries(t.conns).find(([, v]) => v.seat === seat)?.[0];
        const c = choose();
        step(() => (conn === undefined ? f.advance(500) : f.guestAct(conn, c.type, c.to)));
      } else {
        step(() => f.advance(500));
      }
    } else if (t.phase === 'PAUSED' && r() < 0.5) {
      step(() => f.cmd({ t: 'RESUME' }));
    } else if (t.phase === 'WAITING' && r() < 0.5) {
      step(() => f.cmd({ t: 'START' }));
    } else {
      step(() => f.advance(1000));
    }
  }
}

describe('seat churn fuzz with an identity oracle (Thomas R2 n-3)', () => {
  it(`${SEEDS} seeds x ${STEPS} steps: every viewer, every step — verifyView passes, only allowed cards, own cards to the dealt identity, reveals and records match the deal`, () => {
    const stats: Stats = { hands: 0, views: 0, ownChecks: 0, revealChecks: 0, records: 0, removedBotFolds: 0 };
    for (let seed = 0; seed < SEEDS; seed += 1) runSeed(seed, stats);
    testLog(`[seat-churn] ${JSON.stringify(stats)}`);
    // The run must have exercised what it guards: many hands, own-card checks, reveals, records, and a removed bot's fold.
    expect(stats.hands).toBeGreaterThan(100);
    expect(stats.ownChecks).toBeGreaterThan(1000);
    expect(stats.revealChecks).toBeGreaterThan(100);
    expect(stats.records).toBeGreaterThan(50);
    expect(stats.removedBotFolds).toBeGreaterThan(0);
  }, 60_000);
});
