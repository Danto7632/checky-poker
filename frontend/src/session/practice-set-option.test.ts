// Story 3-1 AC-15 (1.0.4-p1 MA-R1-07): practice setOption. setOption({botChatter: false}) sends
// W.CMD{cmd:{t:'SET_OPTION', botChatter:false}} (the exact HostCommand shape — isHostCommand accepts it), the next view
// carries room.settings.botChatter = false and a local N-SETTINGS; the bots keep deciding (one decide() per decision)
// but say nothing; a second call turns chatter back on and live odds off. The R0 "practice setOption dropped" is gone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isHostCommand, type WorkerInbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { createInProcessHostPort, type InProcessHostPort } from '@/host/testing';
import { llmBot } from '../../../packages/engine/test/helpers/table';
import { createPracticeClientWith } from './practice';
import { createSharedHost } from './shared-host';
import { FRIEND_SETTINGS, mockDecider, playPassively, profileOf, settle, testDeps, until } from './testing';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }));
afterEach(() => vi.useRealTimers());

describe('AC-15 practice setOption', () => {
  it('botChatter off -> settings + N-SETTINGS, no bot chat, decide() still once per decision; then chatter on + live odds off', async () => {
    const decider = mockDecider(() => ({ decision: { chat: 'always talking' } }));
    let port!: InProcessHostPort;
    const posted: WorkerInbound[] = [];
    const shared = createSharedHost(() => {
      port = createInProcessHostPort({ clock: { nowMs: () => Date.now() }, rng: createSeededRng('set-option') });
      const post = port.post.bind(port);
      return { ...port, post: (m: WorkerInbound) => (posted.push(m), post(m)) };
    });
    const client = createPracticeClientWith(
      { settings: { ...FRIEND_SETTINGS, seatCount: 3, turnSeconds: 60, botChatter: true, liveEquity: true }, bots: [llmBot('A'), llmBot('B')], profile: profileOf('Mina'), deps: { ...testDeps('p'), botDecider: decider } },
      (r) => shared.acquire(r),
    );
    await until(() => client.getSnapshot().view?.hand != null);
    client.setOption({ botChatter: false });
    await settle(10);
    const sent = posted.find((m) => m.t === 'W.CMD' && m.cmd.t === 'SET_OPTION');
    expect(sent).toEqual({ t: 'W.CMD', cmd: { t: 'SET_OPTION', botChatter: false } });
    expect(isHostCommand((sent as Extract<WorkerInbound, { t: 'W.CMD' }>).cmd)).toBe(true);
    expect(client.getSnapshot().view!.room.settings.botChatter).toBe(false);
    expect(client.getSnapshot().notices.at(-1)).toMatchObject({ code: 'N-SETTINGS', p: { botChatter: false } });
    const chatBefore = client.getSnapshot().chat.length;
    const callsBefore = decider.inputs.length;
    const hands = client.getSnapshot().view!.room.handsPlayed;
    await playPassively([client], () => client.getSnapshot().view!.room.handsPlayed >= hands + 1, 300_000);
    expect(client.getSnapshot().chat.length).toBe(chatBefore); // the Worker dropped every line
    const botActions = client.getSnapshot().view!.result?.botReveals.flatMap((r) => r.decisions).length ?? 0;
    expect(decider.inputs.length - callsBefore).toBeGreaterThan(0);
    expect(botActions).toBeGreaterThan(0);
    expect(client.getSnapshot().view!.result!.botReveals.every((r) => r.chat.length === 0)).toBe(true);
    client.setOption({ botChatter: true, liveEquity: false });
    await settle(10);
    expect(client.getSnapshot().view!.room.settings).toMatchObject({ botChatter: true, liveEquity: false });
    expect(client.getSnapshot().notices.at(-1)).toMatchObject({ code: 'N-SETTINGS', p: { botChatter: true, liveEquity: false } });
    client.dispose();
  }, 120_000);
});
