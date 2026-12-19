// A fixed hand record for coaching tests (coach.test.ts, the SC12 harness): the data-model example hand, 3 seats,
// with made-up names and marks that must never reach a coaching request (people's names, bot thought and chat, the
// bot model, the record id). My decisions are actions 3, 5, 7, 8, 10 and 12; turn and river are exact spots.
import type { HandRecordV1 } from '@checky/engine/record';

// The data-model example hand (3 seats): me (Mina, SB) call, check, call, check, check, fold to a river bet.
export const REC: HandRecordV1 = {
  v: 1,
  id: 'coach-rec-0001',
  handId: 'coach-rec-0001',
  no: 7,
  playedAt: '2026-12-18T00:00:00.000Z',
  mode: 'friend',
  lang: 'en',
  appVersion: 'test',
  table: { seatCount: 3, sb: 50, bb: 100, buttonSeat: 2, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: 10000 },
    { seat: 1, kind: 'human', name: 'Junpei', bot: null, startStack: 10000 },
    { seat: 2, kind: 'bot', name: 'Claude', bot: { engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude', style: 'balanced' }, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['As', 'Kd'] },
  actions: [
    { i: 0, street: 'PREFLOP', seat: 0, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 1, type: 'post_bb', to: 100, added: 100 },
    { i: 2, street: 'PREFLOP', seat: 2, type: 'raise', to: 300, added: 300 },
    { i: 3, street: 'PREFLOP', seat: 0, type: 'call', to: 300, added: 250 },
    { i: 4, street: 'PREFLOP', seat: 1, type: 'fold', to: 100, added: 0 },
    { i: 5, street: 'FLOP', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 6, street: 'FLOP', seat: 2, type: 'bet', to: 200, added: 200 },
    { i: 7, street: 'FLOP', seat: 0, type: 'call', to: 200, added: 200 },
    { i: 8, street: 'TURN', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 9, street: 'TURN', seat: 2, type: 'check', to: 0, added: 0 },
    { i: 10, street: 'RIVER', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 11, street: 'RIVER', seat: 2, type: 'bet', to: 484, added: 484 },
    { i: 12, street: 'RIVER', seat: 0, type: 'fold', to: 0, added: 0 },
  ],
  board: ['Qs', 'Js', 'Ts', '2h', '5c'],
  showdown: [],
  pots: [{ kind: 'main', amount: 1100, eligible: [2], winners: [2], shares: [1100] }],
  returned: [{ seat: 2, amount: 484 }],
  endStacks: [
    { seat: 0, stack: 9500 },
    { seat: 1, stack: 9900 },
    { seat: 2, stack: 10600 },
  ],
  botReveals: [
    {
      seat: 2,
      name: 'Claude',
      engine: 'llm',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      style: 'balanced',
      holeCards: ['7c', '2d'],
      decisions: [{ actionIndex: 6, street: 'FLOP', action: 'bet', amount: 200, thought: 'BOT-THOUGHT-MARK 77.7%', metrics: null, fallback: false, fallbackCode: null }],
      chat: [{ actionIndex: 11, text: 'BOT-CHAT-MARK' }],
    },
  ],
  botChat: [{ seat: 2, actionIndex: 11, text: 'BOT-CHAT-MARK' }],
  coaching: null,
  shared: null,
};

/**
 * R3-L6 (coaching size cap): a heads-up min-raise war, me (seat 0, button and small blind) against a rule bot, `stack`
 * each, both all-in preflop at the end — stack / 100 + 2 actions (49,800 gives 500, the record limit) and about half
 * of them my decisions. `botName` stands in for the bot's label everywhere (a long one makes each action longer).
 */
export function war(stack: number, botName = 'Rule A'): HandRecordV1 {
  type Entry = HandRecordV1['actions'][number];
  const act = (i: number, seat: number, type: Entry['type'], to: number, added: number): Entry => ({ i, street: 'PREFLOP', seat, type, to, added });
  const actions: Entry[] = [act(0, 0, 'post_sb', 50, 50), act(1, 1, 'post_bb', 100, 100)];
  const bet = [50, 100];
  let seat = 0;
  for (let to = 200; to < stack; to += 100) {
    actions.push(act(actions.length, seat, 'raise', to, to - bet[seat]!));
    bet[seat] = to;
    seat = 1 - seat;
  }
  actions.push(act(actions.length, seat, 'allin', stack, stack - bet[seat]!));
  actions.push(act(actions.length, 1 - seat, 'allin', stack, stack - bet[1 - seat]!));
  return {
    ...REC,
    id: `coach-war-${stack}`,
    handId: `coach-war-${stack}`,
    mode: 'practice',
    table: { seatCount: 2, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 0, bbSeat: 1 },
    seats: [
      { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: stack },
      { seat: 1, kind: 'bot', name: botName, bot: { engine: 'rule', provider: null, model: null, label: botName, style: 'aggressive' }, startStack: stack },
    ],
    me: { seat: 0, holeCards: ['Qc', 'Qh'] },
    actions,
    board: ['3h', '8c', 'Ts', '4d', '6s'],
    showdown: [
      { seat: seat === 0 ? 0 : 1, cards: seat === 0 ? ['Qc', 'Qh'] : ['Ad', 'Kd'], rank: seat === 0 ? 'pair' : 'high_card' },
      { seat: seat === 0 ? 1 : 0, cards: seat === 0 ? ['Ad', 'Kd'] : ['Qc', 'Qh'], rank: seat === 0 ? 'high_card' : 'pair' },
    ],
    pots: [{ kind: 'main', amount: 2 * stack, eligible: [0, 1], winners: [0], shares: [2 * stack] }],
    returned: [],
    endStacks: [
      { seat: 0, stack: 2 * stack },
      { seat: 1, stack: 0 },
    ],
    botReveals: [],
    botChat: [],
  };
}
