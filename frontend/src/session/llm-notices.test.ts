// Story 3-1 AC-4 (US28 AC3, notice_path PH-14): the decider is the only judge of key and cap trouble. The room's bot
// bridge subscribes while the room is open and puts its notices — N-LLM-KEY{provider, seat}, N-LLM-CAP{cap} — into
// THIS device's snapshot.notices (to: local); guests never get them. A decider that keeps refusing (E-LLM-AUTH) gets
// the rule bot every time at once (no 10 s wait), and the room keeps going. dispose() unsubscribes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { createLoopbackNetwork } from '@/net/loopback';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, friendRig, mockDecider, playPassively, profileOf, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-4 LLM notices and a refusing decider', () => {
  it('E-LLM-AUTH every call: the rule bot plays at once each time; N-LLM-KEY / N-LLM-CAP from the decider reach this snapshot once each', async () => {
    const decider = mockDecider(() => ({ fail: 'E-LLM-AUTH' }));
    let port!: InProcessHostPort;
    const shared = createSharedHost(() => (port = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('notices') })));
    const client = createPracticeClientWith(
      { settings: { ...FRIEND_SETTINGS, seatCount: 2, turnSeconds: 60 }, bots: [llmBot('Claude')], profile: profileOf('Mina'), deps: { ...testDeps('p'), botDecider: decider } },
      (r) => shared.acquire(r),
    );
    await until(() => client.getSnapshot().view?.hand != null);
    expect(decider.subscribers()).toBe(1);
    decider.emit({ t: 'notice', code: 'N-LLM-KEY', p: { provider: 'anthropic', seat: 1 } });
    decider.emit({ t: 'usage', usage: decider.usage() }); // ignored (UsageMeter reads the decider itself)
    decider.emit({ t: 'notice', code: 'N-LLM-CAP', p: { cap: 300 } });
    expect(client.getSnapshot().notices.map((n) => [n.code, n.p])).toEqual([
      ['N-LLM-KEY', { provider: 'anthropic', seat: 1 }],
      ['N-LLM-CAP', { cap: 300 }],
    ]);
    const start = Date.now();
    await playPassively([client], () => (client.getSnapshot().view?.room.handsPlayed ?? 0) >= 3, 300_000);
    const decisions = client.getSnapshot().view!.result!.botReveals[0]!.decisions;
    expect(decisions.every((d) => d.fallback && d.fallbackCode === 'E-LLM-AUTH')).toBe(true);
    // No deadline was ever waited for: every request was answered with the code, so no W.BOT_CANCEL.
    expect(port.captured.some((x) => x.msg.t === 'W.BOT_CANCEL')).toBe(false);
    expect(decider.inputs.length).toBeGreaterThanOrEqual(3);
    expect(Date.now() - start).toBeLessThan(decider.inputs.length * 10_000);
    client.dispose();
    expect(decider.subscribers()).toBe(0);
    decider.emit({ t: 'notice', code: 'N-LLM-CAP', p: { cap: 300 } });
    expect(client.getSnapshot().notices).toHaveLength(2);
  }, 120_000);

  it('friend room: the host\'s notices stay on the host; the guest receives none', async () => {
    const net = createLoopbackNetwork();
    const rig = friendRig(() => createInProcessHostPort({ clock: { nowMs: () => Date.now() } }), (id) => net.transport(id));
    const decider = mockDecider();
    const { client: host } = await rig.host({ deps: { ...testDeps('host'), botDecider: decider } });
    await until(() => host.getSnapshot().conn.stage === 'ready');
    const g = rig.guest(host.invite().code, { selfId: 'g1' });
    await until(() => g.client.getSnapshot().conn.stage === 'ready');
    decider.emit({ t: 'notice', code: 'N-LLM-KEY', p: { provider: 'openai', seat: 2 } });
    await settle(2000);
    expect(host.getSnapshot().notices.map((n) => n.code)).toContain('N-LLM-KEY');
    expect(g.client.getSnapshot().notices.map((n) => n.code)).not.toContain('N-LLM-KEY');
    expect(net.sent.filter((f) => f.from === 'host').every((f) => !new TextDecoder().decode(f.bytes).includes('N-LLM'))).toBe(true);
    host.dispose();
    g.client.dispose();
    expect(decider.subscribers()).toBe(0);
  }, 60_000);
});
