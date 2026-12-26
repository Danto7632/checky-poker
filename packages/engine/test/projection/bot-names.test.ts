// Story 3-1 AC-18 engine part (R1-L4 bot_names, D31 P2): in the bot viewer's projection every human seat is named by
// its seat label 'Seat N' (N = SeatIndex + 1, the screen's seat.sr number), bots keep their names, and no other viewer
// changes. Room: host Mina (seat 0), guest Kenji (seat 1), waiting guest Ryo, LLM bot 'House 1', rule bot 'Rex'.
import { describe, expect, it } from 'vitest';
import { projectView } from '../../src/projection/project';
import { verifyView } from '../../src/projection/verify';
import type { Viewer } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { llmBot, ruleBot } from '../helpers/table';

function room() {
  const f = new Friend({ seatCount: 5 }, 'names');
  f.hello('c1', { nick: 'Kenji' });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('House 1') });
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.cmd({ t: 'START' });
  f.watch('w1', { nick: 'Ryo' }); // watching (seat 4 stays empty)
  return f;
}
const names = (f: Friend, v: Viewer) => projectView(f.table, v).seats.map((s) => s.occupant?.name ?? null);

describe('AC-18 bot viewer: human seats are seat labels', () => {
  it('bot views: Seat 1, Seat 2, bot names as they are; verifyView passes; no human nickname anywhere in the view', () => {
    const f = room();
    expect(Object.values(f.table.conns).filter((c) => c.seat === null).map((c) => c.nick)).toEqual(['Ryo']);
    for (const seat of [2, 3]) {
      const v = projectView(f.table, { kind: 'bot', seat });
      expect(v.seats.map((s) => s.occupant?.name ?? null)).toEqual(['Seat 1', 'Seat 2', 'House 1', 'Rex', null]);
      expect(() => verifyView(v, f.table, { kind: 'bot', seat })).not.toThrow();
      const json = JSON.stringify(v);
      for (const nick of ['Mina', 'Kenji', 'Ryo']) expect(json).not.toContain(nick);
    }
  });

  it('every other viewer keeps the names (regression): host seat, guest seat, waiting guest', () => {
    const f = room();
    const real = ['Mina', 'Kenji', 'House 1', 'Rex', null];
    expect(names(f, { kind: 'seat', seat: 0 })).toEqual(real);
    expect(names(f, { kind: 'seat', seat: 1 })).toEqual(real);
    expect(names(f, { kind: 'watcher', conn: 'w1' })).toEqual(real);
    expect(projectView(f.table, { kind: 'watcher', conn: 'w1' }).room.watchers?.map((w) => w.name)).toEqual(['Ryo']);
  });
});
