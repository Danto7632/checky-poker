// Story 3-1 AC-6 (US29 AC1-AC3): removing and changing LLM and rule bots. Between hands a removal empties the seat at
// once; during a hand the bot plays it out — its request in flight included — and leaves at its end with
// N-BOT-NEXT-HAND{remove}; an update applies from the next hand with N-BOT-NEXT-HAND{update}, the running hand keeping
// the old style/model (what the bot's input is built from).
// Every hand-end view below goes through projectView AND verifyView, as every exit does (Thomas R2 M-1: a removed bot
// that did not reach showdown used to fail verifyView for every viewer, so the hand's end view and record were lost).
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import type { PlayerView } from '../../src/projection/brand';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import type { BotSpec } from '../../src/protocol/view-types';
import type { TableState, Viewer } from '../../src/table/state';
import { Friend, sentTo } from '../helpers/friend';
import { REVEAL_COUNTDOWN_MS, llmBot, ruleBot } from '../helpers/table';

/** What every exit does (shell views, the bot bridge): project, then verify. Throws E-PROJ-LEAK-BLOCKED like an exit. */
function exitView(t: TableState, viewer: Viewer): PlayerView {
  const view = projectView(t, viewer);
  verifyView(view, t, viewer);
  return view;
}

function room() {
  const f = new Friend({ seatCount: 4 }, 'seat-changes');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Claude') }); // seat 1
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') }); // seat 2
  return f;
}
/** Plays until it is seat `seat`'s turn (bots answered passively, the host checks/calls). */
function untilTurnOf(f: Friend, seat: number): void {
  f.playUntil((t) => t.hand?.toAct === seat && t.pendingBot !== null);
}

describe('AC-6 bot seat changes', () => {
  it('between hands: removeBot empties the seat at once, no notice', () => {
    const f = room();
    const r = f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 1);
    expect(f.table.seats[1]).toBeNull();
    expect(sentTo(r.effects, 'all')).toEqual([]);
  });

  it('mid-hand removeBot while its LLM request is out: the answer is still applied, the hand ends, then the seat is empty', () => {
    const f = room();
    f.bots = 'manual';
    f.cmd({ t: 'START' });
    for (let g = 0; g < 10 && f.table.hand!.toAct !== 1; g += 1) {
      if (f.table.hand!.toAct === 0) f.act('call');
      else {
        f.answerBot(f.table.pendingBot!.reqId);
        f.advance(1500);
      }
    }
    const req = f.table.pendingBot!;
    expect(req.seat).toBe(1);
    const r = f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 2);
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat: 1, change: 'remove' } } }]);
    expect(f.table.pendingBot?.reqId).toBe(req.reqId); // the request in flight is not dropped
    const before = f.table.hand!.actions.length;
    f.answerBot(req.reqId, { action: 'call', amount: null, thought: 'still here' });
    f.advance(1500);
    expect(f.table.hand!.actions.length).toBeGreaterThan(before);
    expect(f.table.hand!.actions.find((a) => a.i === before)).toMatchObject({ seat: 1 });
    f.bots = 'auto';
    if (f.table.pendingBot !== null && !f.table.pendingBot.arrived) f.answerBot(f.table.pendingBot.reqId); // asked while manual
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.phase).toBe('BETWEEN_HANDS');
    expect(f.table.seats[1]).toBeNull();
    expect(exitView(f.table, { kind: 'seat', seat: 0 }).result!.botReveals.map((x) => x.seat)).toContain(1); // it played this hand
  });

  it('mid-hand updateBot: N-BOT-NEXT-HAND{update}; this hand keeps the old spec and name; the next hand has the new one', () => {
    const f = room();
    f.cmd({ t: 'START' });
    untilTurnOf(f, 0);
    const next = llmBot('Claude Sonnet', { style: 'aggressive', model: 'claude-sonnet-5-5' });
    const r = f.cmd({ t: 'UPDATE_BOT', seat: 1, bot: next }, 3);
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat: 1, change: 'update' } } }]);
    expect(f.table.seats[1]).toMatchObject({ nick: 'Claude', bot: { style: 'balanced', model: 'claude-haiku-5-5' }, nextBot: next });
    expect(projectView(f.table, { kind: 'bot', seat: 1 }).seats[1]!.occupant!.bot).toMatchObject({ style: 'balanced', model: 'claude-haiku-5-5' });
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    expect(exitView(f.table, { kind: 'seat', seat: 0 }).result!.botReveals.find((x) => x.seat === 1)).toMatchObject({ name: 'Claude', style: 'balanced', model: 'claude-haiku-5-5' });
    f.advance(REVEAL_COUNTDOWN_MS);
    expect(f.table.phase).toBe('IN_HAND');
    expect(f.table.seats[1]).toMatchObject({ nick: 'Claude Sonnet', bot: next });
    expect(f.table.seats[1]!.nextBot).toBeUndefined();
  });

  it('updateBot between hands applies at once without a notice; a bot not dealt in (added mid-hand) too', () => {
    const f = room();
    const r = f.cmd({ t: 'UPDATE_BOT', seat: 2, bot: { ...ruleBot('Rex'), style: 'tight' } }, 4);
    expect(f.table.seats[2]).toMatchObject({ bot: { style: 'tight' } });
    expect(sentTo(r.effects, 'all')).toEqual([]);
    f.cmd({ t: 'START' });
    f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Late') }); // WAITING_NEXT, not dealt
    const late = f.table.seats.findIndex((s) => s?.nick === 'Late');
    const r2 = f.cmd({ t: 'UPDATE_BOT', seat: late, bot: llmBot('Later') }, 5);
    expect(f.table.seats[late]).toMatchObject({ nick: 'Later' });
    expect(sentTo(r2.effects, 'all')).toEqual([]);
  });

  // Lead R4-L18 (optional engine test): the app's "change refused" toast (R3-L23 ①, AddBotSheet) promises that the
  // bot was not changed. reduceTable works on a copy and a refused input hands back the table it was given, so
  // neither the seat nor a pending next-hand spec moves, and nothing goes to the room.
  it('a refused updateBot (invalid spec, not a bot, a leaving bot) changes nothing: same table, H.NACK only', () => {
    const refusals: [string, (f: Friend) => void, number, BotSpec, string][] = [
      ['label over RECORD_LIMITS.name', () => undefined, 1, llmBot('x'.repeat(25)), 'E-ENG-INVALID-INIT'],
      ['empty label', () => undefined, 2, { ...ruleBot('Rex'), label: '' }, 'E-ENG-INVALID-INIT'],
      ['unknown style', () => undefined, 2, { ...ruleBot('Rex'), style: 'wild' as BotSpec['style'] }, 'E-ENG-INVALID-INIT'],
      ['the host seat (not a bot)', () => undefined, 0, ruleBot('Me'), 'E-ROOM-BAD-TRANSITION'],
      ['an empty seat', () => undefined, 3, ruleBot('Nobody'), 'E-ROOM-BAD-TRANSITION'],
      [
        'a bot leaving at hand end',
        (f) => {
          f.cmd({ t: 'START' });
          untilTurnOf(f, 0);
          f.cmd({ t: 'REMOVE_BOT', seat: 1 });
        },
        1,
        llmBot('Back'),
        'E-ROOM-BAD-TRANSITION',
      ],
      [
        'an invalid spec mid-hand (no pending next-hand spec either)',
        (f) => {
          f.cmd({ t: 'START' });
          untilTurnOf(f, 0);
        },
        1,
        llmBot('Claude', { model: 'm'.repeat(101) }),
        'E-ENG-INVALID-INIT',
      ],
    ];
    for (const [name, setup, seat, bot, code] of refusals) {
      const f = room();
      setup(f);
      const before = f.table;
      const seatBefore = JSON.stringify(before.seats[seat]); // a snapshot: an in-place write would show here
      const r = f.cmd({ t: 'UPDATE_BOT', seat, bot }, 9);
      expect(r.table, name).toBe(before); // the untouched original, not a copy
      expect(JSON.stringify(f.table.seats[seat]), name).toBe(seatBefore);
      expect(f.table.seats[seat]?.nextBot, name).toBeUndefined();
      expect(sentTo(r.effects, 'local'), name).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 9, code } }]);
      expect(sentTo(r.effects, 'all'), name).toEqual([]); // no N-BOT-NEXT-HAND, no view
      expect(r.effects.some((e) => e.t === 'SEND_VIEWS'), name).toBe(false);
    }
  });
});

/**
 * Host (seat 0), LLM bot Claude (seat 1), rule bot Rex (seat 2), guest c1 (seat 3); c2 joins mid-hand and waits. Claude
 * folds at its first turn — so it never reaches showdown and only the bot-after-hand rule can show its cards — and is
 * removed `when`: during that hand (its request in flight) or after it, between hands. `before` runs right after that
 * fold, while the hand is still played (a pending pause, close after this hand). Returns Claude's dealt cards.
 */
function removedFolder(when: 'mid-hand' | 'between', before: (f: Friend) => void = () => {}): { f: Friend; hole: string[]; handId: string } {
  const f = new Friend({ seatCount: 5 }, 'removed-folder');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Claude') });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.hello('c1');
  expect(f.seatOf('c1')).toBe(3);
  f.bots = 'manual';
  f.cmd({ t: 'START' });
  f.hello('c2'); // mid-hand: the waiting list (a 'waiting' viewer)
  const { handId } = f.table.hand!;
  const hole = f.table.hand!.seats.find((p) => p.seat === 1)!.hole.map(cardString);
  let folded = false;
  for (let g = 0; g < 200 && f.table.hand?.handId === handId && (f.table.phase === 'IN_HAND' || f.table.phase === 'CLOSING_AFTER_HAND'); g += 1) {
    const hand = f.table.hand!;
    const pending = f.table.pendingBot;
    if (hand.toAct === 0) f.act(hand.currentBet > hand.seats.find((p) => p.seat === 0)!.bet ? 'call' : 'check');
    else if (hand.toAct === 3) f.guestAct('c1', hand.currentBet > hand.seats.find((p) => p.seat === 3)!.bet ? 'call' : 'check');
    else if (pending !== null && !pending.arrived) {
      if (pending.seat === 1 && !folded) {
        if (when === 'mid-hand') f.cmd({ t: 'REMOVE_BOT', seat: 1 });
        f.answerBot(pending.reqId, { action: 'fold', amount: null, thought: 'leaving' });
        folded = true;
        before(f);
      } else f.answerBot(pending.reqId);
    } else f.advance(1500);
  }
  expect(folded).toBe(true);
  expect(f.table.hand!.handId).toBe(handId);
  expect(f.table.hand!.street).toBe('COMPLETE');
  expect(f.table.hand!.result!.showdown.some((x) => x.seat === 1)).toBe(false); // only the bot rule can show its cards
  if (when === 'between') f.cmd({ t: 'REMOVE_BOT', seat: 1 });
  expect(f.table.seats[1]).toBeNull();
  return { f, hole, handId };
}

const VIEWERS: Viewer[] = [{ kind: 'seat', seat: 0 }, { kind: 'seat', seat: 3 }, { kind: 'waiting', conn: 'c2' }];

describe('M-1 (R2 fix): a removed bot that folded is revealed and every hand-end view passes verifyView', () => {
  it.each(['mid-hand', 'between'] as const)('removed %s: host, seated guest and waiting guest get the end view with its reveal', (when) => {
    const { f, hole, handId } = removedFolder(when);
    expect(f.table.phase).toBe('BETWEEN_HANDS');
    for (const viewer of VIEWERS) {
      const v = exitView(f.table, viewer);
      expect(v.hand!.handId).toBe(handId);
      expect(v.result!.botReveals.find((r) => r.seat === 1)).toMatchObject({ name: 'Claude', holeCards: hole });
      expect(v.seats[1]!.occupant).toBeNull();
    }
  });

  it('a pause requested during that hand: the room pauses at hand end and its views still pass', () => {
    const { f } = removedFolder('mid-hand', (x) => x.cmd({ t: 'PAUSE' }));
    expect(f.table.phase).toBe('PAUSED');
    for (const viewer of VIEWERS) expect(exitView(f.table, viewer).result!.botReveals.map((r) => r.seat)).toContain(1);
  });

  it('close after this hand: the CLOSED view (the last record) passes too', () => {
    const { f } = removedFolder('mid-hand', (x) => x.cmd({ t: 'CLOSE', mode: 'after_hand' }));
    expect(f.table.phase).toBe('CLOSED');
    expect(exitView(f.table, { kind: 'seat', seat: 0 }).result!.botReveals.map((r) => r.seat)).toContain(1);
  });

  it('the next hand starts clean: nothing of the removed bot, every view passes', () => {
    const { f, handId } = removedFolder('mid-hand');
    f.bots = 'auto';
    f.advance(REVEAL_COUNTDOWN_MS);
    expect(f.table.hand!.handId).not.toBe(handId);
    expect(f.table.handBots).not.toContain(1);
    for (const viewer of VIEWERS.slice(0, 2)) expect(exitView(f.table, viewer).result).toBeNull();
  });
});
