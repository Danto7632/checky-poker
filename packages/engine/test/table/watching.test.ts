// ux37 rules 1-4, 6, 7 and the watching host: guests come in watching, take an empty seat (now / at the big blind),
// stand up mid-hand, watchers see cards per settings.spectatorCards (never more for a seat or a bot), SHOW, REACT.
import { describe, expect, it } from 'vitest';
import { projectView, verifyView } from '../../src/projection';
import { createSeededRng } from '../../src/util/rng';
import { startHand } from '../../src/table/between-hands';
import { reduceTable } from '../../src/table/reduce';
import type { TableState, Viewer } from '../../src/table/state';
import { Friend, sentTo } from '../helpers/friend';
import { ruleBot } from '../helpers/table';

const nack = (f: Friend, conn: string): string | null => {
  const e = sentTo(f.effects(), conn).find((x) => x.t === 'H.NACK');
  return e?.t === 'H.NACK' ? e.b.code : null;
};
const cardsOf = (t: TableState, v: Viewer): (string[] | null)[] => projectView(t, v).seats.map((s) => s.occupant?.inHand?.cards ?? null);
const withCards = (t: TableState, spectatorCards: 'live' | 'after' | 'hidden' | undefined): TableState => {
  const { spectatorCards: _old, ...settings } = t.config.settings;
  return { ...t, config: { ...t.config, settings: spectatorCards === undefined ? settings : { ...settings, spectatorCards } } };
};

/** Host + c1 seated + a bot, w1 watching, a hand running. */
function running(over = {}): Friend {
  const f = new Friend(over);
  f.hello('c1');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') });
  f.watch('w1');
  f.cmd({ t: 'START' });
  expect(f.table.phase).toBe('IN_HAND');
  return f;
}

describe('ux37 rule 2: take a seat', () => {
  it('free seat before the first hand: H.ACK, ACTIVE, start stack; the watcher list loses it', () => {
    const f = new Friend({ startStack: 5000 });
    f.watch('w1');
    const r = f.msg('w1', 'G.TAKE_SEAT', { seat: 3, entry: 'next_bb' }, 4);
    expect(sentTo(r.effects, 'w1')).toEqual([{ v: 1, t: 'H.ACK', s: 0, b: { c: 4 } }]);
    expect(f.table.seats[3]).toMatchObject({ rpk: 'rpk-w1', nick: 'Nw1', status: 'ACTIVE', stack: 5000, isHost: false });
    expect(f.seatOf('w1')).toBe(3);
    expect(projectView(f.table, { kind: 'seat', seat: 3 }).room.watchers).toEqual([]);
  });

  it('a taken seat -> H.NACK E-ROOM-SEATS-FULL, nothing changes; a seated guest cannot take a second one', () => {
    const f = new Friend();
    f.hello('c1');
    f.watch('w1');
    const before = JSON.stringify(f.table);
    f.msg('w1', 'G.TAKE_SEAT', { seat: 1, entry: 'now' }, 2);
    expect(nack(f, 'w1')).toBe('E-ROOM-SEATS-FULL');
    expect(JSON.stringify(f.table)).toBe(before);
    f.msg('c1', 'G.TAKE_SEAT', { seat: 3, entry: 'now' }, 5);
    expect(nack(f, 'c1')).toBe('E-ROOM-BAD-TRANSITION');
    expect(f.table.seats[3]).toBeNull();
  });

  it('locked: no newcomer, but someone already watching can still sit down', () => {
    const f = new Friend();
    f.watch('w1');
    f.cmd({ t: 'LOCK', on: true });
    f.watch('x');
    expect(sentTo(f.effects(), 'x')[0]).toMatchObject({ t: 'H.REJECT', b: { code: 'E-JOIN-LOCKED' } });
    f.msg('w1', 'G.TAKE_SEAT', { seat: 2, entry: 'now' });
    expect(f.seatOf('w1')).toBe(2);
  });

  it('after the game started: now mid-hand = WAITING_NEXT and dealt the next hand; between hands = ACTIVE; next_bb = WAITING_BB', () => {
    const f = running();
    f.msg('w1', 'G.TAKE_SEAT', { seat: 3, entry: 'now' });
    expect(f.table.seats[3]?.status).toBe('WAITING_NEXT');
    expect(f.table.hand!.seats.map((p) => p.seat)).not.toContain(3);
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.hand!.seats.map((p) => p.seat)).toContain(3);

    const g = running();
    g.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    g.msg('w1', 'G.TAKE_SEAT', { seat: 4, entry: 'now' });
    expect(g.table.seats[4]?.status).toBe('ACTIVE');
    g.watch('w2');
    g.msg('w2', 'G.TAKE_SEAT', { seat: 5, entry: 'next_bb' });
    expect(g.table.seats[5]?.status).toBe('WAITING_BB');
  });

  it('next_bb: the newcomer is in within one round, as the big blind of their first hand and never the button', () => {
    // 2..5 players on every choice of seats, the newcomer on every free seat, from every place of the button.
    let cases = 0;
    for (let mask = 0; mask < 32; mask += 1) {
      const players = [1, 2, 3, 4, 5].filter((s) => (mask & (1 << (s - 1))) !== 0);
      if (players.length < 1 || players.length > 4) continue;
      for (const seat of [1, 2, 3, 4, 5].filter((s) => !players.includes(s))) {
        const f = new Friend({ startStack: 100_000 }, `bb-${mask}`);
        for (const s of players) f.cmd({ t: 'ADD_BOT', seat: s, bot: ruleBot(`B${s}`) });
        f.watch('w1');
        f.cmd({ t: 'START' });
        f.msg('w1', 'G.TAKE_SEAT', { seat, entry: 'next_bb' });
        for (let start = 0; start <= players.length; start += 1) {
          const t: TableState = JSON.parse(JSON.stringify(f.table));
          t.phase = 'BETWEEN_HANDS';
          t.buttonSeat = [0, ...players][start]!;
          let first: { bb: number; button: number } | null = null;
          let hands = 0;
          while (first === null && hands <= players.length + 1) {
            hands += 1;
            t.phase = 'BETWEEN_HANDS';
            startHand(t, [], { rng: createSeededRng(`${mask}-${seat}-${start}-${hands}`), clock: { nowMs: () => 0 } });
            if (t.hand!.seats.some((p) => p.seat === seat)) first = { bb: t.hand!.bbSeat, button: t.hand!.buttonSeat };
          }
          expect(first, `${players} + ${seat}, button from ${t.buttonSeat}`).not.toBeNull();
          expect(first!.bb).toBe(seat);
          expect(first!.button).not.toBe(seat);
          cases += 1;
        }
      }
    }
    expect(cases).toBeGreaterThan(200);
  });

  it('next_bb, two newcomers: one a hand, both in within two rounds', () => {
    const f = new Friend({ startStack: 100_000 });
    f.cmd({ t: 'ADD_BOT', seat: 2, bot: ruleBot('Rex') });
    f.watch('w1');
    f.watch('w2');
    f.cmd({ t: 'START' });
    f.msg('w1', 'G.TAKE_SEAT', { seat: 1, entry: 'next_bb' });
    f.msg('w2', 'G.TAKE_SEAT', { seat: 3, entry: 'next_bb' });
    const joined: number[][] = [];
    let before = f.table.hand!.seats.map((p) => p.seat);
    for (let i = 0; i < 6; i += 1) {
      f.table.phase = 'BETWEEN_HANDS';
      startHand(f.table, [], { rng: createSeededRng(`two-${i}`), clock: { nowMs: () => 0 } });
      const now = f.table.hand!.seats.map((p) => p.seat);
      const fresh = now.filter((s) => !before.includes(s));
      if (fresh.length > 0) expect(fresh).toEqual([f.table.hand!.bbSeat]);
      joined.push(fresh);
      before = now;
    }
    expect(joined.flat().sort()).toEqual([1, 3]);
  });

  it('a tournament closes the seats once it runs (seatsOpen false): H.NACK, the seat stays empty', () => {
    const f = new Friend({ tournamentMinutes: 5 });
    f.hello('c1');
    f.watch('w1');
    f.cmd({ t: 'START' });
    expect(projectView(f.table, { kind: 'watcher', conn: 'w1' }).room.seatsOpen).toBe(false);
    f.msg('w1', 'G.TAKE_SEAT', { seat: 2, entry: 'now' }, 3);
    expect(nack(f, 'w1')).toBe('E-ROOM-BAD-TRANSITION');
    expect(f.table.seats[2]).toBeNull();
    expect(projectView(f.table, { kind: 'seat', seat: 1 }).me.canRefill).toBe(false);
  });
});

describe('ux37 rule 3: stand up', () => {
  it('mid-hand: folded (LEFT for the rest of the hand), the conn keeps watching, removed at hand end', () => {
    const f = running();
    const seat = f.seatOf('c1')!;
    f.msg('c1', 'G.STAND_UP', {});
    expect(f.table.hand!.seats.find((p) => p.seat === seat)?.folded).toBe(true);
    expect(f.table.seats[seat]).toMatchObject({ status: 'LEFT', leaving: true });
    expect(f.table.conns.c1).toMatchObject({ seat: null });
    const v = projectView(f.table, { kind: 'watcher', conn: 'c1' });
    verifyView(v, f.table, { kind: 'watcher', conn: 'c1' });
    expect(v.me).toMatchObject({ role: 'spectator', seat: null, holeCards: null });
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    expect(f.table.seats[seat]).toBeNull();
    expect(f.table.conns.c1).toMatchObject({ seat: null });
  });

  it('the host stands up between hands: hostSeat null, still the host (LOCK works), and sits again with TAKE_SEAT', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'STAND_UP' });
    expect(f.table.hostSeat).toBeNull();
    expect(f.table.seats[0]).toBeNull();
    const v = projectView(f.table, { kind: 'watcher', conn: null });
    expect(v.me).toMatchObject({ role: 'host', seat: null });
    expect(v.room.watchers).toEqual([{ name: 'Mina', avatarSeed: 7, isMe: true, isHost: true }]);
    f.cmd({ t: 'LOCK', on: true });
    expect(f.table.locked).toBe(true);
    f.cmd({ t: 'TAKE_SEAT', seat: 2, entry: 'now' }, 9);
    expect(f.table.hostSeat).toBe(2);
    expect(f.table.seats[2]).toMatchObject({ isHost: true, rpk: f.table.hostId!.rpk });
  });
});

describe('chips stay with the person who stands up', () => {
  it('stand up and sit again: the same chips, not a new start stack; not while the old seat is still in the hand', () => {
    const f = new Friend({ startStack: 5000 });
    f.hello('c1');
    f.hello('c2');
    f.cmd({ t: 'START' });
    f.msg('c1', 'G.STAND_UP', {}, 3);
    f.msg('c1', 'G.TAKE_SEAT', { seat: 4, entry: 'now' }, 4);
    expect(nack(f, 'c1')).toBe('E-ROOM-BAD-TRANSITION');
    const seat = f.table.seats.find((s) => s?.rpk === 'rpk-c1')!.seat;
    f.cmd({ t: 'STAND_UP' }); // the host goes too: one player left, the hand ends
    expect(f.table.phase).toBe('BETWEEN_HANDS');
    const left = f.table.hand!.result!.endStacks.find((x) => x.seat === seat)!.stack;
    f.msg('c1', 'G.TAKE_SEAT', { seat: 4, entry: 'now' }, 5);
    expect(f.table.seats[4]).toMatchObject({ rpk: 'rpk-c1', stack: left });
    f.cmd({ t: 'TAKE_SEAT', seat: 5, entry: 'now' });
    expect(f.table.seats[5]!.stack + left + f.table.seats.find((s) => s?.rpk === 'rpk-c2')!.stack).toBe(15_000);
  });
});

describe('host watching (config.hostWatches)', () => {
  it('no host seat; room commands work; ACT / SIT / REFILL do not; chat and the other-tab rule still do', () => {
    const f = new Friend({}, 'watch-host', false, { hostWatches: true });
    expect(f.table.seats.every((s) => s === null)).toBe(true);
    expect(f.table.hostSeat).toBeNull();
    f.hello('c1');
    f.hello('c2');
    expect([f.seatOf('c1'), f.seatOf('c2')]).toEqual([0, 1]);
    f.cmd({ t: 'START' });
    expect(f.table.phase).toBe('IN_HAND');
    f.cmd({ t: 'SIT', mode: 'out' }, 1);
    expect(f.errors()).toContain('E-ROOM-BAD-TRANSITION');
    f.cmd({ t: 'CHAT', text: 'hello all' }, 2);
    expect(sentTo(f.effects(), 'local')).toContainEqual({ v: 1, t: 'H.ACK', s: 0, b: { c: 2 } });
    f.watch('x', { rpk: f.table.hostId!.rpk });
    expect(sentTo(f.effects(), 'x')[0]).toMatchObject({ t: 'H.REJECT', b: { code: 'E-JOIN-OTHER-TAB' } });
    const v = projectView(f.table, { kind: 'watcher', conn: null });
    verifyView(v, f.table, { kind: 'watcher', conn: null });
    expect(v.me.holeCards).toBeNull();
    expect(cardsOf(f.table, { kind: 'watcher', conn: null }).every((c) => c === null)).toBe(true);
  });

  it('createTable refuses the new settings outside friend rooms', () => {
    expect(() => new Friend({}, 'x', false, { kind: 'practice', hostWatches: true })).toThrow();
    expect(() => new Friend({ spectatorCards: 'live' }, 'x', false, { kind: 'practice' })).toThrow();
    expect(() => new Friend({ tournamentMinutes: 7 as 5 })).toThrow();
  });
});

describe('ux37 rule 4: watcher cards (projection and verifyView each)', () => {
  const W: Viewer = { kind: 'watcher', conn: 'w1' };

  it("'live': every dealt seat's cards during the hand, to the watcher only", () => {
    const f = running({ spectatorCards: 'live' });
    const dealt = f.table.hand!.seats.map((p) => p.seat);
    const cards = cardsOf(f.table, W);
    for (const seat of dealt) expect(cards[seat]).toHaveLength(2);
    expect(() => verifyView(projectView(f.table, W), f.table, W)).not.toThrow();
    expect(projectView(f.table, W).result).toBeNull(); // no bot thought before the hand ends
  });

  it("'after': nothing during the hand, everything once COMPLETE; 'hidden' / absent: what a player sees", () => {
    const f = running({ spectatorCards: 'after' });
    expect(cardsOf(f.table, W).every((c) => c === null)).toBe(true);
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    const cards = cardsOf(f.table, W);
    for (const p of f.table.hand!.seats) expect(cards[p.seat]).toHaveLength(2);
    expect(() => verifyView(projectView(f.table, W), f.table, W)).not.toThrow();
    for (const setting of ['hidden', undefined] as const) {
      const t = withCards(f.table, setting);
      expect(cardsOf(t, W)).toEqual(cardsOf(t, { kind: 'seat', seat: 1 }).map((c, seat) => (seat === 1 ? null : c)));
    }
  });

  it('leak checks: a seated view and a bot view are the same with live watching; verifyView blocks live cards elsewhere', () => {
    const f = running({ spectatorCards: 'live' });
    const hidden = withCards(f.table, 'hidden');
    // Everything but the setting itself (room.settings carries it to every viewer).
    const same = (t: TableState, v: Viewer) => {
      const view = projectView(t, v);
      return { ...view, room: { ...view.room, settings: { ...view.room.settings, spectatorCards: null } } };
    };
    for (const v of [{ kind: 'seat', seat: 0 }, { kind: 'seat', seat: 1 }, { kind: 'bot', seat: 2 }] as Viewer[]) {
      expect(same(f.table, v)).toEqual(same(hidden, v));
    }
    // verifyView reads the state itself: a watcher view with live cards fails for a seat viewer, and for a watcher
    // once the setting is hidden.
    const live = projectView(f.table, W);
    expect(() => verifyView(live, f.table, { kind: 'seat', seat: 0 })).toThrow('E-PROJ-LEAK-BLOCKED');
    expect(() => verifyView(live, hidden, W)).toThrow('E-PROJ-LEAK-BLOCKED');
    expect(() => verifyView(live, withCards(f.table, 'after'), W)).toThrow('E-PROJ-LEAK-BLOCKED');
  });
});

describe('ux37 rule 6: SHOW', () => {
  it('after the hand, my unrevealed cards show to every person (not to a bot); once; cleared by the next hand', () => {
    const f = running();
    const seat = f.seatOf('c1')!;
    f.playUntil((t) => t.hand?.toAct === seat);
    f.guestAct('c1', 'fold');
    f.playUntil((t) => t.phase === 'BETWEEN_HANDS');
    expect(f.table.hand!.seats.find((p) => p.seat === seat)?.folded).toBe(true);
    expect(projectView(f.table, { kind: 'seat', seat }).me.canShow).toBe(true);
    expect(cardsOf(f.table, { kind: 'seat', seat: 0 })[seat]).toBeNull();
    f.msg('c1', 'G.SHOW', {});
    expect(f.table.shown).toEqual([seat]);
    for (const v of [{ kind: 'seat', seat: 0 }, W1] as Viewer[]) {
      expect(cardsOf(f.table, v)[seat]).toHaveLength(2);
      expect(() => verifyView(projectView(f.table, v), f.table, v)).not.toThrow();
    }
    expect(cardsOf(f.table, { kind: 'bot', seat: 2 })[seat]).toBeNull();
    expect(projectView(f.table, { kind: 'seat', seat }).me.canShow).toBe(false);
    f.msg('c1', 'G.SHOW', {});
    expect(f.errors()).toContain('E-ROOM-BAD-TRANSITION');
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.shown).toEqual([]);
  });

  it('not during a hand, not for a watcher', () => {
    const f = running();
    f.msg('c1', 'G.SHOW', {});
    expect(f.errors()).toContain('E-ROOM-BAD-TRANSITION');
    f.msg('w1', 'G.SHOW', {});
    expect(f.errors()).toContain('E-ROOM-BAD-TRANSITION');
  });
});
const W1: Viewer = { kind: 'watcher', conn: 'w1' };

describe('ux37 rule 7: REACT', () => {
  it('anyone (seat, watcher, host) to all; 2 per second per person, the rest dropped silently', () => {
    const f = running();
    const reacts = (): unknown[] => sentTo(f.effects(), 'all').filter((e) => e.t === 'H.REACT').map((e) => e.b);
    f.msg('w1', 'G.REACT', { code: 'clap' });
    expect(reacts()).toEqual([{ seat: null, name: 'Nw1', code: 'clap' }]);
    f.msg('w1', 'G.REACT', { code: 'fire' });
    expect(reacts()).toHaveLength(1);
    f.msg('w1', 'G.REACT', { code: 'fire' });
    expect(reacts()).toEqual([]);
    expect(f.errors()).toEqual([]);
    f.now += 1000;
    f.msg('w1', 'G.REACT', { code: 'wow' });
    expect(reacts()).toHaveLength(1);
    f.msg('c1', 'G.REACT', { code: 'laugh' });
    expect(reacts()).toEqual([{ seat: f.seatOf('c1'), name: 'Nc1', code: 'laugh' }]);
    f.cmd({ t: 'REACT', code: 'party' });
    expect(reacts()).toEqual([{ seat: 0, name: 'Mina', code: 'party' }]);
    expect(f.table.chatTail.some((l) => l.text === 'party')).toBe(false);
  });

  it('an unknown code is dropped as malformed (the validator stops it first)', () => {
    const f = running();
    const r = reduceTable(f.table, { t: 'PEER_MSG', conn: 'w1', env: { v: 1, t: 'G.REACT', s: 50, b: { code: 'nope' as 'clap' } } }, { rng: f.rng, clock: { nowMs: () => f.now } });
    expect(r.table).toBe(f.table);
  });
});
