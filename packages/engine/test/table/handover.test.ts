// HANDOVER (ux37 rule 9): the room moves to a connected guest between hands (or when the running hand ends), the
// handed-over state carries no card and no bot thought, and resumeTable lets the receiving device go on with it.
import { describe, expect, it } from 'vitest';
import { cardString } from '../../src/cards/card';
import type { RoomHandover } from '../../src/protocol/messages';
import type { Effect } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { Harness, ruleBot, tableConfig } from '../helpers/table';

const handovers = (fx: Effect[]) => fx.filter((e): e is Extract<Effect, { t: 'HANDOVER' }> => e.t === 'HANDOVER');

function room(tournament = false): Friend {
  const h = new Friend(tournament ? { tournamentMinutes: 5, startStack: 1000 } : {});
  h.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('B1') });
  h.watch('c1');
  h.msg('c1', 'G.TAKE_SEAT', { seat: 3, entry: 'now' });
  return h;
}

/** Plays until the running hand is over, the guest and host checking or calling. */
function finishHand(h: Friend): void {
  for (let i = 0; i < 400 && (h.table.phase === 'IN_HAND' || h.table.phase === 'CLOSING_AFTER_HAND'); i += 1) {
    const hand = h.table.hand!;
    if (hand.toAct === 3 && h.table.seats[3]?.connected === true) {
      h.guestAct('c1', 'call');
      if (h.errors().length > 0) h.guestAct('c1', 'check');
      continue;
    }
    const next = [...h.timers.values()].sort((a, b) => a - b)[0];
    if (next === undefined) break;
    h.advance(next - h.now);
  }
}

/** The pause after a hand, to its end. */
function countdown(h: Friend): void {
  h.advance(h.timers.get('next')! - h.now);
}

describe('handover', () => {
  it('between hands: at once, to that guest only, and the room stops its timers', () => {
    const h = room();
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    const [ho] = handovers(h.effects());
    expect(ho!.conn).toBe('c1');
    expect(ho!.state.hostSeat).toBe(3);
    expect(ho!.state.seats[0]).toMatchObject({ kind: 'human', rpk: 'rpkHostDeviceKey000000' });
    expect(ho!.state.seats[1]).toMatchObject({ kind: 'bot', bot: { label: 'B1' } });
    expect(h.table.handover).toBeNull();
  });

  it('during a hand: after it, once the countdown is over (the result stays readable), even when a pause was asked; no card and no thought in it', () => {
    const h = room();
    h.cmd({ t: 'START' });
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    expect(handovers(h.effects())).toHaveLength(0);
    expect(h.table.handover).toEqual({ seat: 3, leave: false });
    const hole = h.table.hand!.seats.flatMap((p) => p.hole.map(cardString));
    let state: RoomHandover | null = null;
    const before = h.log.length;
    h.cmd({ t: 'PAUSE' });
    finishHand(h);
    expect(h.table.phase).toBe('BETWEEN_HANDS');
    expect(h.log.slice(before).flatMap(handovers)).toHaveLength(0);
    countdown(h);
    for (const fx of h.log.slice(before)) for (const e of handovers(fx)) state = e.state;
    expect(state).not.toBeNull();
    expect(h.timers.has('next')).toBe(false); // no next deal: the room has gone
    expect(h.table.handNo).toBe(1);
    expect(h.table.turnTimerId).toBeNull();
    const json = JSON.stringify(state);
    for (const c of hole) expect(json).not.toContain(`"${c}"`);
    for (const key of ['holeCards', 'cards', 'deck', 'board', 'thought', 'decisions', 'reveals']) expect(json).not.toContain(`"${key}"`);
    expect(state!.handNo).toBe(1);
    expect(state!.handsPlayed).toBe(1);
  });

  it('leave: my seat is emptied first', () => {
    const h = room();
    h.cmd({ t: 'HANDOVER', seat: 3, leave: true });
    const [ho] = handovers(h.effects());
    expect(ho!.state.seats[0]).toBeNull();
    expect(h.table.hostSeat).toBeNull();
  });

  it('refused for a bot, an empty seat, my own seat, or a guest no longer connected', () => {
    const h = room();
    for (const seat of [1, 2, 0]) {
      h.cmd({ t: 'HANDOVER', seat, leave: false });
      expect(handovers(h.effects())).toHaveLength(0);
    }
    h.gone('c1');
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    expect(handovers(h.effects())).toHaveLength(0);
  });

  it('a receiver gone by hand end cancels it quietly and the room goes on', () => {
    const h = room();
    h.cmd({ t: 'START' });
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    h.gone('c1');
    finishHand(h);
    countdown(h);
    expect(h.table.handover).toBeNull();
    expect(h.table.phase).toBe('IN_HAND');
    expect(h.table.handNo).toBe(2);
  });

  it('a pause during the countdown does the pending handover at once', () => {
    const h = room();
    h.cmd({ t: 'START' });
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    finishHand(h);
    h.cmd({ t: 'PAUSE' });
    expect(handovers(h.effects())).toHaveLength(1);
    expect(h.timers.has('next')).toBe(false);
  });

  it('resumeTable: the receiving device runs the room on its own seat; others wait to come back; bots stay', () => {
    const h = room(true);
    h.cmd({ t: 'START' });
    h.cmd({ t: 'HANDOVER', seat: 3, leave: false });
    finishHand(h);
    countdown(h);
    const sent = h.log.flatMap(handovers).at(-1)!.state;
    expect(sent.tournament).toMatchObject({ level: 1, entrants: 3, baseSb: 50, baseBb: 100 });
    const guest = { rpk: 'rpk-c1', nick: 'Nc1', avatarSeed: 1, lang: 'en' as const };
    const next = new Harness({ ...tableConfig('friend', sent.settings), resume: sent }, 'resume', guest);
    next.input({ t: 'ONLINE', online: true });
    const t = next.table;
    expect(t.hostSeat).toBe(3);
    expect(t.seats[3]).toMatchObject({ isHost: true, connected: true, rpk: 'rpk-c1' });
    expect(t.seats[0]).toMatchObject({ kind: 'human', isHost: false, connected: false });
    expect(t.seats[1]).toMatchObject({ kind: 'bot', connected: true });
    expect(t.handNo).toBe(1);
    expect(t.buttonSeat).toBe(sent.buttonSeat);
    expect(t.tournament).toMatchObject({ running: true, level: 1, levelDeadline: null, levelLeftMs: sent.tournament!.levelMs });
    // START goes on with the same tournament (no reset), the level clock running again from this deal.
    next.cmd({ t: 'START' });
    expect(next.table.handNo).toBe(2);
    expect(next.table.tournament!.levelDeadline).toBe(next.table.nowMs + sent.tournament!.levelMs);
    expect(next.table.tournament!.entrants).toBe(3);
  });
});
