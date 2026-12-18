// Story 3-1 AC-3 (MS-R2-3: SS15-AC2/AC3, US28 AC1-AC2) and AC-18 (chatTail labels), on the real shell with a
// scripted timer port and clock (no real waiting): an LLM bot's turn goes out as one W.BOT_REQ with a DV9 deadline;
// no answer by 10,000 ms -> W.BOT_CANCEL + the rule bot (fallback, E-LLM-TIMEOUT, ActionLogEntry.fallback); a decider
// error -> the rule bot at once with that code; an illegal answer -> nearestLegal (no trace in the log); a late or
// unknown result changes nothing; no retry. The BotInput's chat tail names humans by seat label only.
import { describe, expect, it } from 'vitest';
import { computeMetrics, type BotInput } from '@checky/analysis';
import type { BotSpec, PlayerView, WorkerInbound } from '@checky/engine/protocol';
import { createSeededRng } from '@checky/engine/util';
import { HOST, llmBot, ruleBot, tableConfig } from '../../../packages/engine/test/helpers/table';
import { toMetricsLite } from './bot-bridge';
import { scriptedShell as rig } from './testing';

/** Me + one LLM bot (seat 1), dealt, waiting at the bot's first request. */
function llmRoom(seed: string, extra: BotSpec[] = []) {
  const r = rig(seed);
  r.send({ t: 'W.INIT', config: tableConfig('practice', { seatCount: 2 + extra.length }), host: HOST });
  r.send({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: llmBot('Claude') } });
  for (const b of extra) r.send({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: b } });
  r.send({ t: 'W.CMD', cmd: { t: 'START' } });
  r.playUntil(() => r.reqs().length > 0);
  return r;
}
const botAction = (v: PlayerView) => v.hand!.actions.findLast((a) => a.seat === 1 && a.type !== 'post_sb' && a.type !== 'post_bb');

describe('AC-3 LLM bot deadline, fallback and correction (Worker side)', () => {
  it('one W.BOT_REQ (deadline 10,000) with the bot\'s own view; nothing by 10,000 ms -> W.BOT_CANCEL + the rule bot, fallback marked', () => {
    const r = llmRoom('deadline');
    const [req] = r.reqs();
    expect(req).toMatchObject({ deadlineMs: 10000, input: { v: 1, seat: 1, name: 'Claude', model: { provider: 'anthropic', model: 'claude-haiku-5-5' } } });
    expect(req!.input as BotInput).toMatchObject({ legal: (req!.input as BotInput).view.me.legal });
    const seq = r.view().hand!.turnSeq;
    r.advance(9999);
    expect(r.out.some((m) => m.t === 'W.BOT_CANCEL')).toBe(false);
    expect(r.view().hand!.turnSeq).toBe(seq);
    r.advance(1);
    expect(r.out.filter((m) => m.t === 'W.BOT_CANCEL')).toEqual([{ t: 'W.BOT_CANCEL', reqId: req!.reqId }]);
    const action = botAction(r.view())!;
    expect(action.fallback).toBe(true); // "Backup move" (US28 AC1)
    // No retry: every W.BOT_REQ is for a different turn (the next one may be the bot's next decision).
    const turns = r.reqs().map((q) => `${(q.input as BotInput).view.hand!.handId}:${(q.input as BotInput).view.hand!.turnSeq}`);
    expect(new Set(turns).size).toBe(turns.length);
    // The late answer is dropped: W.ERROR E-ROOM-BAD-TRANSITION (silent), nothing else changes.
    const views = r.out.length;
    r.send({ t: 'W.BOT_RESULT', reqId: req!.reqId, decision: { action: 'fold', amount: null, reason: 'late' }, code: null });
    expect(r.out.slice(views)).toEqual([{ t: 'W.ERROR', code: 'E-ROOM-BAD-TRANSITION' }]);
    r.playUntil(() => r.view().result !== null);
    const decision = r.view().result!.botReveals[0]!.decisions.find((d) => d.actionIndex === action.i)!;
    expect(decision).toMatchObject({ fallback: true, fallbackCode: 'E-LLM-TIMEOUT', thought: expect.stringMatching(/.+/) });
  });

  it.each(['E-LLM-PARSE', 'E-LLM-SERVER', 'E-LLM-AUTH'] as const)('decider error %s: the rule bot plays at once (not at 10 s) with that code', (code) => {
    const r = llmRoom(`code-${code}`);
    const [req] = r.reqs();
    r.send({ t: 'W.BOT_RESULT', reqId: req!.reqId, decision: null, code });
    r.advance(1500); // the thinking delay only
    const action = botAction(r.view())!;
    expect(action.fallback).toBe(true);
    expect(r.out.some((m) => m.t === 'W.BOT_CANCEL')).toBe(false);
    r.playUntil(() => r.view().result !== null);
    expect(r.view().result!.botReveals[0]!.decisions.find((d) => d.actionIndex === action.i)).toMatchObject({ fallback: true, fallbackCode: code });
  });

  it('{raise, 1} -> a raise to legal.raise.minTo; {check} facing a bet -> call; neither leaves a fallback mark (SS15-AC3)', () => {
    const r = llmRoom('raise-1');
    const [req] = r.reqs();
    const legal = (req!.input as BotInput).legal;
    r.send({ t: 'W.BOT_RESULT', reqId: req!.reqId, decision: { action: 'raise', amount: 1, reason: 'small raise', confidence: 0.5, chat: null, source: 'llm', fallbackCode: null, usage: null }, code: null });
    r.advance(1500);
    const a = botAction(r.view())!;
    expect(a).toMatchObject(legal.raise ? { type: 'raise', to: legal.raise.minTo } : { type: 'allin' });
    expect(a.fallback).toBeUndefined();
    // Now make the bot face a bet: I re-raise, the bot answers "check" -> call. (Thomas R2 m-4: this step used to
    // check/call only, so the bot never faced a bet and the case below never ran on the shell.)
    for (let g = 0; g < 100 && r.view().me.legal === null; g += 1) r.advance(100);
    const mine = r.view();
    expect(mine.me.legal!.raise).not.toBeNull();
    r.send({ t: 'W.CMD', cmd: { t: 'ACT', handId: mine.hand!.handId, turnSeq: mine.hand!.turnSeq, action: { seat: 0, type: 'raise', to: mine.me.legal!.raise!.minTo } } });
    for (let g = 0; g < 100 && r.reqs().length < 2; g += 1) r.advance(100);
    const second = r.reqs()[1]!;
    const l2 = (second.input as BotInput).legal;
    expect(l2.check).toBe(false);
    expect(l2.call!.amount).toBeLessThan((second.input as BotInput).view.seats[1]!.occupant!.stack); // a call, not an all-in
    r.send({ t: 'W.BOT_RESULT', reqId: second.reqId, decision: { action: 'check', amount: null, reason: 'x' }, code: null });
    r.advance(1500);
    expect(botAction(r.view())).toMatchObject({ type: 'call', to: l2.call!.to });
    expect(botAction(r.view())!.fallback).toBeUndefined();
  });

  it('a malformed answer -> the rule bot with E-LLM-PARSE; null decision + null code (no decider here) -> the rule bot as itself', () => {
    const bad = llmRoom('malformed');
    bad.send({ t: 'W.BOT_RESULT', reqId: bad.reqs()[0]!.reqId, decision: { action: 'jump', amount: 'all', reason: 3 }, code: null });
    bad.advance(1500);
    expect(botAction(bad.view())!.fallback).toBe(true);
    const plain = llmRoom('no-decider');
    plain.send({ t: 'W.BOT_RESULT', reqId: plain.reqs()[0]!.reqId, decision: null, code: null });
    plain.advance(1500);
    expect(botAction(plain.view())!.fallback).toBeUndefined();
    const noId = llmRoom('no-id');
    const n = noId.out.length;
    noId.send({ t: 'W.BOT_RESULT', reqId: 7, decision: null, code: null } as unknown as WorkerInbound);
    expect(noId.out.slice(n)).toEqual([{ t: 'W.ERROR', code: 'E-PROTO-MALFORMED' }]); // the request still waits
    expect(noId.out.some((m) => m.t === 'W.BOT_CANCEL')).toBe(false);
    const bogus = llmRoom('bogus-code');
    bogus.send({ t: 'W.BOT_RESULT', reqId: bogus.reqs()[0]!.reqId, decision: null, code: 'E-NOT-A-CODE' } as unknown as WorkerInbound);
    expect(bogus.out.some((m) => m.t === 'W.ERROR' && m.code === 'E-PROTO-MALFORMED')).toBe(true);
    bogus.advance(1500);
    expect(botAction(bogus.view())!.fallback).toBe(true);
  });

  it('the hand ends another way while the request is out (close now): W.BOT_CANCEL at once; rule bots never go out', () => {
    const r = llmRoom('close-now', [ruleBot('Rex')]);
    const before = r.out.filter((m) => m.t === 'W.BOT_REQ').length;
    r.send({ t: 'W.CMD', cmd: { t: 'CLOSE', mode: 'now' } });
    expect(r.out.filter((m) => m.t === 'W.BOT_CANCEL')).toHaveLength(1);
    expect(before).toBeGreaterThan(0);
    for (const req of r.reqs()) expect((req.input as BotInput).seat).toBe(1); // the rule bot (seat 2) never asked
    r.advance(20_000);
    expect(r.out.filter((m) => m.t === 'W.BOT_CANCEL')).toHaveLength(1); // the deadline timer is gone with it
  });
});

describe('AC-18 chatTail labels (bot.io.v1 chatTail.from)', () => {
  it('humans are Seat N, a waiting guest Guest, bots by name; no system line; no human nickname in the BotInput', () => {
    const config = tableConfig('friend', { seatCount: 4 });
    const r = rig('chat-tail');
    r.send({ t: 'W.INIT', config, host: HOST }); // host Mina, seat 0
    r.send({ t: 'W.ONLINE', online: true });
    const hello = (conn: string, nick: string): WorkerInbound => ({ t: 'W.PEER_IN', conn, env: { v: 1, t: 'G.HELLO', s: 1, b: { proto: '1.0', rpk: `rpk-${conn}`.padEnd(22, 'A'), nick, avatarSeed: 1, lang: 'en' } } });
    r.send(hello('c1', 'Kenji')); // seat 1
    r.send({ t: 'W.CMD', cmd: { t: 'ADD_BOT', seat: null, bot: llmBot('House 1') } }); // seat 2
    r.send({ t: 'W.CMD', cmd: { t: 'START' } });
    // The bot may already be on turn: answer it so the tail below is read by a later request.
    for (const q of r.reqs()) r.send({ t: 'W.BOT_RESULT', reqId: q.reqId, decision: null, code: null });
    r.send(hello('w1', 'Ryo')); // waiting (seat 3 kept for it)
    r.advance(1100);
    r.send({ t: 'W.PEER_IN', conn: 'c1', env: { v: 1, t: 'G.CHAT', s: 2, b: { text: 'nice hand' } } });
    r.advance(1100);
    r.send({ t: 'W.PEER_IN', conn: 'w1', env: { v: 1, t: 'G.CHAT', s: 2, b: { text: 'waiting here' } } });
    r.advance(1100);
    r.send({ t: 'W.CMD', cmd: { t: 'CHAT', text: 'hello Kenji' } });
    // Everyone checks/calls until the LLM bot asks again; that input carries the tail.
    const asked = r.reqs().length;
    for (let k = 0; k < 400 && r.reqs().length === asked; k += 1) {
      const v = r.view();
      if (v.me.legal && v.hand) r.send({ t: 'W.CMD', cmd: { t: 'ACT', handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 0, type: v.me.legal.check ? 'check' : 'call' } } });
      else if (v.hand?.toAct === 1) {
        const owes = v.hand.currentBet > (v.seats[1]!.occupant!.inHand?.bet ?? 0);
        r.send({ t: 'W.PEER_IN', conn: 'c1', env: { v: 1, t: 'G.ACT', s: 10 + k, b: { handId: v.hand.handId, turnSeq: v.hand.turnSeq, action: { seat: 1, type: owes ? 'call' : 'check' } } } });
      } else if (v.hand?.toAct === 2 && r.reqs().length > asked) break;
      else r.advance(100);
    }
    const input = r.reqs().at(-1)!.input as BotInput;
    expect(input.chatTail).toEqual([
      { from: 'Seat 2', kind: 'human', text: 'nice hand' },
      { from: 'Guest', kind: 'human', text: 'waiting here' },
      { from: 'Seat 1', kind: 'human', text: 'hello Kenji' }, // the text is passed as said (SH-01 residual risk)
    ]);
    // Ryo is seated at seat 3 once a new hand starts (the waiting list), and then is 'Seat 4' too.
    expect(input.view.seats.map((s) => s.occupant?.name ?? null)).toEqual(['Seat 1', 'Seat 2', 'House 1', input.view.seats[3]!.occupant === null ? null : 'Seat 4']);
    const json = JSON.stringify({ ...input, chatTail: input.chatTail.map((c) => ({ ...c, text: '' })) });
    for (const nick of ['Mina', 'Kenji', 'Ryo']) expect(json).not.toContain(nick);
  });
});

describe('AC-2 MetricsLite from the bot\'s DecisionMetrics (Q-001, F-JN-01)', () => {
  it('mc: samples 1000 and half-width <= 0.031, exact false; exact: both null; opponents carried', () => {
    const r = llmRoom('metrics');
    const input = r.reqs()[0]!.input as BotInput;
    const lite = toMetricsLite(input.metrics);
    expect(lite).toMatchObject({ equity: input.metrics.equity.value, opponents: input.metrics.equity.opponents, method: input.metrics.equity.method, position: input.metrics.position.label, inPosition: input.metrics.position.inPosition });
    expect(lite.exact).toBe(lite.method === 'exact');
    if (lite.method === 'mc') {
      expect(lite.samples).toBe(1000);
      expect(lite.halfWidth95!).toBeLessThanOrEqual(0.031);
    }
    const river = computeMetrics(
      { ...input.view, hand: { ...input.view.hand!, street: 'RIVER', board: ['2c', '7d', '9h', 'Js', '3c'] } },
      { precision: 'bot', rng: createSeededRng('m') },
    );
    const exact = toMetricsLite(river);
    if (exact.method === 'exact') expect(exact).toMatchObject({ exact: true, samples: null, halfWidth95: null });
    expect(toMetricsLite({ ...input.metrics, potOdds: { pot: 300, call: 100 } }).potOdds).toEqual([300, 100]);
  });
});
