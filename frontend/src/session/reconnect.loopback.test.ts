// Story 2-1 AC-7 (MS-R1-3 / SC13 reconnect, SS11-AC1, US14 AC1-3/5/6): a guest refreshes, loses its link for 2 s
// with the tab open, misses its own turn while away, and opens a second tab with the same device key. Plus the
// re-admission after the host already forgot the conn (> 5 s without its frames), both ways and uplink only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Envelope } from '@checky/engine/protocol';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { getActiveGuestRoom } from './active-room';
import { friendRig, settle, testDeps, until } from './testing';
import type { TableClient } from './types';

let online = true;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  online = true;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
});
afterEach(() => vi.useRealTimers());

async function table() {
  const net = createLoopbackNetwork();
  const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
  const { client: host } = await rig.host({ settings: { turnSeconds: 30 } });
  await until(() => host.getSnapshot().conn.stage === 'ready');
  const code = host.invite().code;
  const gDeps = testDeps('device-g');
  const g = rig.guest(code, { selfId: 'g', deps: gDeps });
  const o = rig.guest(code, { selfId: 'o' });
  await until(() => [g, o].every((x) => x.client.getSnapshot().conn.stage === 'ready'));
  await expect(host.start()).resolves.toEqual({ ok: true });
  await until(() => g.client.getSnapshot().view?.hand !== null);
  return { net, rig, host, code, g, gDeps, o };
}

const dec = (b: Uint8Array): Envelope => JSON.parse(new TextDecoder().decode(b)) as Envelope;
const passive = (c: TableClient) => (c.getSnapshot().view!.me.legal!.check ? ({ seat: 0, type: 'check' } as const) : ({ seat: 0, type: 'call' } as const));

describe('AC-7 reconnect', () => {
  it('① refresh (dispose + new client from getActiveGuestRoom): within 10 s the same seat, stack and own hole cards', async () => {
    const t = await table();
    const before = t.g.client.getSnapshot().view!;
    t.g.client.dispose();
    const saved = getActiveGuestRoom();
    expect(saved).toEqual({ code: t.code });
    const start = Date.now();
    const again = t.rig.guest(saved!.code, { selfId: 'g-reloaded', deps: t.gDeps }); // a reload is a new page id
    await until(() => again.client.getSnapshot().conn.stage === 'ready' && again.client.getSnapshot().view !== null, 10_000);
    expect(Date.now() - start).toBeLessThanOrEqual(10_000);
    const after = again.client.getSnapshot().view!;
    expect(after.me.seat).toBe(before.me.seat);
    if (after.hand?.handId === before.hand!.handId) {
      expect(after.me.holeCards).toEqual(before.me.holeCards);
      expect(after.seats[before.me.seat!]!.occupant!.stack).toBe(before.seats[before.me.seat!]!.occupant!.stack);
    }
    // Nobody else's private cards came with it.
    for (const s of after.seats) if (s.seat !== after.me.seat && after.hand?.street !== 'SHOWDOWN' && after.hand?.street !== 'COMPLETE') expect(s.occupant?.inHand?.cards ?? null).toBeNull();
  });

  it('② link lost for 2 s with the tab open (navigator offline -> online): reconnecting + E-NET-OFFLINE, then H.WELCOME (s = 1) and later views are applied', async () => {
    const t = await table();
    await settle(3_000); // enough host traffic that the guest's last s is well above 1
    const lastHandsPlayed = t.g.client.getSnapshot().view!.room.handsPlayed;
    t.net.cut('g');
    online = false;
    window.dispatchEvent(new Event('offline'));
    await settle(50);
    expect(t.g.client.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', error: 'E-NET-OFFLINE', reconnecting: true });
    await settle(2_000);
    const welcomes = () => t.net.sent.filter((f) => f.from === 'host' && f.to === 'g' && (JSON.parse(new TextDecoder().decode(f.bytes)) as { t: string }).t === 'H.WELCOME').length;
    const welcomesBefore = welcomes();
    t.net.heal('g');
    online = true;
    window.dispatchEvent(new Event('online'));
    // The event itself only re-sends G.HELLO: still reconnecting until the host's H.WELCOME (review R1 M1).
    expect(t.g.client.getSnapshot().conn).toMatchObject({ stage: 'reconnecting', reconnecting: true });
    await until(() => t.g.client.getSnapshot().conn.stage === 'ready', 5_000);
    expect(welcomes()).toBe(welcomesBefore + 1);
    expect(t.g.client.getSnapshot().conn).toMatchObject({ error: null, reconnecting: false });
    // The views after the restarted sequence are applied (no freeze): play on and watch the guest's copy move.
    const turnBefore = t.g.client.getSnapshot().view!.hand!.turnSeq;
    await until(() => {
      for (const c of [t.host, t.g.client, t.o.client]) {
        const legal = c.getSnapshot().view?.me.legal;
        if (legal) void c.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
      }
      const v = t.g.client.getSnapshot().view!;
      return v.room.handsPlayed > lastHandsPlayed || v.hand!.turnSeq > turnBefore;
    }, 120_000, 100);
  });

  it('③ away during its own turn: the timer plays check/fold for it (auto timeout); others see it disconnected meanwhile', async () => {
    const t = await table();
    const seat = t.g.client.getSnapshot().view!.me.seat!;
    t.net.disconnect('g');
    await until(() => t.o.client.getSnapshot().view!.seats[seat]!.occupant!.connected === false, 10_000);
    await until(() => {
      for (const c of [t.host, t.o.client]) {
        const legal = c.getSnapshot().view?.me.legal;
        if (legal) void c.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
      }
      return (t.host.getSnapshot().view!.hand?.actions ?? []).some((a) => a.seat === seat && a.auto === 'timeout');
    }, 120_000, 100);
  });

  it('④ the same device key in a second tab: the newer tab keeps the seat, the older one fails E-JOIN-OTHER-TAB (hostTab false)', async () => {
    const t = await table();
    const seat = t.g.client.getSnapshot().view!.me.seat;
    const second = t.rig.guest(t.code, { selfId: 'g-tab2', deps: t.gDeps });
    await until(() => second.client.getSnapshot().conn.stage === 'ready' && second.client.getSnapshot().view !== null);
    await until(() => t.g.client.getSnapshot().conn.stage === 'failed');
    expect(t.g.client.getSnapshot().conn).toMatchObject({ error: 'E-JOIN-OTHER-TAB', hostTab: false });
    expect(second.client.getSnapshot().view!.me.seat).toBe(seat);
  });
});

// The host forgets a conn after 5 s without its frames (W.PEER_GONE, the seat shown disconnected) while the guest,
// with no Trystero leave, keeps its pin and its old last s. Its next G.HELLO is a re-admission on a forgotten conn:
// the reply must be H.WELCOME{s:1} and then H.VIEW{s:2} (G.HELLO.reply, sequence_reset). The old order sent the view
// first as s = 1, the guest dropped it, and it sat `ready` on a stale table — its turn invisible (review R1-2 N3).
describe('AC-7 re-admission after the host forgot the conn (review R1-2 N3)', () => {
  type Table = Awaited<ReturnType<typeof table>>;
  /** g and o play passively until it is the host's turn, so the host has a move to make while g is away. */
  async function hostToAct(t: Table): Promise<void> {
    const hostSeat = t.host.getSnapshot().view!.me.seat;
    await until(() => {
      if (t.host.getSnapshot().view!.hand?.toAct === hostSeat) return true;
      for (const c of [t.g.client, t.o.client]) if (c.getSnapshot().view?.me.legal) void c.act(passive(c));
      return false;
    }, 120_000, 100);
    await settle(500);
  }
  /** Waits until the host shows g disconnected (it forgot the conn), makes the host's move, returns the sent mark. */
  async function forgetAndMove(t: Table, gSeat: number): Promise<number> {
    await until(() => t.host.getSnapshot().view!.seats[gSeat]!.occupant!.connected === false, 10_000);
    const mark = t.net.sent.length; // the host sends g nothing from here until it re-admits it
    await t.host.act(passive(t.host)); // a move g cannot see
    await settle(200);
    return mark;
  }
  function expectReadmitted(t: Table, gSeat: number, mark: number): void {
    const toG = t.net.sent.slice(mark).filter((f) => f.from === 'host' && f.to === 'g').map((f) => dec(f.bytes));
    expect(toG.slice(0, 2).map((e) => `${e.t}:${e.s}`)).toEqual(['H.WELCOME:1', 'H.VIEW:2']);
    expect(toG.filter((e) => e.t === 'H.WELCOME')).toHaveLength(1);
    const ss = toG.map((e) => e.s);
    expect(ss).toEqual(ss.map((_s, i) => i + 1)); // one count, monotonic from the H.WELCOME
    const hv = t.host.getSnapshot().view!;
    const gv = t.g.client.getSnapshot().view!;
    expect(hv.seats[gSeat]!.occupant!.connected).toBe(true);
    expect({ handId: gv.hand?.handId, turnSeq: gv.hand?.turnSeq, toAct: gv.hand?.toAct }).toEqual({ handId: hv.hand?.handId, turnSeq: hv.hand?.turnSeq, toAct: hv.hand?.toAct });
    expect(gv.me.legal !== null).toBe(hv.hand?.toAct === gSeat); // its own turn is actionable
  }

  /** g's link fails as `fault` while the host forgets it and moves; then the link is back and g is re-admitted. */
  async function readmit(fault: 'both' | 'uplink' | 'offline'): Promise<void> {
    const t = await table();
    const gSeat = t.g.client.getSnapshot().view!.me.seat!;
    await hostToAct(t);
    if (fault === 'uplink') t.net.cutOneWay('g', 'host');
    else t.net.cut('g');
    // One JS heap: every client hears these window events, and the host reads navigator.onLine, so `online` stays true
    // here or the host would isolate itself (PH-02) and its resume would send everyone a fresh view anyway.
    if (fault === 'offline') window.dispatchEvent(new Event('offline'));
    const mark = await forgetAndMove(t, gSeat);
    if (fault === 'uplink') t.net.heal('g', 'host');
    else t.net.heal('g');
    if (fault === 'offline') {
      window.dispatchEvent(new Event('online')); // G.HELLO at once (M1)
    } else {
      // No device event: 3.5 s without host frames is host_lost, whose G.HELLO beats ask to be re-admitted.
      await until(() => t.g.client.getSnapshot().conn.stage === 'host_lost', 10_000);
    }
    await until(() => t.g.client.getSnapshot().conn.stage === 'ready', 5_000);
    await settle(2_500); // past a heartbeat: what a G.RESYNC could still fix is fixed by now
    expectReadmitted(t, gSeat, mark);
  }

  it('⑤ link lost both ways for 5 s+: the host forgets g and moves; one G.HELLO beat re-admits g — H.WELCOME{s:1}, H.VIEW{s:2}, the move is seen', () => readmit('both'));
  it('⑥ uplink only (g -> host lost, host -> g fine): the same, g goes host_lost only once the host stops sending to the forgotten conn', () => readmit('uplink'));
  it('⑦ tab open, device offline then online (M1) for 5 s+: the G.HELLO on `online` gets H.WELCOME{s:1}, H.VIEW{s:2}, the move is seen', () => readmit('offline'));
});
