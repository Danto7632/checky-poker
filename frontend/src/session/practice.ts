// A-SES-PRACTICE: createPracticeClient -> PracticeTableClient (US18, US30). Practice runs on the same dealer Worker as
// a friend room, with transport 'none' (local-room.ts: no relay, no WebRTC, no fetch, no net module in the static
// graph — SS4-AC2, RL-07). The table starts dealing as soon as the client exists (US18 AC1: Start -> first deal).
// LLM bots ask deps.botDecider through the room's bot bridge (US30); the practice client never listens to
// visibilitychange (the hidden-tab pause is the arena's only, W5-U2 — sitout_rule bounds the practice cost).
//
// Tests swap the Worker with the in-process port through createPracticeClientWith + createSharedHost (the index
// exports only createPracticeClient, so app code cannot pick a main-thread dealer).
import type { BotSpec, EngineAction, TableConfig, TurnSeconds } from '@checky/engine/protocol';
import { CheckyError } from '@checky/engine/util';
import { openLocalRoom } from './local-room';
import { acquireTabHost, type SharedHost } from './shared-host';
import type { PracticeOptions, PracticeTableClient } from './types';

const PRACTICE_TURN_SECONDS: readonly TurnSeconds[] = [30, 60, null];
/** Practice rpk never leaves the Worker (not in views or records), so any constant works (story 1-1 F-1). */
const PRACTICE_RPK = 'practice';

export function createPracticeClient(opts: PracticeOptions): PracticeTableClient {
  return createPracticeClientWith(opts, acquireTabHost);
}

/**
 * Throws CheckyError('E-ENG-INVALID-INIT') for 0 or more than 5 bots, or turnSeconds outside 30|60|null — checked
 * before the Worker is acquired, so a bad request never takes the Worker from a running table.
 */
export function createPracticeClientWith(opts: PracticeOptions, acquire: SharedHost['acquire']): PracticeTableClient {
  const { deps, profile } = opts;
  const d = deps.config.defaults;
  if (!Array.isArray(opts.bots) || opts.bots.length < 1 || opts.bots.length > 5) throw new CheckyError('E-ENG-INVALID-INIT');
  if (!PRACTICE_TURN_SECONDS.includes(opts.settings.turnSeconds)) throw new CheckyError('E-ENG-INVALID-INIT');

  const config: TableConfig = {
    kind: 'practice',
    transport: 'none',
    // seatCount is ours to decide: me + the bots, whatever the caller passed (M3A-15).
    settings: { ...opts.settings, seatCount: opts.bots.length + 1 },
    // Room language = the creator's UI language (SS27 rule 4).
    lang: profile.lang,
    nextHandDelayMs: d.DV5.nextHandMs,
    nextHandDelayWithRevealMs: d.DV5.withRevealMs,
    maxTimeoutStrikes: d.DV6,
    hostReconnectWaitMs: d.DV7,
    botThinkMs: d.DV25.thinkMs,
    llmDecisionTimeoutMs: d.DV9,
    chatMaxLen: d.DV12.maxLen,
    chatPerSec: d.DV12.perSec,
    botChatMaxLen: d.DV11.maxLen,
    thoughtMaxLen: d.DV13,
    botChatTail: d.DV14,
  };

  const room = openLocalRoom({
    config,
    host: { rpk: PRACTICE_RPK, nick: profile.nickname, avatarSeed: profile.avatarSeed, lang: profile.lang },
    mode: 'practice',
    deps,
    acquire,
  });
  for (const bot of opts.bots) void room.command({ t: 'ADD_BOT', seat: null, bot: { ...bot } satisfies BotSpec });
  void room.command({ t: 'START' });

  const store = room.store;
  return {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (listener) => store.subscribe(listener),
    act(action: EngineAction) {
      const view = store.getSnapshot().view;
      if (view?.hand == null || view.me.seat === null) return Promise.resolve({ ok: false, code: 'E-ACT-STALE' });
      return room.command({ t: 'ACT', handId: view.hand.handId, turnSeq: view.hand.turnSeq, action: { ...action, seat: view.me.seat } });
    },
    sit: (mode) => room.send({ t: 'W.CMD', cmd: { t: 'SIT', mode } }),
    refill: () => room.send({ t: 'W.CMD', cmd: { t: 'REFILL' } }),
    // R-10: leave() = CLOSE now (a running hand is voided, no record), resolves on H.CLOSED.
    leave: () => room.leave(),
    // Practice has one seat that is always mine: taking or leaving a seat is not a practice action.
    takeSeat: () => Promise.resolve({ ok: false, code: 'E-ROOM-BAD-TRANSITION' }),
    standUp: () => undefined,
    showCards: () => room.send({ t: 'W.CMD', cmd: { t: 'SHOW' } }),
    react: (code) => room.send({ t: 'W.CMD', cmd: { t: 'REACT', code } }),
    dealNow: () => room.send({ t: 'W.CMD', cmd: { t: 'DEAL_NOW' } }),
    fastForward: () => room.send({ t: 'W.CMD', cmd: { t: 'FAST_FORWARD' } }),
    // Practice has no chat UI; the Worker answers E-ROOM-BAD-TRANSITION (human chat is a friend-room feature).
    chat: (text) => room.command({ t: 'CHAT', text }),
    inviteInfo: () => null,
    dispose: () => room.release(),
    pause: () => room.send({ t: 'W.CMD', cmd: { t: 'PAUSE' } }),
    resume: () => room.send({ t: 'W.CMD', cmd: { t: 'RESUME' } }),
    // MA-R1-07: applied with the next H.VIEW (room.settings) plus a local N-SETTINGS.
    setOption: (opt) => room.send({ t: 'W.CMD', cmd: { t: 'SET_OPTION', ...opt } }),
  };
}
