// Story 2-1 AC-17 (secrets): after a friend game with chat, a kick and a host loss, no rpk appears in any debug log,
// snapshot or Web Storage; the room code appears only in cp.session.v1 and the host's invite; debug data is numbers,
// booleans and stage enums only (DebugValue) — so no nickname, key or address can be in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { friendRig, playPassively, settle, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-17 no secrets in logs, snapshots or storage', () => {
  it('rpk 0 everywhere; room code only in cp.session.v1 and the host invite; debug data is numeric/boolean/enum', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
    const { client: host, deps: hostDeps } = await rig.host({ nick: 'Hostname' });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const code = host.invite().code;
    const a = rig.guest(code, { selfId: 'a', nick: 'Alicename' });
    const b = rig.guest(code, { selfId: 'b', nick: 'Bobname' });
    await until(() => [a, b].every((g) => g.client.getSnapshot().conn.stage === 'ready'));
    await host.start();
    await a.client.chat('hi there');
    await playPassively([host, a.client, b.client], () => (host.getSnapshot().view?.room.handsPlayed ?? 0) >= 2);
    host.kick(b.client.getSnapshot().view!.me.seat!);
    await until(() => b.client.getSnapshot().conn.stage === 'failed');
    net.disconnect('host');
    await settle(40_000);
    expect(a.client.getSnapshot().conn.stage).toBe('closed');

    const rpks = await Promise.all([hostDeps, a.deps, b.deps].map((d) => d.device.roomPlayerKey(code)));
    const logs = [hostDeps, a.deps, b.deps].flatMap((d) => d.logged);
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) for (const v of Object.values(l.data ?? {})) expect(['number', 'boolean'].includes(typeof v) || /^[A-Z_]+$/.test(String(v))).toBe(true);
    const everything = JSON.stringify({ logs, host: host.getSnapshot(), a: a.client.getSnapshot(), b: b.client.getSnapshot(), local: { ...localStorage }, session: { ...sessionStorage } });
    for (const rpk of rpks) expect(everything.includes(rpk)).toBe(false);
    for (const nick of ['Hostname', 'Alicename', 'Bobname']) expect(JSON.stringify(logs).includes(nick)).toBe(false);
    expect(JSON.stringify(logs).includes(code)).toBe(false);
    expect(JSON.stringify(a.client.getSnapshot()).includes(code)).toBe(false); // a guest's snapshot: no code (inviteInfo() holds it)
    expect(JSON.stringify({ ...host.getSnapshot(), host: null }).includes(code)).toBe(false); // the host's: only in host.invite
    expect(everything).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  }, 60_000);
});
