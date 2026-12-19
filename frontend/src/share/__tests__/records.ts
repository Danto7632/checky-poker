// Fixed HandRecordV1 fixtures for the encoder tests (AC-10). Each one replays cleanly through the engine's own
// verifyReplay (encode.test.ts checks), so pots, returns and end stacks are what the engine would have produced.
// Names, thoughts and chat are invented; no real key, nickname or room code appears.
//
// - EXAMPLE: the data-model-erd section 6 example (3 seats, friend room); its payload must equal the contract
//   example string character for character.
// - LONG: the A7 long hand — 6 seats, friend room, river showdown, 24 actions, two bots (rule and LLM).
// - SHORT: practice, preflop only, 7 actions, three rule bots, Japanese thoughts.
// - ARENA: four bots (rule / LLM, styles mixed), no hero seat.
// Story 4-2 adds hands played through the engine itself (a scratch run of createHand/applyAction gave the exact
// actions, showdown order, pots and end stacks, then copied here as literals and checked again by verifyReplay):
// - HEADSUP: practice, BTN/SB hero vs an LLM bot to a river showdown; one bot chat line has no action (null index).
// - SIDEPOTS: friend room, five seats with five stack sizes: three all-ins preflop, four pots, four winners.
// - SIX: friend room, 6 seats (hero + 2 people + 3 bots: rule, OpenAI, Gemini), river showdown between two bots.
// - WAR: practice heads-up min-raise war to 20,000 (202 actions, 100 bot decisions): no trimming makes it fit.
// sixWith / warWith fill thoughts and chat so one hand serves the untrimmed, trimmed, chat-dropped and over-limit
// cases. Their text comes from a seeded LCG (glibc constants), so it does not compress away and never changes.
import type { ActionLogEntry, BotReveal, HandRecordV1 } from '@checky/engine/record';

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

/** Seeded LCG word stream: `n` random lower-case 5-letter words joined by spaces (reproducible, poorly compressible). */
export function words(seed: number, n: number): string {
  let x = seed;
  const next = (): number => (x = (x * 1103515245 + 12345) % 2147483648) >>> 8;
  return Array.from({ length: n }, () => Array.from({ length: 5 }, () => String.fromCharCode(97 + (next() % 26))).join('')).join(' ');
}

const act = (i: number, street: ActionLogEntry['street'], seat: number, type: ActionLogEntry['type'], to: number, added: number): ActionLogEntry => ({ i, street, seat, type, to, added });

export const HEADSUP: HandRecordV1 = {
  ...base,
  id: 'hand-headsup-0005',
  handId: 'hand-headsup-0005',
  no: 4,
  mode: 'practice',
  lang: 'en',
  table: { seatCount: 2, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: 10000 },
    { seat: 1, kind: 'bot', name: 'Gemini T', bot: { engine: 'llm', provider: 'gemini', model: 'gemini-3.8-flash', label: 'Gemini T', style: 'tight' }, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['Ah', 'Jd'] },
  actions: [
    act(0, 'PREFLOP', 0, 'post_sb', 50, 50),
    act(1, 'PREFLOP', 1, 'post_bb', 100, 100),
    act(2, 'PREFLOP', 0, 'raise', 300, 250),
    act(3, 'PREFLOP', 1, 'raise', 900, 800),
    act(4, 'PREFLOP', 0, 'call', 900, 600),
    act(5, 'FLOP', 1, 'bet', 600, 600),
    act(6, 'FLOP', 0, 'call', 600, 600),
    act(7, 'TURN', 1, 'check', 0, 0),
    act(8, 'TURN', 0, 'check', 0, 0),
    act(9, 'RIVER', 1, 'bet', 1500, 1500),
    act(10, 'RIVER', 0, 'call', 1500, 1500),
  ],
  board: ['Js', '7c', '2d', '9h', '3s'],
  showdown: [
    { seat: 1, cards: ['Kc', 'Kh'], rank: 'pair' },
    { seat: 0, cards: ['Ah', 'Jd'], rank: 'pair' },
  ],
  pots: [{ kind: 'main', amount: 6000, eligible: [0, 1], winners: [1], shares: [6000] }],
  returned: [],
  endStacks: [
    { seat: 0, stack: 7000 },
    { seat: 1, stack: 13000 },
  ],
  botReveals: [
    {
      seat: 1,
      name: 'Gemini T',
      engine: 'llm',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      style: 'tight',
      holeCards: ['Kc', 'Kh'],
      decisions: [
        d(3, 'PREFLOP', 'raise', 900, 'Kings. Three-bet for value.'),
        d(5, 'FLOP', 'bet', 600, 'Overpair on a dry board, keep betting.'),
        d(7, 'TURN', 'check', 0, 'Pot control on the turn.', true),
        d(9, 'RIVER', 'bet', 1500, 'Thin value against a jack.'),
      ],
      chat: [{ actionIndex: 9, text: 'Pay me.' }],
    },
  ],
  botChat: [
    { seat: 1, actionIndex: null, text: 'Good luck, have fun.' },
    { seat: 1, actionIndex: 9, text: 'Pay me.' },
  ],
};

export const SIDEPOTS: HandRecordV1 = {
  ...base,
  id: 'hand-sidepots-0006',
  handId: 'hand-sidepots-0006',
  no: 9,
  mode: 'friend',
  lang: 'ja',
  table: { seatCount: 5, sb: 50, bb: 100, buttonSeat: 4, sbSeat: 0, bbSeat: 1 },
  seats: [
    { seat: 0, kind: 'me', name: 'ミナ', bot: null, startStack: 10000 },
    { seat: 1, kind: 'human', name: 'ジュン', bot: null, startStack: 2500 },
    { seat: 2, kind: 'bot', name: 'Bot Aki', bot: { engine: 'rule', provider: null, model: null, label: 'Bot Aki', style: 'balanced' }, startStack: 1000 },
    { seat: 3, kind: 'human', name: 'ソラ', bot: null, startStack: 6000 },
    { seat: 4, kind: 'bot', name: 'Claude A', bot: { engine: 'llm', provider: 'anthropic', model: 'claude-haiku-5-5', label: 'Claude A', style: 'aggressive' }, startStack: 10000 },
  ],
  me: { seat: 0, holeCards: ['Ts', 'Th'] },
  actions: [
    act(0, 'PREFLOP', 0, 'post_sb', 50, 50),
    act(1, 'PREFLOP', 1, 'post_bb', 100, 100),
    act(2, 'PREFLOP', 2, 'allin', 1000, 1000),
    act(3, 'PREFLOP', 3, 'allin', 6000, 6000),
    act(4, 'PREFLOP', 4, 'call', 6000, 6000),
    act(5, 'PREFLOP', 0, 'call', 6000, 5950),
    act(6, 'PREFLOP', 1, 'allin', 2500, 2400),
    act(7, 'FLOP', 0, 'check', 0, 0),
    act(8, 'FLOP', 4, 'bet', 2000, 2000),
    act(9, 'FLOP', 0, 'call', 2000, 2000),
    act(10, 'TURN', 0, 'check', 0, 0),
    act(11, 'TURN', 4, 'check', 0, 0),
    act(12, 'RIVER', 0, 'check', 0, 0),
    act(13, 'RIVER', 4, 'check', 0, 0),
  ],
  board: ['2c', '7d', '9s', 'Jh', '4c'],
  showdown: [
    { seat: 0, cards: ['Ts', 'Th'], rank: 'pair' },
    { seat: 1, cards: ['Ks', 'Kd'], rank: 'pair' },
    { seat: 2, cards: ['Ac', 'Ad'], rank: 'pair' },
    { seat: 3, cards: ['Qs', 'Qc'], rank: 'pair' },
    { seat: 4, cards: ['8s', '8d'], rank: 'pair' },
  ],
  pots: [
    { kind: 'main', amount: 5000, eligible: [0, 1, 2, 3, 4], winners: [2], shares: [5000] },
    { kind: 'side', amount: 6000, eligible: [0, 1, 3, 4], winners: [1], shares: [6000] },
    { kind: 'side', amount: 10500, eligible: [0, 3, 4], winners: [3], shares: [10500] },
    { kind: 'side', amount: 4000, eligible: [0, 4], winners: [0], shares: [4000] },
  ],
  returned: [],
  endStacks: [
    { seat: 0, stack: 6000 },
    { seat: 1, stack: 6000 },
    { seat: 2, stack: 5000 },
    { seat: 3, stack: 10500 },
    { seat: 4, stack: 2000 },
  ],
  botReveals: [
    { seat: 2, name: 'Bot Aki', engine: 'rule', provider: null, model: null, style: 'balanced', holeCards: ['Ac', 'Ad'], decisions: [d(2, 'PREFLOP', 'allin', 1000, 'エースのペア — オールイン。')], chat: [] },
    {
      seat: 4,
      name: 'Claude A',
      engine: 'llm',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      style: 'aggressive',
      holeCards: ['8s', '8d'],
      decisions: [d(4, 'PREFLOP', 'call', 6000, '小さいペアでもこの値段なら。'), d(8, 'FLOP', 'bet', 2000, 'サイドポットを取りに行く。'), d(11, 'TURN', 'check', 0, '様子見。'), d(13, 'RIVER', 'check', 0, 'ショーダウンへ。')],
      chat: [{ actionIndex: 8, text: '勝負！' }],
    },
  ],
  botChat: [{ seat: 4, actionIndex: 8, text: '勝負！' }],
};

const SIX_ACTIONS: ActionLogEntry[] = [
  act(0, 'PREFLOP', 0, 'post_sb', 50, 50),
  act(1, 'PREFLOP', 1, 'post_bb', 100, 100),
  act(2, 'PREFLOP', 2, 'raise', 300, 300),
  act(3, 'PREFLOP', 3, 'call', 300, 300),
  act(4, 'PREFLOP', 4, 'call', 300, 300),
  act(5, 'PREFLOP', 5, 'raise', 900, 900),
  act(6, 'PREFLOP', 0, 'fold', 50, 0),
  act(7, 'PREFLOP', 1, 'fold', 100, 0),
  act(8, 'PREFLOP', 2, 'call', 900, 600),
  act(9, 'PREFLOP', 3, 'fold', 300, 0),
  act(10, 'PREFLOP', 4, 'call', 900, 600),
  act(11, 'FLOP', 2, 'check', 0, 0),
  act(12, 'FLOP', 4, 'bet', 1200, 1200),
  act(13, 'FLOP', 5, 'call', 1200, 1200),
  act(14, 'FLOP', 2, 'call', 1200, 1200),
  act(15, 'TURN', 2, 'check', 0, 0),
  act(16, 'TURN', 4, 'check', 0, 0),
  act(17, 'TURN', 5, 'bet', 2400, 2400),
  act(18, 'TURN', 2, 'fold', 0, 0),
  act(19, 'TURN', 4, 'call', 2400, 2400),
  act(20, 'RIVER', 4, 'check', 0, 0),
  act(21, 'RIVER', 5, 'check', 0, 0),
];
const SIX_BOTS: Record<number, { name: string; bot: NonNullable<HandRecordV1['seats'][number]['bot']>; hole: [BotReveal['holeCards'][0], BotReveal['holeCards'][1]] }> = {
  2: { name: 'Rocky', bot: { engine: 'rule', provider: null, model: null, label: 'Rocky', style: 'tight' }, hole: ['9c', '9d'] },
  4: { name: 'GPT', bot: { engine: 'llm', provider: 'openai', model: 'gpt-5-mini', label: 'GPT', style: 'balanced' }, hole: ['Qs', 'Qd'] },
  5: { name: 'Gemini', bot: { engine: 'llm', provider: 'gemini', model: 'gemini-3.8-flash', label: 'Gemini', style: 'aggressive' }, hole: ['Ah', 'Kh'] },
};

/**
 * SIX with `thought(k)` for the k-th bot decision (in seat, then action order) and, when given, `chat(k)` as that
 * decision's chat line. The hand itself never changes.
 */
export function sixWith(thought: (k: number) => string, chat?: (k: number) => string): HandRecordV1 {
  let k = 0;
  const botChat: HandRecordV1['botChat'] = [];
  const botReveals: BotReveal[] = [2, 4, 5].map((seat) => {
    const b = SIX_BOTS[seat]!;
    const decisions = SIX_ACTIONS.filter((a) => a.seat === seat && a.type !== 'post_sb' && a.type !== 'post_bb').map((a) => d(a.i, a.street, a.type, a.to, thought(k++)));
    const lines = chat === undefined ? [] : decisions.map((x, j) => ({ actionIndex: x.actionIndex, text: chat(k - decisions.length + j) }));
    for (const l of lines) botChat.push({ seat, ...l });
    return { seat, name: b.name, engine: b.bot.engine, provider: b.bot.provider, model: b.bot.model, style: b.bot.style, holeCards: b.hole, decisions, chat: lines };
  });
  return {
    ...base,
    id: 'hand-six-0007',
    handId: 'hand-six-0007',
    no: 30,
    mode: 'friend',
    lang: 'en',
    table: { seatCount: 6, sb: 50, bb: 100, buttonSeat: 5, sbSeat: 0, bbSeat: 1 },
    seats: [
      { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: 10000 },
      { seat: 1, kind: 'human', name: 'Jun', bot: null, startStack: 10000 },
      { seat: 2, kind: 'bot', name: 'Rocky', bot: SIX_BOTS[2]!.bot, startStack: 10000 },
      { seat: 3, kind: 'human', name: 'Sora', bot: null, startStack: 10000 },
      { seat: 4, kind: 'bot', name: 'GPT', bot: SIX_BOTS[4]!.bot, startStack: 10000 },
      { seat: 5, kind: 'bot', name: 'Gemini', bot: SIX_BOTS[5]!.bot, startStack: 10000 },
    ],
    me: { seat: 0, holeCards: ['7s', '2h'] },
    actions: SIX_ACTIONS.map((a) => ({ ...a })),
    board: ['Qh', 'Th', '4s', '6c', '2d'],
    showdown: [
      { seat: 4, cards: ['Qs', 'Qd'], rank: 'trips' },
      { seat: 5, cards: ['Ah', 'Kh'], rank: 'high_card' },
    ],
    pots: [{ kind: 'main', amount: 11550, eligible: [4, 5], winners: [4], shares: [11550] }],
    returned: [],
    endStacks: [
      { seat: 0, stack: 9950 },
      { seat: 1, stack: 9900 },
      { seat: 2, stack: 7900 },
      { seat: 3, stack: 9700 },
      { seat: 4, stack: 17050 },
      { seat: 5, stack: 5500 },
    ],
    botReveals,
    botChat,
  };
}

/** SIX with short, readable thoughts: well under 2,000 characters, nothing trimmed. */
export const SIX = sixWith((k) => `Decision ${k + 1}: the price is right here.`);

/**
 * WAR: heads-up min-raise war, hero (BTN/SB, seat 0) against a rule bot (seat 1), `stack` each (20,000 by default),
 * all-in preflop: stack / 100 + 2 actions (202 by default; 49,800 gives 500, the record limit).
 * `thought(k)` is the bot's k-th decision text; one bot chat line is added when `chat` is given.
 */
export function warWith(thought: (k: number) => string, chat?: string, stack = 20000): HandRecordV1 {
  const actions: ActionLogEntry[] = [act(0, 'PREFLOP', 0, 'post_sb', 50, 50), act(1, 'PREFLOP', 1, 'post_bb', 100, 100)];
  let to = 200;
  let seat = 0;
  const bet = [50, 100];
  while (to < stack) {
    actions.push(act(actions.length, 'PREFLOP', seat, 'raise', to, to - bet[seat]!));
    bet[seat] = to;
    to += 100;
    seat = 1 - seat;
  }
  actions.push(act(actions.length, 'PREFLOP', seat, 'allin', stack, stack - bet[seat]!));
  actions.push(act(actions.length, 'PREFLOP', 1 - seat, 'allin', stack, stack - bet[1 - seat]!));
  let k = 0;
  const decisions = actions.filter((a) => a.seat === 1 && a.type !== 'post_bb').map((a) => d(a.i, a.street, a.type, a.to, thought(k++)));
  const last = decisions[decisions.length - 1]!.actionIndex;
  const hero: HandRecordV1['showdown'][number] = { seat: 0, cards: ['Qc', 'Qh'], rank: 'pair' };
  const bot: HandRecordV1['showdown'][number] = { seat: 1, cards: ['Ad', 'Kd'], rank: 'high_card' };
  return {
    ...base,
    id: 'hand-war-0008',
    handId: 'hand-war-0008',
    no: 77,
    mode: 'practice',
    lang: 'en',
    table: { seatCount: 2, sb: 50, bb: 100, buttonSeat: 0, sbSeat: 0, bbSeat: 1 },
    seats: [
      { seat: 0, kind: 'me', name: 'Mina', bot: null, startStack: stack },
      { seat: 1, kind: 'bot', name: 'Rule A', bot: { engine: 'rule', provider: null, model: null, label: 'Rule A', style: 'aggressive' }, startStack: stack },
    ],
    me: { seat: 0, holeCards: ['Qc', 'Qh'] },
    actions,
    board: ['3h', '8c', 'Ts', '4d', '6s'],
    // The last aggressor (the seat that went all-in first) shows first.
    showdown: seat === 0 ? [hero, bot] : [bot, hero],
    pots: [{ kind: 'main', amount: 2 * stack, eligible: [0, 1], winners: [0], shares: [2 * stack] }],
    returned: [],
    endStacks: [
      { seat: 0, stack: 2 * stack },
      { seat: 1, stack: 0 },
    ],
    botReveals: [
      {
        seat: 1,
        name: 'Rule A',
        engine: 'rule',
        provider: null,
        model: null,
        style: 'aggressive',
        holeCards: ['Ad', 'Kd'],
        decisions,
        chat: chat === undefined ? [] : [{ actionIndex: last, text: chat }],
      },
    ],
    botChat: chat === undefined ? [] : [{ seat: 1, actionIndex: last, text: chat }],
  };
}

export const RECORDS = { EXAMPLE, LONG, SHORT, ARENA, HEADSUP, SIDEPOTS, SIX };
