// Story 3-1 AC-17 (R1-L2, 1.0.4-p4 view_coalescing): per drain, each recipient gets only its LAST H.VIEW; a pending
// view goes out before any other message to that recipient, so the order inside an input (effect_order) holds:
// ① a move that passes the turn to a rule bot and the bot's queued decision -> one view per recipient
// ② a guest's G.ACT: H.ACK{c} first, then the view; CLOSE now: the VOIDED view, then H.CLOSED (guests before local)
// ③ G.HELLO reply: H.WELCOME{s:1} -> H.CHAT joined -> H.VIEW; per-connection s strictly +1, no gap
// Nothing is left pending when handle() returns (no timer — there is no 16 ms window).
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, decodeEnvelope, validateEnvelope, type Envelope, type WorkerInbound, type WorkerOutbound } from '@checky/engine/protocol';
import { HOST, ruleBot, tableConfig } from '../../../packages/engine/test/helpers/table';
import { scriptedShell } from './testing';

const guestEnvs = (out: WorkerOutbound[], conn: string): Envelope[] =>
  out.flatMap((m) => (m.t === 'W.OUT' && m.to !== 'local' && m.to.includes(conn) ? [validateEnvelope(decodeEnvelope(new Uint8Array(m.bytes)), 'to_guest')] : []));
const localEnvs = (out: WorkerOutbound[]): Envelope[] => out.flatMap((m) => (m.t === 'W.OUT' && m.to === 'local' ? [m.env] : []));
const hello = (conn: string): WorkerInbound => ({ t: 'W.PEER_IN', conn, env: { v: 1, t: 'G.HELLO', s: 1, b: { proto: PROTOCOL_VERSION, rpk: `rpk-${conn}`.padEnd(22, 'A'), nick: `N${conn}`, avatarSeed: 1, lang: 'en' } } });
/** Joining is watching (ux37 rule 1); a seat is a message of its own. */
const seat = (conn: string, at: number): WorkerInbound => ({ t: 'W.PEER_IN', conn, env: { v: 1, t: 'G.TAKE_SEAT', s: 2, b: { seat: at, entry: 'now' } } });

function room() {
  const r = scriptedShell('coalesce');
  const config = tableConfig('friend', { seatCount: 4 });
  r.send({ t: 'W.INIT', config, host: HOST });
  r.send({ t: 'W.ONLINE', online: true });
  r.send(hello('c1'));
  r.send(seat('c1', 1));
  r.send({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: ruleBot('Rex') } });
  return r;
}

describe('AC-17 view coalescing per drain', () => {
  it('① every drain sends at most one H.VIEW per recipient (the move + the bot decision it queued: one view)', () => {
    const r = room();
    r.send({ t: 'W.CMD', cmd: { t: 'START' } });
    let drains = 0;
    for (let k = 0; k < 900 && r.view().room.handsPlayed < 3; k += 1) {
      const from = r.out.length;
      const v = r.view();
      if (v.me.legal && v.hand) r.send({ t: 'W.CMD', cmd: { t: 'ACT', handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 0, type: v.me.legal.check ? 'check' : 'call' } } });
      else if (v.hand?.toAct === 1) {
        const owes = v.hand.currentBet > (v.seats[1]!.occupant!.inHand?.bet ?? 0);
        r.send({ t: 'W.PEER_IN', conn: 'c1', env: { v: 1, t: 'G.ACT', s: 100 + k, b: { handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 1, type: owes ? 'call' : 'check' } } } });
      } else r.advance(100);
      const drain = r.out.slice(from);
      expect(localEnvs(drain).filter((e) => e.t === 'H.VIEW').length).toBeLessThanOrEqual(1);
      expect(guestEnvs(drain, 'c1').filter((e) => e.t === 'H.VIEW').length).toBeLessThanOrEqual(1);
      drains += 1;
    }
    expect(r.view().room.handsPlayed).toBeGreaterThanOrEqual(3);
    expect(drains).toBeGreaterThan(20);
  });

  it('② a guest move is acknowledged before its view; close now: the VOIDED view, then H.CLOSED — guests before this device', () => {
    const r = room();
    r.send({ t: 'W.CMD', cmd: { t: 'START' } });
    r.playUntil(() => r.view().hand?.toAct === 1);
    const v = r.view();
    const from = r.out.length;
    const owes = v.hand!.currentBet > (v.seats[1]!.occupant!.inHand?.bet ?? 0);
    r.send({ t: 'W.PEER_IN', conn: 'c1', env: { v: 1, t: 'G.ACT', s: 7, b: { handId: v.hand!.handId, turnSeq: v.hand!.turnSeq, action: { seat: 1, type: owes ? 'call' : 'check' } } } });
    expect(guestEnvs(r.out.slice(from), 'c1').map((e) => e.t)).toEqual(['H.ACK', 'H.VIEW']);
    expect(r.view().room.phase).toBe('IN_HAND');
    const close = r.out.length;
    r.send({ t: 'W.CMD', cmd: { t: 'CLOSE', mode: 'now' } });
    const drain = r.out.slice(close);
    const g = guestEnvs(drain, 'c1');
    expect(g.map((e) => e.t)).toEqual(['H.VIEW', 'H.CLOSED']);
    expect((g[0] as Envelope<'H.VIEW'>).b.view.hand!.street).toBe('VOIDED');
    expect(localEnvs(drain).map((e) => e.t)).toEqual(['H.VIEW', 'H.CLOSED']);
    const lastGuest = drain.findLastIndex((m) => m.t === 'W.OUT' && m.to !== 'local');
    const firstLocalClosed = drain.findIndex((m) => m.t === 'W.OUT' && m.to === 'local' && m.env.t === 'H.CLOSED');
    expect(lastGuest).toBeLessThan(firstLocalClosed); // the host gives the Worker back on its own H.CLOSED (AC-20 ①)
  });

  it('③ a G.HELLO is answered H.WELCOME{s:1} -> joined line -> H.VIEW; each connection counts +1 without a gap', () => {
    const r = room();
    const from = r.out.length;
    r.send(hello('c2'));
    expect(guestEnvs(r.out.slice(from), 'c2').map((e) => [e.t, e.s])).toEqual([
      ['H.WELCOME', 1],
      ['H.CHAT', 2],
      ['H.VIEW', 3],
    ]);
    r.send(seat('c2', 3));
    r.send({ t: 'W.CMD', cmd: { t: 'START' } });
    r.playUntil(() => r.view().room.handsPlayed >= 2);
    for (const conn of ['c1', 'c2']) {
      const s = guestEnvs(r.out, conn).filter((e) => e.t !== 'H.WELCOME').map((e) => e.s);
      for (let i = 1; i < s.length; i += 1) expect(s[i]).toBe(s[i - 1]! + 1);
    }
    const local = localEnvs(r.out).map((e) => e.s);
    for (let i = 1; i < local.length; i += 1) expect(local[i]).toBe(local[i - 1]! + 1);
  });
});
