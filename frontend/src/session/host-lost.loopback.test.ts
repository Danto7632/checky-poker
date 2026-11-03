// Story 2-1 AC-8 (MS-R1-3 / SC13 host loss, SS12-AC1..3, US15, US16 logic): three guests at a hand; the host's link
// goes silent (relays and guests both gone, so it isolates itself too), comes back after 25 s, goes again for more
// than 30 s; then the two ways to close. Plus PH-02 self-isolation ⓐ / ⓑ and the Q-018 edge (one guest missed the
// last view: chip totals still hold on every device).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, playPassively, settle, until } from './testing';
import type { ClientSnapshot, TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

async function room(turnSeconds: 15 | 30 | 60 = 60) {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host, deps } = await rig.host({ settings: { turnSeconds } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const code = host.invite().code;
  const guests = ['g1', 'g2', 'g3'].map((id) => rig.guest(code, { selfId: id }));
  await until(() => guests.every((g) => g.client.getSnapshot().conn.stage === 'ready'));
  await expect(host.start()).resolves.toEqual({ ok: true });
  await until(() => guests.every((g) => g.client.getSnapshot().view?.hand !== null));
  return { net, host, hostDeps: deps, guests, code };
}
const silenceHost = (net: ReturnType<typeof createLoopbackNetwork>): void => {
  net.setRelays('host', 0);
  net.cut('host');
};
const healHost = (net: ReturnType<typeof createLoopbackNetwork>): void => {
  net.setRelays('host', 8);
  net.heal('host');
};
const chips = (s: ClientSnapshot): number => (s.closed?.seats ?? []).reduce((n, x) => n + x.finalStack, 0);

describe('AC-8 host loss', () => {
  it('① host_lost within 4 s (30 s ring, chat blocked) ② back after 25 s: same turn, pot and board ③ gone again > 30 s: equal summaries, start stacks, no record', async () => {
    const t = await room();
    const snap = (c: TableClient) => c.getSnapshot();
    const handBefore = snap(t.guests[0]!.client).view!.hand!;
    silenceHost(t.net);
    const cutAt = Date.now();
    await until(() => t.guests.every((g) => snap(g.client).conn.stage === 'host_lost'), 5_000);
    expect(Date.now() - cutAt).toBeLessThanOrEqual(4_000);
    for (const g of t.guests) {
      const { hostLost, error } = snap(g.client).conn;
      expect(error).toBe('E-NET-HOST-LOST');
      expect(hostLost!.deadlineMs - hostLost!.startedAtMs).toBe(30_000);
      await expect(g.client.chat('hello?')).resolves.toEqual({ ok: false, code: 'E-CHAT-BLOCKED' });
    }
    await until(() => t.host.getSnapshot().host?.selfOnline === false, 5_000); // ⓑ: no relay, no guest frame
    expect(t.host.getSnapshot().notices.map((n) => n.code)).toContain('N-HOST-ISOLATED');
    await settle(25_000 - (Date.now() - cutAt));
    healHost(t.net);
    await until(() => t.guests.every((g) => snap(g.client).conn.stage === 'ready'), 5_000);
    for (const g of t.guests) {
      const h = snap(g.client).view!.hand!;
      expect({ handId: h.handId, turnSeq: h.turnSeq, toAct: h.toAct, pots: h.pots, board: h.board }).toEqual({
        handId: handBefore.handId,
        turnSeq: handBefore.turnSeq,
        toAct: handBefore.toAct,
        pots: handBefore.pots,
        board: handBefore.board,
      });
    }
    // ③ gone for good.
    const voided = snap(t.guests[0]!.client).view!.hand!;
    const saved = t.guests.map((g) => g.deps.hands.saved.length);
    silenceHost(t.net);
    await settle(36_000);
    const summaries = t.guests.map((g) => snap(g.client).closed);
    for (const g of t.guests) expect(snap(g.client).conn).toMatchObject({ stage: 'closed', error: 'E-NET-HOST-GONE' });
    expect(summaries[1]).toEqual(summaries[0]);
    expect(summaries[2]).toEqual(summaries[0]);
    expect(summaries[0]).toMatchObject({ reason: 'host_lost', voidedHandId: voided.handId });
    for (const s of summaries[0]!.seats) expect(s.finalStack).toBe(voided.startStacks.find((x) => x.seat === s.seat)!.stack);
    expect(chips(snap(t.guests[0]!.client))).toBe(40_000);
    expect(t.guests.map((g) => g.deps.hands.saved.length)).toEqual(saved); // the voided hand is never recorded
  }, 120_000);

  it('④ close(now): the last view is VOIDED with result null (dealt board allowed — no E-PROJ-LEAK-BLOCKED), H.CLOSED host_closed_now', async () => {
    const t = await room();
    await playPassively([t.host, ...t.guests.map((g) => g.client)], () => (t.host.getSnapshot().view?.hand?.board.length ?? 0) >= 3, 60_000);
    t.host.close('now');
    await until(() => t.guests.every((g) => g.client.getSnapshot().closed !== null));
    for (const g of t.guests) {
      const s = g.client.getSnapshot();
      expect(s.view!.hand!.street).toBe('VOIDED');
      expect(s.view!.result).toBeNull();
      expect(s.closed!.reason).toBe('host_closed_now');
      expect(s.conn.stage).toBe('closed');
    }
    expect(t.hostDeps.logged.some((l) => l.code === 'E-PROJ-LEAK-BLOCKED')).toBe(false);
  });

  it('⑤ close(after_hand): N-CLOSING-AFTER-HAND, the hand ends, H.CLOSED host_closed; the CLOSED view keeps hand and result and the last hand is recorded', async () => {
    const t = await room();
    t.host.close('after_hand');
    await until(() => t.guests.every((g) => g.client.getSnapshot().notices.some((n) => n.code === 'N-CLOSING-AFTER-HAND')));
    await playPassively([t.host, ...t.guests.map((g) => g.client)], () => t.guests.every((g) => g.client.getSnapshot().closed !== null), 300_000);
    await settle(100);
    for (const g of t.guests) {
      const s = g.client.getSnapshot();
      expect(s.closed!.reason).toBe('host_closed');
      expect(s.view!.room.phase).toBe('CLOSED');
      expect(s.view!.hand!.street).toBe('COMPLETE');
      expect(s.view!.result).not.toBeNull();
      expect(g.deps.hands.saved.map((r) => r.id)).toContain(s.view!.hand!.handId);
    }
  });

  it('PH-02 ⓐ: relays all closed but guest frames keep coming -> the host stays online, no N-HOST-ISOLATED', async () => {
    const t = await room();
    t.net.setRelays('host', 0);
    await settle(10_000);
    expect(t.host.getSnapshot().host!.selfOnline).toBe(true);
    expect(t.host.getSnapshot().notices.map((n) => n.code)).not.toContain('N-HOST-ISOLATED');
    expect(t.guests.every((g) => g.client.getSnapshot().conn.stage === 'ready')).toBe(true);
  });

  it('Q-018 edge: one guest missed the last view before the host vanished — every device still sums to the start stacks', async () => {
    const t = await room();
    t.net.dropNext('host', 'g2', 3);
    const legal = t.host.getSnapshot().view?.me.legal;
    if (legal) void t.host.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
    await settle(200);
    t.net.disconnect('host');
    await settle(40_000);
    for (const g of t.guests) expect(chips(g.client.getSnapshot())).toBe(40_000);
  }, 60_000);
});
