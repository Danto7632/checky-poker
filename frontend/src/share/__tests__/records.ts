// Fixed HandRecordV1 fixtures for the encoder tests (AC-10). Each one replays cleanly through the engine's own
// verifyReplay (encode.test.ts checks), so pots, returns and end stacks are what the engine would have produced.
// Names, thoughts and chat are invented; no real key, nickname or room code appears.
//
// - EXAMPLE: the data-model-erd section 6 example (3 seats, friend room); its payload must equal the contract
//   example string character for character.
// - LONG: the A7 long hand — 6 seats, friend room, river showdown, 24 actions, two bots (rule and LLM).
// - SHORT: practice, preflop only, 7 actions, three rule bots, Japanese thoughts.
// - ARENA: four bots (rule / LLM, styles mixed), no hero seat.
import type { BotReveal, HandRecordV1 } from '@checky/engine/record';

type Decision = BotReveal['decisions'][number];
const d = (actionIndex: number, street: Decision['street'], action: Decision['action'], amount: number, thought: string, fallback = false): Decision => ({
  actionIndex,
  street,
  action,
  amount,
  thought,
  metrics: null,
  fallback,
  fallbackCode: null,
});

const base = {
  v: 1 as const,
  playedAt: '2026-11-02T11:22:33.000Z',
  appVersion: 'abc1234',
  coaching: null,
  shared: null,
};

export const EXAMPLE: HandRecordV1 = {
  ...base,
  id: 'hand-example-0001',
  handId: 'hand-example-0001',
  no: 7,
  mode: 'friend',
  lang: 'en',
  table: { seatCount: 3, sb: 50, bb: 100, buttonSeat: 2, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: 10000 },
    { seat: 1, kind: 'human', name: 'Jun', bot: null, startStack: 10000 },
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
      decisions: [d(6, 'FLOP', 'bet', 200, 'Hero always folds to river bets.')],
      chat: [{ actionIndex: 11, text: 'You sure about that?' }],
    },
  ],
  botChat: [{ seat: 2, actionIndex: 11, text: 'You sure about that?' }],
};

export const LONG: HandRecordV1 = {
  ...base,
  id: 'hand-long-0002',
  handId: 'hand-long-0002',
  no: 12,
  mode: 'friend',
  lang: 'en',
  table: { seatCount: 6, sb: 50, bb: 100, buttonSeat: 5, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: 10000 },
    { seat: 1, kind: 'human', name: 'Jun', bot: null, startStack: 10000 },
    { seat: 2, kind: 'bot', name: 'Rocky', bot: { engine: 'rule', provider: null, model: null, label: 'Rocky', style: 'aggressive' }, startStack: 10000 },
    { seat: 3, kind: 'human', name: 'Sora', bot: null, startStack: 10000 },
    { seat: 4, kind: 'bot', name: 'GPT tight', bot: { engine: 'llm', provider: 'openai', model: 'gpt-5-mini', label: 'GPT tight', style: 'tight' }, startStack: 10000 },
    { seat: 5, kind: 'human', name: 'Kai', bot: null, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['9d', '9c'] },
  actions: [
    { i: 0, street: 'PREFLOP', seat: 0, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 1, type: 'post_bb', to: 100, added: 100 },
    { i: 2, street: 'PREFLOP', seat: 2, type: 'raise', to: 300, added: 300 },
    { i: 3, street: 'PREFLOP', seat: 3, type: 'call', to: 300, added: 300 },
    { i: 4, street: 'PREFLOP', seat: 4, type: 'call', to: 300, added: 300 },
    { i: 5, street: 'PREFLOP', seat: 5, type: 'fold', to: 0, added: 0 },
    { i: 6, street: 'PREFLOP', seat: 0, type: 'call', to: 300, added: 250 },
    { i: 7, street: 'PREFLOP', seat: 1, type: 'call', to: 300, added: 200 },
    { i: 8, street: 'FLOP', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 9, street: 'FLOP', seat: 1, type: 'check', to: 0, added: 0 },
    { i: 10, street: 'FLOP', seat: 2, type: 'bet', to: 600, added: 600 },
    { i: 11, street: 'FLOP', seat: 3, type: 'call', to: 600, added: 600 },
    { i: 12, street: 'FLOP', seat: 4, type: 'fold', to: 0, added: 0 },
    { i: 13, street: 'FLOP', seat: 0, type: 'call', to: 600, added: 600 },
    { i: 14, street: 'FLOP', seat: 1, type: 'fold', to: 0, added: 0 },
    { i: 15, street: 'TURN', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 16, street: 'TURN', seat: 2, type: 'bet', to: 1500, added: 1500 },
    { i: 17, street: 'TURN', seat: 3, type: 'raise', to: 4000, added: 4000 },
    { i: 18, street: 'TURN', seat: 0, type: 'fold', to: 0, added: 0 },
    { i: 19, street: 'TURN', seat: 2, type: 'call', to: 4000, added: 2500 },
    { i: 20, street: 'RIVER', seat: 2, type: 'check', to: 0, added: 0 },
    { i: 21, street: 'RIVER', seat: 3, type: 'bet', to: 2000, added: 2000 },
    { i: 22, street: 'RIVER', seat: 2, type: 'allin', to: 5100, added: 5100 },
    { i: 23, street: 'RIVER', seat: 3, type: 'allin', to: 5100, added: 3100 },
  ],
  board: ['Ah', 'Kd', '7s', '4c', '2h'],
  showdown: [
    { seat: 2, cards: ['Ac', 'Qs'], rank: 'pair' },
    { seat: 3, cards: ['Kh', 'Ks'], rank: 'trips' },
  ],
  pots: [{ kind: 'main', amount: 21500, eligible: [2, 3], winners: [3], shares: [21500] }],
  returned: [],
  endStacks: [
    { seat: 0, stack: 9100 },
    { seat: 1, stack: 9700 },
    { seat: 2, stack: 0 },
    { seat: 3, stack: 21500 },
    { seat: 4, stack: 9700 },
    { seat: 5, stack: 10000 },
  ],
  botReveals: [
    {
      seat: 2,
      name: 'Rocky',
      engine: 'rule',
      provider: null,
      model: null,
      style: 'aggressive',
      holeCards: ['Ac', 'Qs'],
      decisions: [
        d(2, 'PREFLOP', 'raise', 300, 'Top-range opener from early position — raising.'),
        d(10, 'FLOP', 'bet', 600, 'Win chance 71.4% vs 4 random hands — betting.'),
        d(16, 'TURN', 'bet', 1500, 'Win chance 58.2% vs 2 random hands — betting.'),
        d(19, 'TURN', 'call', 4000, 'Win chance 41.0% vs 1 random hand; pot odds 3.8 : 1 needs 20.8% — calling.'),
        d(20, 'RIVER', 'check', 0, 'Win chance 30.1% vs 1 random hand — checking.'),
        d(22, 'RIVER', 'allin', 5100, 'Win chance 30.1% vs 1 random hand — all in.'),
      ],
      chat: [],
    },
    {
      seat: 4,
      name: 'GPT tight',
      engine: 'llm',
      provider: 'openai',
      model: 'gpt-5-mini',
      style: 'tight',
      holeCards: ['5h', '5d'],
      decisions: [d(4, 'PREFLOP', 'call', 300, 'Small pair, cheap set-mine in a multiway pot.'), d(12, 'FLOP', 'fold', 0, '', true)],
      chat: [{ actionIndex: 4, text: "Let's see a flop." }],
    },
  ],
  botChat: [{ seat: 4, actionIndex: 4, text: "Let's see a flop." }],
};

export const SHORT: HandRecordV1 = {
  ...base,
  id: 'hand-short-0003',
  handId: 'hand-short-0003',
  no: 3,
  mode: 'practice',
  lang: 'ja',
  table: { seatCount: 4, sb: 50, bb: 100, buttonSeat: 3, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'ミナ', bot: null, startStack: 10000 },
    { seat: 1, kind: 'bot', name: 'Bot Aki', bot: { engine: 'rule', provider: null, model: null, label: 'Bot Aki', style: 'balanced' }, startStack: 10000 },
    { seat: 2, kind: 'bot', name: 'Bot Ren', bot: { engine: 'rule', provider: null, model: null, label: 'Bot Ren', style: 'aggressive' }, startStack: 10000 },
    { seat: 3, kind: 'bot', name: 'Bot Yui', bot: { engine: 'rule', provider: null, model: null, label: 'Bot Yui', style: 'tight' }, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['Qh', 'Qd'] },
  actions: [
    { i: 0, street: 'PREFLOP', seat: 0, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 1, type: 'post_bb', to: 100, added: 100 },
    { i: 2, street: 'PREFLOP', seat: 2, type: 'raise', to: 250, added: 250 },
    { i: 3, street: 'PREFLOP', seat: 3, type: 'fold', to: 0, added: 0 },
    { i: 4, street: 'PREFLOP', seat: 0, type: 'raise', to: 800, added: 750 },
    { i: 5, street: 'PREFLOP', seat: 1, type: 'fold', to: 100, added: 0 },
    { i: 6, street: 'PREFLOP', seat: 2, type: 'fold', to: 250, added: 0 },
  ],
  board: [],
  showdown: [],
  pots: [{ kind: 'main', amount: 600, eligible: [0], winners: [0], shares: [600] }],
  returned: [{ seat: 0, amount: 550 }],
  endStacks: [
    { seat: 0, stack: 10350 },
    { seat: 1, stack: 9900 },
    { seat: 2, stack: 9750 },
    { seat: 3, stack: 10000 },
  ],
  botReveals: [
    { seat: 1, name: 'Bot Aki', engine: 'rule', provider: null, model: null, style: 'balanced', holeCards: ['8s', '3d'], decisions: [d(5, 'PREFLOP', 'fold', 0, '弱いハンドなので降ります。')], chat: [] },
    { seat: 2, name: 'Bot Ren', engine: 'rule', provider: null, model: null, style: 'aggressive', holeCards: ['Kc', 'Jc'], decisions: [d(2, 'PREFLOP', 'raise', 250, 'オープン範囲の上位 — レイズします。'), d(6, 'PREFLOP', 'fold', 0, '3ベットに対して降ります。')], chat: [] },
    { seat: 3, name: 'Bot Yui', engine: 'rule', provider: null, model: null, style: 'tight', holeCards: ['6h', '4h'], decisions: [d(3, 'PREFLOP', 'fold', 0, '範囲外なので降ります。')], chat: [] },
  ],
  botChat: [],
};

export const ARENA: HandRecordV1 = {
  ...base,
  id: 'hand-arena-0004',
  handId: 'hand-arena-0004',
  no: 21,
  mode: 'arena',
  lang: 'en',
  table: { seatCount: 4, sb: 50, bb: 100, buttonSeat: 3, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'bot', name: 'Rule B', bot: { engine: 'rule', provider: null, model: null, label: 'Rule B', style: 'balanced' }, startStack: 10000 },
    { seat: 1, kind: 'bot', name: 'Claude', bot: { engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude', style: 'aggressive' }, startStack: 10000 },
    { seat: 2, kind: 'bot', name: 'Rule T', bot: { engine: 'rule', provider: null, model: null, label: 'Rule T', style: 'tight' }, startStack: 10000 },
    { seat: 3, kind: 'bot', name: 'Gemini', bot: { engine: 'llm', provider: 'gemini', model: 'gemini-3.8-flash', label: 'Gemini', style: 'balanced' }, startStack: 10000 },
  ],
  me: { seat: null, holeCards: null },
  actions: [
    { i: 0, street: 'PREFLOP', seat: 0, type: 'post_sb', to: 50, added: 50 },
    { i: 1, street: 'PREFLOP', seat: 1, type: 'post_bb', to: 100, added: 100 },
    { i: 2, street: 'PREFLOP', seat: 2, type: 'fold', to: 0, added: 0 },
    { i: 3, street: 'PREFLOP', seat: 3, type: 'fold', to: 0, added: 0 },
    { i: 4, street: 'PREFLOP', seat: 0, type: 'call', to: 100, added: 50 },
    { i: 5, street: 'PREFLOP', seat: 1, type: 'check', to: 100, added: 0 },
    { i: 6, street: 'FLOP', seat: 0, type: 'check', to: 0, added: 0 },
    { i: 7, street: 'FLOP', seat: 1, type: 'bet', to: 100, added: 100 },
    { i: 8, street: 'FLOP', seat: 0, type: 'fold', to: 0, added: 0 },
  ],
  board: ['Td', '8h', '3c'],
  showdown: [],
  pots: [{ kind: 'main', amount: 200, eligible: [1], winners: [1], shares: [200] }],
  returned: [{ seat: 1, amount: 100 }],
  endStacks: [
    { seat: 0, stack: 9900 },
    { seat: 1, stack: 10100 },
    { seat: 2, stack: 10000 },
    { seat: 3, stack: 10000 },
  ],
  botReveals: [
    { seat: 0, name: 'Rule B', engine: 'rule', provider: null, model: null, style: 'balanced', holeCards: ['Jh', '9h'], decisions: [d(4, 'PREFLOP', 'call', 100, 'Completing the small blind.'), d(6, 'FLOP', 'check', 0, 'Checking a draw.'), d(8, 'FLOP', 'fold', 0, 'Folding the draw to a bet.')], chat: [] },
    { seat: 1, name: 'Claude', engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', style: 'aggressive', holeCards: ['Ac', '2c'], decisions: [d(5, 'PREFLOP', 'check', 0, 'Free flop.'), d(7, 'FLOP', 'bet', 100, 'Small stab on a dry board.')], chat: [{ actionIndex: 7, text: 'Mine.' }] },
    { seat: 2, name: 'Rule T', engine: 'rule', provider: null, model: null, style: 'tight', holeCards: ['7d', '2s'], decisions: [d(2, 'PREFLOP', 'fold', 0, 'Out of range — folding.')], chat: [] },
    { seat: 3, name: 'Gemini', engine: 'llm', provider: 'gemini', model: 'gemini-3.8-flash', style: 'balanced', holeCards: ['Qc', '5s'], decisions: [d(3, 'PREFLOP', 'fold', 0, 'Weak offsuit hand.')], chat: [{ actionIndex: 3, text: 'Next one.' }] },
  ],
  botChat: [
    { seat: 3, actionIndex: 3, text: 'Next one.' },
    { seat: 1, actionIndex: 7, text: 'Mine.' },
  ],
};

export const RECORDS = { EXAMPLE, LONG, SHORT, ARENA };
