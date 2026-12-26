// Tournament mode (ux37 rule 5): levels rise only on a deal, the clock stands still while paused, eliminations are
// placed, the last player with chips wins at countdown end, and START begins a new tournament.
import { describe, expect, it } from 'vitest';
import { legalActions } from '../../src/hand/legal';
import type { TableState } from '../../src/table/state';
import { levelMultiplier, onDeal, seatsOpen, stopLevelClock, tournamentHandEnd, tournamentView } from '../../src/table/tournament';
import { Friend } from '../helpers/friend';
import { ruleBot } from '../helpers/table';

/** Bots shove every decision, so hands end in all-ins and somebody busts quickly. */
class Shove extends Friend {
  override answerBot(reqId: string) {
    return this.input({ t: 'BOT_DECISION', reqId, decision: { action: 'allin', amount: null }, code: null });
  }
}

/** Moves the table clock as an input at that time would (t.nowMs is what the tournament reads). */
function tick(h: Shove, ms: number): void {
  h.now += ms;
  h.table.nowMs = h.now;
}

function room(bots = 2, minutes: 3 | 5 = 3): Shove {
  const h = new Shove({ tournamentMinutes: minutes, startStack: 1000 });
  for (let i = 0; i < bots; i += 1) h.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot(`B${i + 1}`) });
  return h;
}

/** The host calls or checks; timers fire in order until `until` holds. */
function drive(h: Shove, until: (t: TableState) => boolean, steps = 4000): void {
  for (let i = 0; i < steps && !until(h.table); i += 1) {
    const hand = h.table.hand;
    if (hand !== null && hand.toAct === 0 && h.table.hostSeat === 0 && h.table.phase === 'IN_HAND') {
      h.act(legalActions(hand, 0)!.call ? 'call' : 'check');
      continue;
    }
    const next = [...h.timers.values()].sort((a, b) => a - b)[0];
    if (next === undefined) break;
    h.advance(next - h.now);
  }
}

describe('tournament levels', () => {
  it('multiplies the start blinds 1,2,3,4,6,8,12,16,24,32,48,64 and keeps doubling every two levels', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(levelMultiplier)).toEqual([1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128]);
  });

  it('START runs it: seats closed, entrants counted, level 1 at the start blinds, the clock running from the deal', () => {
    const h = room();
    expect(seatsOpen(h.table)).toBe(true);
    h.cmd({ t: 'START' });
    const tour = h.table.tournament!;
    expect(tour.running).toBe(true);
    expect(tour.entrants).toBe(3);
    expect(seatsOpen(h.table)).toBe(false);
    expect(tour.levelDeadline).toBe(h.now + 3 * 60_000);
    expect(tournamentView(h.table)).toMatchObject({ running: true, level: 1, levelMs: 180_000, next: { sb: 100, bb: 200 }, entrants: 3 });
    expect(h.table.config.settings).toMatchObject({ sb: 50, bb: 100 });
  });

  it('the level rises only when a hand is dealt, never mid-hand', () => {
    const h = room();
    h.cmd({ t: 'START' });
    tick(h, 3 * 60_000 + 1); // the level time is up while hand 1 still runs
    expect(h.table.config.settings.bb).toBe(100);
    expect(h.table.tournament!.level).toBe(1);
    onDeal(h.table); // what startHand does before the next deal
    expect(h.table.tournament!.level).toBe(2);
    expect(h.table.config.settings).toMatchObject({ sb: 100, bb: 200 });
    expect(h.table.tournament!.levelDeadline).toBe(h.table.nowMs + 180_000);
  });

  it('the clock stands still while the room is paused and runs again from the next deal', () => {
    const h = room();
    h.cmd({ t: 'START' });
    tick(h, 60_000);
    stopLevelClock(h.table);
    tick(h, 10 * 60_000); // a long pause
    expect(tournamentView(h.table)!.levelMs).toBe(120_000);
    onDeal(h.table);
    expect(h.table.tournament!.level).toBe(1);
    expect(tournamentView(h.table)!.levelMs).toBe(120_000);
  });
});

describe('tournament eliminations and finish', () => {
  it('a hand-end elimination: several out in one hand are placed by their start stack, bots leave, people watch', () => {
    const h = room(3);
    h.hello('c1');
    h.msg('c1', 'G.TAKE_SEAT', { seat: 4, entry: 'now' });
    h.cmd({ t: 'START' });
    const t = h.table;
    const hand = t.hand!;
    // Fake a finished hand: seats 1 (a bot, started with 1000) and 4 (a guest, started with 1000 too, higher seat) bust.
    t.hand = { ...hand, startStacks: hand.startStacks.map((x) => ({ ...x, stack: x.seat === 1 ? 1000 : x.seat === 4 ? 400 : x.stack })) };
    t.seats[1]!.stack = 0;
    t.seats[4]!.stack = 0;
    tournamentHandEnd(t);
    expect(t.tournament!.places).toEqual([
      { place: 4, name: 'B1', kind: 'bot' },
      { place: 5, name: 'Nc1', kind: 'human' },
    ]);
    expect(t.seats[1]).toBeNull();
    expect(t.seats[4]).toBeNull();
    expect(t.conns['c1']!.seat).toBeNull(); // watching, still connected
  });

  it('plays real hands to the end: every entrant placed once, the winner first, phase WAITING, seats open again', () => {
    const h = room(2);
    h.cmd({ t: 'START' });
    drive(h, (t) => t.tournament!.finished);
    const t = h.table;
    expect(t.tournament!.finished).toBe(true);
    expect(t.tournament!.running).toBe(false);
    expect(t.phase).toBe('WAITING');
    expect(seatsOpen(t)).toBe(true);
    expect(t.tournament!.places.map((p) => p.place)).toEqual([1, 2, 3]);
    const seated = t.seats.filter((s) => s !== null);
    expect(seated).toHaveLength(1);
    expect(t.tournament!.places[0]!.name).toBe(seated[0]!.nick);
    expect(seated[0]!.stack).toBe(3000); // no refill on the way: every chip is with the winner
    expect(tournamentView(t)).toMatchObject({ running: false, finished: true, levelMs: null, next: null });
    expect(h.timers.has('next')).toBe(false);
  });

  it('START after a finish begins a new tournament: start stacks, level 1, no places', () => {
    const h = room(2);
    h.cmd({ t: 'START' });
    drive(h, (t) => t.tournament!.finished);
    const free = h.table.seats.findIndex((s, i) => s === null && i > 0);
    h.cmd({ t: 'ADD_BOT', seat: free, bot: ruleBot('New') });
    if (h.table.hostSeat === null) h.cmd({ t: 'TAKE_SEAT', seat: 0, entry: 'now' });
    h.cmd({ t: 'START' });
    const tour = h.table.tournament!;
    expect(tour).toMatchObject({ running: true, finished: false, level: 1, places: [] });
    expect(h.table.config.settings).toMatchObject({ sb: 50, bb: 100 });
    expect(h.table.hand!.startStacks.every((x) => x.stack === 1000)).toBe(true);
  });

  it('play again: whoever was knocked out has the same seat back, bots too, without sitting down by hand; who left on their own has not', () => {
    const h = room(2);
    h.watch('c1');
    h.msg('c1', 'G.TAKE_SEAT', { seat: 4, entry: 'now' });
    h.watch('c2');
    h.msg('c2', 'G.TAKE_SEAT', { seat: 5, entry: 'now' });
    h.cmd({ t: 'START' });
    h.msg('c2', 'G.STAND_UP', {}); // on their own: watches the next one too
    drive(h, (t) => t.tournament!.finished);
    expect(h.table.tournament!.finished).toBe(true);
    expect(h.table.seats.filter((s) => s !== null).length).toBeLessThan(4); // only the winner is left on a seat
    h.cmd({ t: 'START' });
    expect(h.errors()).toEqual([]);
    expect(h.table.tournament).toMatchObject({ running: true, finished: false, entrants: 4, level: 1, places: [] });
    expect(h.table.seats.map((s) => s?.nick ?? null)).toEqual([h.table.seats[0]!.nick, 'B1', 'B2', null, 'Nc1', null]);
    expect(h.table.hostSeat).toBe(0);
    expect(h.seatOf('c1')).toBe(4);
    expect(h.table.hand!.startStacks.map((x) => x.stack)).toEqual([1000, 1000, 1000, 1000]);
  });

  it('others leaving between hands ends it at once', () => {
    const h = room(1);
    h.hello('c1');
    h.msg('c1', 'G.TAKE_SEAT', { seat: 3, entry: 'now' });
    h.cmd({ t: 'START' });
    drive(h, (t) => t.phase === 'BETWEEN_HANDS' || t.tournament!.finished);
    if (h.table.tournament!.finished) return; // the first hand already decided it
    h.cmd({ t: 'REMOVE_BOT', seat: 1 });
    h.msg('c1', 'G.LEAVE', {});
    expect(h.table.tournament!.finished).toBe(true);
    expect(h.table.phase).toBe('WAITING');
    expect(h.table.tournament!.places.map((p) => p.place)).toEqual([1, 2, 3]);
  });

  it('bots are not refilled and a sitting-out or absent player is still dealt, checked/folded after 1 s', () => {
    const h = room(1);
    h.hello('c1');
    h.msg('c1', 'G.TAKE_SEAT', { seat: 2, entry: 'now' });
    h.cmd({ t: 'START' });
    h.gone('c1');
    drive(h, (t) => t.hand?.toAct === 2 || t.phase !== 'IN_HAND', 200);
    if (h.table.hand?.toAct === 2) {
      expect(h.table.turnDeadline! - h.now).toBe(1000);
    }
    drive(h, (t) => t.handNo >= 2 || t.tournament!.finished, 400);
    if (!h.table.tournament!.finished) expect(h.table.hand!.seats.some((p) => p.seat === 2) || h.table.seats[2] === null).toBe(true);
  });
});
