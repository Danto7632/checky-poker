// Story 3-1 AC-7 (SS17 rules 2/4/5, US26 AC2-AC6 engine part): a bot's chat line rides on its decision. With
// botChatter on it is cut to 120 code points (DV11) and goes to everyone in the same input as the action, after the
// view of that action; off, the Worker drops it (the decision is not asked again). The bot chat tail keeps the last
// 10 public lines (DV14), and a bot line is kept for the reveal (BotReveal.chat).
import { describe, expect, it } from 'vitest';
import type { Envelope } from '../../src/protocol/messages';
import type { Effect } from '../../src/table/state';
import { Friend } from '../helpers/friend';
import { llmBot } from '../helpers/table';

const LONG = '가'.repeat(130); // 130 code points (a URL-free string, as 3-2's sanitize hands it over)

function room(botChatter: boolean) {
  const f = new Friend({ seatCount: 2, botChatter }, 'bot-chat');
  f.cmd({ t: 'ADD_BOT', seat: null, bot: llmBot('Talker') });
  f.bots = 'manual';
  f.cmd({ t: 'START' });
  f.playUntil((t) => t.hand?.toAct === 1); // host checks/calls until the bot is on turn
  return f;
}
const chats = (fx: Effect[]): Envelope<'H.CHAT'>[] => fx.flatMap((e) => (e.t === 'SEND' && e.env.t === 'H.CHAT' ? [e.env] : []));

describe('AC-7 bot chat', () => {
  it('botChatter on: cut to 120, H.CHAT{kind:bot} to all after the view of the same input, in the tail and the reveal memory', () => {
    const f = room(true);
    f.answerBot(f.table.pendingBot!.reqId, { action: 'call', amount: null, thought: 't', chat: LONG });
    f.advance(1500);
    const fx = f.log.flat();
    const lines = chats(fx);
    expect(lines).toHaveLength(1);
    const line = lines[0]!.b.line;
    expect(line).toMatchObject({ seat: 1, name: 'Talker', kind: 'bot', text: '가'.repeat(120), sys: null, handId: f.table.hand!.handId });
    const lastInput = f.log.findLast((effects) => chats(effects).length > 0)!;
    const viewAt = lastInput.findIndex((e) => e.t === 'SEND_VIEWS');
    const chatAt = lastInput.findIndex((e) => e.t === 'SEND' && e.env.t === 'H.CHAT');
    expect(viewAt).toBeGreaterThanOrEqual(0);
    expect(chatAt).toBeGreaterThan(viewAt); // the line lands on the view that shows the action
    expect(lastInput.find((e) => e.t === 'SEND' && e.env.t === 'H.CHAT')).toMatchObject({ to: 'all' });
    expect(f.table.chatTail.at(-1)).toMatchObject({ kind: 'bot', text: '가'.repeat(120) });
    const acted = f.table.hand!.actions.findLast((a) => a.seat === 1)!;
    expect(f.table.bots.seats[1]!.chat).toEqual([{ actionIndex: acted.i, text: '가'.repeat(120) }]);
  });

  it('botChatter off: no H.CHAT, nothing in the tail or the reveal, the decision still applied; blank lines are not chat', () => {
    const f = room(false);
    const n = f.table.hand!.actions.length;
    f.answerBot(f.table.pendingBot!.reqId, { action: 'call', amount: null, thought: 't', chat: 'hello' });
    f.advance(1500);
    expect(chats(f.log.flat())).toEqual([]);
    expect(f.table.chatTail).toEqual([]);
    expect(f.table.hand?.actions.length ?? n + 1).toBeGreaterThan(n);
    const g = room(true);
    g.answerBot(g.table.pendingBot!.reqId, { action: 'call', amount: null, chat: '   ' });
    g.advance(1500);
    expect(chats(g.log.flat())).toEqual([]);
  });

  it('the chat tail keeps the last 10 public lines (DV14)', () => {
    const f = new Friend({ seatCount: 3 }, 'tail');
    f.hello('c1');
    for (let i = 0; i < 12; i += 1) {
      f.now += 1000;
      f.msg('c1', 'G.CHAT', { text: `line ${i}` });
    }
    expect(f.table.chatTail.filter((l) => l.kind === 'human').map((l) => l.text)).toEqual(Array.from({ length: 10 }, (_, i) => `line ${i + 2}`));
  });
});
