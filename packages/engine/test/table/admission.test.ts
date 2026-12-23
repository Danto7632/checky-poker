// Story 2-1 AC-5 (SS5-AC1 + the admission order, US5 AC3/4/6/7, US12 AC1/2, US11 AC2/3): the G.HELLO table of
// protocol.p2p.v1 admission_order, first match wins, plus seating, waiting list, kick and leave.
import { describe, expect, it } from 'vitest';
import { projectView, verifyView } from '../../src/projection';
import type { Reduced } from '../../src/table/state';
import { Friend, sentTo, types } from '../helpers/friend';
import { HOST, ruleBot } from '../helpers/table';

const reject = (f: Friend, conn: string): string | null => {
  const env = sentTo(f.effects(), conn).find((e) => e.t === 'H.REJECT');
  return env?.t === 'H.REJECT' ? env.b.code : null;
};

/** The wire order of an input's messages: 'H.WELCOME>c1', 'H.CHAT>all', ... and 'SEND_VIEWS' where the views go. */
const order = (r: Reduced): string[] =>
  r.effects.flatMap((e) => (e.t === 'SEND' ? [`${e.env.t}>${Array.isArray(e.to) ? e.to.join(',') : e.to}`] : e.t === 'SEND_VIEWS' ? ['SEND_VIEWS'] : []));

/** Host + guest c1 seated, a hand running. */
function inHand(over = {}): Friend {
  const f = new Friend(over);
  f.hello('c1');
  f.cmd({ t: 'START' });
  expect(f.table.phase).toBe('IN_HAND');
  return f;
}

describe('AC-5 admission order (first match wins)', () => {
  const rows: { name: string; setup: (f: Friend) => void; hello: Parameters<Friend['hello']>[1]; want: string }[] = [
    { name: '1 proto 0.9 -> E-JOIN-VERSION', setup: () => undefined, hello: { proto: '0.9' }, want: 'E-JOIN-VERSION' },
    { name: '2 the host rpk (its other tab) -> E-JOIN-OTHER-TAB, even when locked and full', setup: (f) => f.cmd({ t: 'LOCK', on: true }), hello: { rpk: HOST.rpk }, want: 'E-JOIN-OTHER-TAB' },
    {
      name: '3 a kicked rpk -> E-JOIN-KICKED (before the reconnect row)',
      setup: (f) => {
        f.hello('k1', { rpk: 'kicked' });
        f.cmd({ t: 'KICK', seat: f.seatOf('k1')! });
      },
      hello: { rpk: 'kicked' },
      want: 'E-JOIN-KICKED',
    },
    { name: '5 locked -> E-JOIN-LOCKED', setup: (f) => f.cmd({ t: 'LOCK', on: true }), hello: {}, want: 'E-JOIN-LOCKED' },
    {
      name: '8 no capacity -> E-JOIN-FULL',
      setup: (f) => {
        for (const c of ['a', 'b', 'c', 'd', 'e']) f.hello(c);
      },
      hello: {},
      want: 'E-JOIN-FULL',
    },
  ];
  for (const row of rows) {
    it(`${row.name}; the rejected conn gets exactly one message and nothing is stored`, () => {
      const f = new Friend();
      row.setup(f);
      const before = JSON.stringify(f.table);
      const r = f.hello('x', row.hello);
      expect(reject(f, 'x')).toBe(row.want);
      expect(sentTo(r.effects, 'x')).toHaveLength(1); // SS5-AC1: no view, no seat info
      const env = sentTo(r.effects, 'x')[0]!;
      expect(env.t === 'H.REJECT' && env.b.hostProto).toBe('1.0');
      expect(r.effects.some((e) => e.t === 'SEND_VIEWS')).toBe(false);
      expect(JSON.stringify(r.table)).toBe(before);
      expect(r.table.conns.x).toBeUndefined();
      if (row.want === 'E-JOIN-OTHER-TAB') expect(r.table.seats[0]).toMatchObject({ rpk: HOST.rpk, isHost: true, status: 'ACTIVE' });
    });
  }

  it('4 reconnect: the later conn takes the seat, the earlier one hears N-OTHER-TAB, H.WELCOME{reconnected} — even while locked', () => {
    const f = new Friend();
    f.hello('c1', { rpk: 'same' });
    const seat = f.seatOf('c1');
    f.cmd({ t: 'LOCK', on: true });
    const r = f.hello('c2', { rpk: 'same' });
    expect(types(sentTo(r.effects, 'c1'))).toEqual(['H.NOTICE:N-OTHER-TAB']);
    expect(sentTo(r.effects, 'c2')).toEqual([{ v: 1, t: 'H.WELCOME', s: 0, b: { seat, status: 'ACTIVE', reconnected: true } }]);
    expect(order(r)).toEqual(['H.NOTICE>c1', 'H.WELCOME>c2', 'SEND_VIEWS']); // G.HELLO.reply: H.WELCOME, then H.VIEW
    expect(f.table.conns).toEqual({ c2: { rpk: 'same', seat } });
    expect(f.table.seats.filter((s) => s?.rpk === 'same')).toHaveLength(1);
  });

  it('4 reconnect on a conn the host forgot (PEER_GONE after 5 s of silence, then G.HELLO mid-hand): H.WELCOME before the views (review R1-2 N3)', () => {
    const f = inHand();
    const seat = f.seatOf('c1')!;
    f.gone('c1');
    expect(f.table.seats[seat]).toMatchObject({ connected: false });
    const r = f.hello('c1');
    // The shell restarts the conn's count at H.WELCOME (s = 1), so the views that follow are s = 2: a guest still on
    // its old count takes both. Views first would go out as s = 1 on the forgotten conn and be dropped.
    expect(order(r)).toEqual(['H.WELCOME>c1', 'SEND_VIEWS']);
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.WELCOME', s: 0, b: { seat, status: 'ACTIVE', reconnected: true } }]);
    expect(f.table.seats[seat]).toMatchObject({ connected: true });
  });

  it('only an admission puts its views last: CLOSE now mid-hand still sends the VOIDED view before H.CLOSED (a guest stops at H.CLOSED)', () => {
    const f = inHand();
    const r = f.cmd({ t: 'CLOSE', mode: 'now' }, 1);
    const o = order(r);
    expect(o.indexOf('SEND_VIEWS')).toBe(0);
    expect(o.indexOf('H.CLOSED>all')).toBeGreaterThan(0);
  });

  it('6 capacity and no hand: first empty seat, ACTIVE, start stack from settings; system line "joined"', () => {
    const f = new Friend({ startStack: 7000 });
    const r = f.hello('c1', { nick: '  Kim  ' });
    expect(sentTo(r.effects, 'c1')).toEqual([{ v: 1, t: 'H.WELCOME', s: 0, b: { seat: 1, status: 'ACTIVE', reconnected: false } }]);
    expect(f.table.seats[1]).toMatchObject({ kind: 'human', rpk: 'rpk-c1', nick: 'Kim', stack: 7000, status: 'ACTIVE', connected: true, isHost: false });
    const chat = sentTo(r.effects, 'all').find((e) => e.t === 'H.CHAT');
    expect(chat?.t === 'H.CHAT' && chat.b.line).toMatchObject({ kind: 'system', sys: { code: 'joined', name: 'Kim' }, seat: null });
    // G.HELLO.reply = H.WELCOME + H.VIEW: the views go after the welcome and after the line announcing the seat.
    expect(order(r)).toEqual(['H.WELCOME>c1', 'H.CHAT>all', 'SEND_VIEWS']);
  });

  it('7 capacity during a hand: waiting list, H.WELCOME{seat:null, WAITING_NEXT}; the waiting view holds no private card; seated at the next hand start in arrival order', () => {
    const f = inHand();
    f.hello('w1');
    const r = f.hello('w2');
    expect(sentTo(r.effects, 'w2')).toEqual([{ v: 1, t: 'H.WELCOME', s: 0, b: { seat: null, status: 'WAITING_NEXT', reconnected: false } }]);
    expect(order(r)).toEqual(['H.WELCOME>w2', 'H.CHAT>all', 'SEND_VIEWS']);
    expect(f.table.waiting.map((w) => w.rpk)).toEqual(['rpk-w1', 'rpk-w2']);
    const v = projectView(f.table, { kind: 'waiting', conn: 'w1' });
    verifyView(v, f.table, { kind: 'waiting', conn: 'w1' });
    // status = the WAITING_NEXT its H.WELCOME carried: how the app tells a queued guest (O-11 cancelWait paths)
    expect(v.me).toMatchObject({ role: 'waiting', seat: null, status: 'WAITING_NEXT', holeCards: null });
    expect(v.seats.every((s) => s.occupant?.inHand?.cards == null)).toBe(true);
    f.playUntil((t) => t.handNo === 2);
    expect(f.seatOf('w1')).toBe(2);
    expect(f.seatOf('w2')).toBe(3);
    expect(f.table.waiting).toEqual([]);
    expect(f.table.hand!.seats.map((p) => p.seat)).toEqual(expect.arrayContaining([2, 3]));
  });

  it('capacity counts the waiting list (PH-04): 3 seats, host + guest seated, one waiting -> the next is E-JOIN-FULL', () => {
    const f = inHand({ seatCount: 3 });
    f.hello('w1');
    f.hello('x');
    expect(reject(f, 'x')).toBe('E-JOIN-FULL');
  });

  it('a disconnected waiting guest stays queued but is not seated at the next hand', () => {
    const f = inHand();
    f.hello('w1');
    f.gone('w1');
    expect(f.table.waiting).toEqual([{ rpk: 'rpk-w1', nick: 'Nw1', avatarSeed: 1, conn: null }]);
    f.playUntil((t) => t.handNo === 2);
    expect(f.table.waiting).toHaveLength(1);
    expect(f.table.seats.some((s) => s?.rpk === 'rpk-w1')).toBe(false);
  });

  it('same nickname -> "Kim (2)", "Kim (3)" (<= 24 code points, case-insensitive)', () => {
    const f = new Friend();
    f.hello('a', { nick: 'Kim' });
    f.hello('b', { nick: 'kim' });
    f.hello('c', { nick: 'Kim' });
    expect(f.table.seats.slice(1, 4).map((s) => s?.nick)).toEqual(['Kim', 'kim (2)', 'Kim (3)']);
    f.hello('d', { nick: 'Mina' }); // the host's name
    expect(f.table.seats[4]?.nick).toBe('Mina (2)');
  });
});

// Lead R4-L5 (Michael I-R4-4): the host engine is the trust boundary for a remote nickname, so a G.HELLO name gets the
// record text rule (stripInvisibleText) before the Nickname rule, like the P-01 form and profile import. Every place
// the name goes — the seat or waiting entry, the "joined" line, every viewer's view — gets the cleaned value.
describe('R4-L5 the host cleans a G.HELLO nickname (invisible-text rule, then the Nickname rule)', () => {
  /** The name of `conn`'s seat as stored and as the host's view shows it. */
  const seated = (f: Friend, conn: string): { seat: string | undefined; view: string | undefined } => {
    const seat = f.seatOf(conn)!;
    return { seat: f.table.seats[seat]?.nick, view: projectView(f.table, { kind: 'seat', seat: 0 }).seats[seat]!.occupant?.name };
  };
  /** The system line an admission sent to the room. */
  const joined = (r: Reduced): unknown => {
    const env = sentTo(r.effects, 'all').find((e) => e.t === 'H.CHAT');
    return env?.t === 'H.CHAT' ? env.b.line.sys : null;
  };

  it.each([
    ['U+202E (right-to-left override)', '\u202EKai', 'Kai'],
    ['U+200B (zero-width space) inside', 'Ji\u200Bn', 'Jin'],
    ['bidi isolates around, spaces outside', ' \u2066Rae\u2069 ', 'Rae'],
    ['a tag character and a stray VS16 (not after an emoji)', 'Bo\u{E0041}\uFE0F', 'Bo'],
  ])('%s -> seated as the visible name; the "joined" line and the view carry it too', (_name, nick, clean) => {
    const f = new Friend();
    const r = f.hello('c1', { nick });
    expect(seated(f, 'c1')).toEqual({ seat: clean, view: clean });
    expect(joined(r)).toEqual({ code: 'joined', name: clean });
  });

  it('clean names are kept as they are (an emoji with its presentation selector is not invisible)', () => {
    const f = new Friend();
    f.hello('c1', { nick: 'ミナ 😀' });
    f.hello('c2', { nick: '\u{1F600}\uFE0F' });
    expect([seated(f, 'c1').seat, seated(f, 'c2').seat]).toEqual(['ミナ 😀', '\u{1F600}\uFE0F']);
  });

  it("'Kim\\u200B' is not a second, look-alike 'Kim': it is told apart like any taken name", () => {
    const f = new Friend();
    f.hello('a', { nick: 'Kim' });
    f.hello('b', { nick: 'Kim\u200B' });
    f.hello('c', { nick: '\u202EMina' }); // the host's name
    expect([seated(f, 'a').seat, seated(f, 'b').seat, seated(f, 'c').seat]).toEqual(['Kim', 'Kim (2)', 'Mina (2)']);
  });

  it("nothing visible left -> the existing empty-name handling: 'Guest' (then 'Guest (2)'), never a refusal", () => {
    const f = new Friend();
    f.hello('a', { nick: '\u200B' });
    const r = f.hello('b', { nick: ' \u202E\u2066 ' });
    expect([seated(f, 'a').seat, seated(f, 'b').seat]).toEqual(['Guest', 'Guest (2)']);
    expect(sentTo(r.effects, 'b').map((e) => e.t)).toEqual(['H.WELCOME']);
    expect(joined(r)).toEqual({ code: 'joined', name: 'Guest (2)' });
  });

  it('a name over 16 visible code points (a peer that ignored the rule): its first 16 visible ones', () => {
    const f = new Friend();
    f.hello('c1', { nick: `${'\u200B'.repeat(8)}${'abcdefgh'.repeat(3)}` });
    expect(seated(f, 'c1').seat).toBe('abcdefghabcdefgh');
  });

  it('mid-hand: the waiting entry and its "joined" line carry the cleaned name, and so does the seat it takes', () => {
    const f = inHand();
    const r = f.hello('w1', { nick: 'Wo\u200Bn' });
    expect(f.table.waiting.find((w) => w.rpk === 'rpk-w1')?.nick).toBe('Won');
    expect(joined(r)).toEqual({ code: 'joined', name: 'Won' });
    f.playUntil((t) => t.handNo === 2);
    expect(seated(f, 'w1')).toEqual({ seat: 'Won', view: 'Won' });
  });
});

describe('AC-5 kick and leave', () => {
  it('KICK mid-hand: forced fold (auto kick), N-KICKED to that conn only, blocked; the seat shows KICKED and goes at hand end', () => {
    const f = inHand();
    const seat = f.seatOf('c1')!;
    const r = f.cmd({ t: 'KICK', seat });
    expect(types(sentTo(r.effects, 'c1'))).toEqual(['H.NOTICE:N-KICKED']);
    expect(f.table.kicked).toEqual(['rpk-c1']);
    const handOver = f.table.phase !== 'IN_HAND';
    expect(f.table.hand!.actions.at(-1)).toMatchObject({ seat, type: 'fold', auto: 'kick' });
    if (!handOver) expect(f.table.seats[seat]).toMatchObject({ status: 'KICKED', leaving: true });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.seats[seat]).toBeNull();
    expect(projectView(f.table, { kind: 'seat', seat: 0 }).seats[seat]!.occupant).toBeNull();
    f.hello('c9', { rpk: 'rpk-c1' });
    expect(reject(f, 'c9')).toBe('E-JOIN-KICKED');
  });

  it('KICK between hands removes the seat at once; the host and bots cannot be kicked', () => {
    const f = new Friend();
    f.hello('c1');
    f.cmd({ t: 'ADD_BOT', seat: null, bot: ruleBot('B') });
    const bot = f.table.seats.findIndex((s) => s?.kind === 'bot');
    expect(f.cmd({ t: 'KICK', seat: 0 }, 1).table).toBe(f.table);
    expect(f.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
    f.cmd({ t: 'KICK', seat: bot }, 2);
    expect(f.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
    f.cmd({ t: 'KICK', seat: 1 });
    expect(f.table.seats[1]).toBeNull();
  });

  it('G.LEAVE mid-hand: forced fold (auto leave), "left" line; outside a hand the seat goes at once; the same rpk later = a new seat, start stack', () => {
    const f = inHand();
    const seat = f.seatOf('c1')!;
    const r = f.msg('c1', 'G.LEAVE', {});
    expect(f.table.hand!.actions.some((a) => a.seat === seat && a.auto === 'leave')).toBe(true);
    const line = sentTo(r.effects, 'all').find((e) => e.t === 'H.CHAT');
    expect(line?.t === 'H.CHAT' && line.b.line.sys).toEqual({ code: 'left', name: 'Nc1' });
    expect(f.table.conns.c1).toBeUndefined();
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.seats[seat]).toBeNull();
    f.hello('c2', { rpk: 'rpk-c1' });
    expect(f.table.seats[f.seatOf('c2')!]).toMatchObject({ rpk: 'rpk-c1', stack: 10000, status: 'ACTIVE' });
  });

  it('R13: an all-in guest who leaves keeps its pot rights (no forced fold), still removed at hand end', () => {
    const f = new Friend();
    f.hello('c1');
    f.hello('c2');
    f.cmd({ t: 'START' });
    const seat = f.seatOf('c1')!;
    // Everyone else calls / checks until it is c1's turn; c1 shoves; c1 leaves while the others still have to act.
    for (let guard = 0; f.table.hand!.toAct !== seat && guard < 10; guard += 1) {
      const toAct = f.table.hand!.toAct!;
      if (toAct === 0) f.act('call');
      else f.guestAct('c2', 'call');
    }
    f.guestAct('c1', 'allin', 10000);
    expect(f.table.phase).toBe('IN_HAND');
    expect(f.table.hand!.toAct).not.toBeNull();
    f.msg('c1', 'G.LEAVE', {});
    const p = f.table.hand!.seats.find((x) => x.seat === seat)!;
    expect(p).toMatchObject({ allIn: true, folded: false });
    expect(f.table.hand!.actions.some((a) => a.seat === seat && a.auto === 'leave')).toBe(false);
    expect(f.table.seats[seat]).toMatchObject({ status: 'LEFT', leaving: true });
    f.playUntil((t) => t.phase !== 'IN_HAND');
    expect(f.table.seats[seat]).toBeNull();
  });

  it('G.CANCEL_WAIT takes a waiting guest off the list (and frees its place)', () => {
    const f = inHand({ seatCount: 3 });
    f.hello('w1');
    f.msg('w1', 'G.CANCEL_WAIT', {});
    expect(f.table.waiting).toEqual([]);
    f.hello('w2');
    expect(f.table.waiting.map((w) => w.rpk)).toEqual(['rpk-w2']);
  });

  it('PEER_GONE keeps the seat, shown disconnected; an unknown conn is dropped (E-ROOM-BAD-TRANSITION, same table)', () => {
    const f = new Friend();
    f.hello('c1');
    f.gone('c1');
    expect(f.table.seats[1]).toMatchObject({ rpk: 'rpk-c1', connected: false });
    expect(projectView(f.table, { kind: 'seat', seat: 0 }).seats[1]!.occupant!.connected).toBe(false);
    const before = f.table;
    expect(f.gone('nobody').table).toBe(before);
    expect(f.errors()).toEqual(['E-ROOM-BAD-TRANSITION']);
  });
});
