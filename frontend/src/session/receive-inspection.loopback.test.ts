// Story 2-1 AC-2 ① (MS-R1-2 / SC2 in W5, US13 AC1-3, US5 AC3): every envelope a guest device received over the
// Loopback network is checked against the TRUE table at the moment it was projected (the recording projector in the
// Worker). Six seats — host + 3 rule bots, then two guests who join during a hand (waiting list) — seeded deck,
// ten hands. Each received H.VIEW must equal that guest's own projection (per-recipient), and no envelope or saved
// record may hold a card outside what that guest may see then (own hole cards, board dealt so far, shown cards).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeEnvelope, validateEnvelope, type Envelope } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { collectCardLeaks } from '../../../packages/engine/test/helpers/card-leak';
import { friendRig, playPassively, recordingProjector, settle, takeProjection, until, type Projection } from './testing';
import type { TableClient } from './types';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

const BOT = { engine: 'rule', style: 'balanced', provider: null, model: null } as const;

describe('AC-2 ① guest receive inspection (6 seats, 10 hands, 2 joins mid-hand)', () => {
  it('per-recipient views equal the true projection; 0 private cards outside the allowed set; 0 rpk; 0 verify blocks', async () => {
    const net = createLoopbackNetwork();
    const rec = recordingProjector();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('sc2-receive'), project: rec.project }), (id) => net.transport(id));
    const { client: host, deps: hostDeps } = await rig.host();
    await until(() => host.getSnapshot().conn.stage === 'ready');
    for (const label of ['B1', 'B2', 'B3']) await host.addBot(null, { ...BOT, label });
    await expect(host.start()).resolves.toEqual({ ok: true });
    const code = host.invite().code;
    const handsSeen = () => host.getSnapshot().view?.room.handsPlayed ?? 0;
    const clients: TableClient[] = [host];

    // Guest 1 joins during hand 1, guest 2 during hand 3: both watch first, take a seat at once and are dealt in from the next hand.
    const g1 = rig.guest(code);
    clients.push(g1.client);
    await until(() => g1.client.getSnapshot().conn.stage === 'ready');
    await until(() => g1.client.getSnapshot().view!.me.status === 'WAITING_NEXT');
    await playPassively(clients, () => handsSeen() >= 2 && host.getSnapshot().view!.room.phase === 'IN_HAND');
    const g2 = rig.guest(code);
    clients.push(g2.client);
    await until(() => g2.client.getSnapshot().conn.stage === 'ready');
    await until(() => g2.client.getSnapshot().view!.me.status === 'WAITING_NEXT');
    await playPassively(clients, () => handsSeen() >= 10);
    await settle(500);

    const queues = new Map<string, Projection[]>();
    for (const p of rec.log) queues.set(p.key, [...(queues.get(p.key) ?? []), p]);
    const rpks = [hostDeps, g1.deps, g2.deps].map((d) => d.device.roomPlayerKey(code));
    const rpkValues = await Promise.all(rpks);
    let views = 0;
    let showdowns = 0;
    for (const [conn, guest] of [['g1', g1], ['g2', g2]] as const) {
      const frames = net.sent.filter((f) => f.from === 'host' && f.to === conn);
      const allowedByHand = new Map<string, Set<string>>();
      for (const f of frames) {
        const env: Envelope = validateEnvelope(decodeEnvelope(f.bytes), 'to_guest');
        if (env.t === 'H.VIEW') {
          const v = env.b.view;
          const key = v.me.seat === null ? `watcher:${conn}` : `seat:${v.me.seat}`;
          // Views superseded within a drain are never sent (view_coalescing): the match skips them.
          const truth = takeProjection(queues.get(key), v);
          expect(truth, `${conn} view #${views} has a projection`).toBeDefined();
          expect(v).toEqual(truth!.view); // this recipient's projection, nothing else
          expect(collectCardLeaks(env, truth!.allowed)).toEqual([]);
          if (v.me.seat === null && v.hand !== null && v.hand.street !== 'COMPLETE') {
            expect(v.seats.every((s) => s.occupant?.inHand?.cards == null)).toBe(true); // watching ('after'): no private card of the running hand
          }
          if (truth!.handId !== null) allowedByHand.set(truth!.handId, new Set([...(allowedByHand.get(truth!.handId) ?? []), ...truth!.allowed]));
          if ((v.result?.showdown.length ?? 0) >= 2) showdowns += 1;
          views += 1;
        } else {
          expect(collectCardLeaks(env, new Set())).toEqual([]); // notices, chat, acks, heartbeats carry no card
        }
        const text = new TextDecoder().decode(f.bytes);
        for (const rpk of rpkValues) expect(text.includes(rpk)).toBe(false);
      }
      // Q-016: what this guest device saved (deps.hands.put) holds only what it was allowed to see in that hand.
      expect(guest.deps.hands.saved.length).toBeGreaterThan(0);
      for (const r of guest.deps.hands.saved) expect(collectCardLeaks(r, allowedByHand.get(r.id) ?? new Set())).toEqual([]);
    }
    expect(views).toBeGreaterThan(50);
    expect(showdowns).toBeGreaterThan(0);
    expect(hostDeps.logged.filter((l) => l.code === 'E-PROJ-LEAK-BLOCKED')).toEqual([]);
    for (const c of clients) c.dispose();
  }, 120_000);
});
