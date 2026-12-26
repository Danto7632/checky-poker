// Story 2-1 AC-21 ③ (R0-L14 on the friend path): with the production-like fractional clock (performance.now()), every
// envelope the guests received over 8 hands — while the host pauses, resumes, sits out and toggles options at random
// — passes validateEnvelope('to_guest'): whole ms, 0 < turnMs <= turnSeconds x 1000, a fresh turn shows exactly
// turnSeconds x 1000, and no guest logged E-PROTO-MALFORMED. Rows ②④⑤ are pinned at the reducer level (see Dev
// Agent Record): host-commands.test (guest SIT{in} at stack 0, G.REFILL), 1-1 transitions R0-L15/R0-L17 rows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeEnvelope, validateEnvelope } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { fractionalClock } from '../../../packages/engine/test/helpers/table';
import { friendRig, settle, until } from './testing';
import type { TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const stackOf = (c: TableClient): number | undefined => c.getSnapshot().view?.seats.find((s) => s.occupant?.isMe)?.occupant?.stack;

const BOT = { engine: 'rule', style: 'balanced', provider: null, model: null, label: 'Rob' } as const;

describe.each([15, 30, 60] as const)('AC-21 ③ friend room, %i s turns, fractional clock', (turnSeconds) => {
  it('every received envelope validates; turnMs whole, in (0, limit], a new turn shows the full limit', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: fractionalClock(), rng: createSeededRng(`r0-${turnSeconds}`) }), (id) => net.transport(id));
    const { client: host } = await rig.host({ settings: { turnSeconds } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const guests = ['g1', 'g2'].map((id) => rig.guest(host.invite().code, { selfId: id }));
    await until(() => guests.every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    await host.addBot(null, BOT);
    await host.start();
    const rnd = createSeededRng(`mix-${turnSeconds}`);
    const all = [host, ...guests.map((g) => g.client)];
    await until(() => {
      const r = rnd.nextUint32() % 40;
      if (r === 0) host.pause();
      else if (r === 1) host.resume();
      else if (r === 2) host.sit('out');
      else if (r === 3) host.sit('in');
      else if (r === 4) host.setOption({ liveEquity: rnd.nextUint32() % 2 === 0 });
      if (host.getSnapshot().view?.room.phase === 'PAUSED' && rnd.nextUint32() % 3 === 0) host.resume();
      for (const c of all) {
        // They call everything, so the bot can win it all; without chips nobody is left to deal to.
        if (c.getSnapshot().view?.room.phase !== 'IN_HAND' && stackOf(c) === 0) void c.refill();
        const legal = c.getSnapshot().view?.me.legal;
        if (legal) void c.act(legal.check ? { seat: 0, type: 'check' } : { seat: 0, type: 'call' });
      }
      return (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 8;
    }, 900_000, 250);
    await settle(200);
    const limit = turnSeconds * 1000;
    let fresh = 0;
    let views = 0;
    const seen = new Map<string, string>(); // conn -> last handId:turnSeq
    for (const f of net.sent.filter((x) => x.from === 'host')) {
      const env = validateEnvelope(decodeEnvelope(f.bytes), 'to_guest'); // throws on a fractional ms (R0-L14)
      if (env.t !== 'H.VIEW') continue;
      views += 1;
      const h = env.b.view.hand;
      if (h === null || h.turnMs === null) continue;
      expect(Number.isInteger(h.turnMs)).toBe(true);
      expect(h.turnMs).toBeGreaterThan(0);
      expect(h.turnMs).toBeLessThanOrEqual(limit);
      const key = `${h.handId}:${h.turnSeq}`;
      if (seen.get(f.to) !== key) {
        seen.set(f.to, key);
        if (h.turnMs === limit) fresh += 1;
      }
    }
    expect(views).toBeGreaterThan(30);
    expect(fresh).toBeGreaterThan(5);
    for (const g of guests) expect(g.deps.logged.some((l) => l.code === 'E-PROTO-MALFORMED')).toBe(false);
  }, 120_000);
});
