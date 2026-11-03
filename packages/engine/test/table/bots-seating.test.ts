// Story 2-1 AC-12 (US4 AC4 logic, US12 AC2, SS5 rule 7 — rule bots; LLM bots are 3-1).
import { describe, expect, it } from 'vitest';
import { Friend, sentTo } from '../helpers/friend';
import { ruleBot } from '../helpers/table';

describe('AC-12 bots in a friend room', () => {
  it('waiting room: addBot takes the first empty seat at once with settings.startStack (not a hard-coded 10000)', () => {
    const f = new Friend({ startStack: 4321 });
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rob') }, 1);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.ACK', s: 0, b: { c: 1 } }]);
    expect(f.table.seats[1]).toMatchObject({ kind: 'bot', nick: 'Rob', stack: 4321, status: 'ACTIVE' });
    expect(sentTo(r.effects, 'all')).toEqual([]); // no notice while no hand runs
  });

  it('mid-hand add: WAITING_NEXT + N-BOT-NEXT-HAND{seat, add}, dealt from the next hand', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'START' });
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Late') }, 2);
    const seat = f.table.seats.findIndex((s) => s?.nick === 'Late');
    expect(f.table.seats[seat]).toMatchObject({ status: 'WAITING_NEXT' });
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat, change: 'add' } } }]);
    expect(f.table.hand!.seats.some((p) => p.seat === seat)).toBe(false);
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.hand!.seats.some((p) => p.seat === seat)).toBe(true);
  });

  it('mid-hand remove of a dealt bot: it plays the hand out, N-BOT-NEXT-HAND{seat, remove}, gone at hand end; between hands it goes at once', () => {
    const f = new Friend();
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Bye') });
    f.cmd({ t: 'START' });
    const r = f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 3);
    expect(sentTo(r.effects, 'all')).toEqual([{ v: 1, t: 'H.NOTICE', s: 0, b: { code: 'N-BOT-NEXT-HAND', p: { seat: 1, change: 'remove' } } }]);
    expect(f.table.seats[1]).toMatchObject({ leaving: true });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.seats[1]).toBeNull();
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Two') });
    f.cmd({ t: 'REMOVE_BOT', seat: 1 }, 4);
    expect(f.table.seats[1]).toBeNull();
  });

  it('capacity_rule: a full table (seats + waiting list) answers addBot E-ROOM-SEATS-FULL; updateBot changes spec and label', () => {
    const f = new Friend({ seatCount: 3 });
    f.hello('c1');
    f.cmd({ t: 'START' });
    f.hello('w1'); // the last free seat is promised to the waiting guest
    const before = f.table;
    const r = f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('NoRoom') }, 5);
    expect(r.table).toBe(before);
    expect(sentTo(r.effects, 'local')).toEqual([{ v: 1, t: 'H.NACK', s: 0, b: { c: 5, code: 'E-ROOM-SEATS-FULL' } }]);
    const g = new Friend();
    g.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Old') });
    g.cmd({ t: 'UPDATE_BOT', seat: 1, bot: { ...ruleBot('New'), style: 'tight' } }, 6);
    expect(g.table.seats[1]).toMatchObject({ nick: 'New', bot: { style: 'tight', label: 'New' } });
    g.cmd({ t: 'UPDATE_BOT', seat: 0, bot: ruleBot('Me') }, 7); // the host seat is not a bot
    expect(g.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
  });
});
