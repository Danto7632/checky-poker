// A-SES-ARENA (I-18): createArenaClient({settings, bots, deps}) -> ArenaTableClient — bots playing each other while
// this device watches (SS30, US47). A local room (local-room.ts): the tab's dealer Worker, transport 'none', no net
// loader (SS30-AC2). The Worker's arena projection — every bot's cards and thoughts as they happen — is allowed only
// for kind 'arena' with no transport, no human seat and one spectator; the check lives in projectView (SS30-AC1), never
// here.
//
//   created      -> W.INIT{kind:'arena', arenaSeats: bots, host: null}; the Worker deals the first hand itself (PH-21)
//   pause()      -> W.CMD PAUSE: stops before the next bot decision (pause_rule.arena), N-PAUSED
//   tab hidden   -> W.VISIBILITY{hidden:true}: the same stop. Visible again -> W.VISIBILITY{hidden:false}, which changes
//                   nothing: the screen offers Resume (no auto resume — Q-002). This listener is the session's, not the
//                   app's (contract `visibility`).
//   resume()     -> W.CMD RESUME: continues from where it stopped, N-RESUMED
//   act / chat   -> {ok:false, code:'E-ROOM-BAD-TRANSITION'} — a spectator has no seat; sit / refill / standUp / showCards: no-op, takeSeat: E-ROOM-BAD-TRANSITION
//   leave()      -> CLOSE now, resolves on H.CLOSED; dispose() gives the Worker back at once
// Records are saved with mode 'arena' and me.seat = null (US47 AC7), from the spectator's views like any record.
import type { Lang, TableConfig } from '@checky/engine/protocol';
import { LANGS } from '@checky/engine/protocol';
import { createTable } from '@checky/engine/table';
import { openLocalRoom } from './local-room';
import { acquireTabHost, type SharedHost } from './shared-host';
import type { ArenaOptions, ArenaTableClient } from './types';

/**
 * The room language (SS27 rule 4 — the creator's UI language): A-SES-ARENA carries no profile, so it is read from
 * <html lang>, which the app's i18n keeps on the effective UI language; 'en' when that is not a room language.
 * [reading → @Paul: add `lang` to the arena options in p6 if the app should pass it explicitly]
 */
function uiLang(): Lang {
  const l = typeof document === 'undefined' ? '' : document.documentElement.lang;
  return (LANGS as readonly string[]).includes(l) ? (l as Lang) : 'en';
}

export function createArenaClient(opts: ArenaOptions): ArenaTableClient {
  return createArenaClientWith(opts, acquireTabHost);
}

/**
 * Throws CheckyError('E-ENG-INVALID-INIT') before the Worker is acquired for anything createTable refuses: fewer than 2
 * or more than 6 bots, a bad BotSpec, out-of-range blinds or stack (the same rule as the Worker — validate_first).
 * seatCount = bots.length; settings.turnSeconds is passed through unchecked (no human turn in an arena, RG1-M17-06).
 */
export function createArenaClientWith(opts: ArenaOptions, acquire: SharedHost['acquire']): ArenaTableClient {
  const { deps } = opts;
  const d = deps.config.defaults;
  const bots = Array.isArray(opts.bots) ? opts.bots.map((b) => ({ ...b })) : [];
  const config: TableConfig = {
    kind: 'arena',
    transport: 'none',
    settings: { ...opts.settings, seatCount: bots.length },
    lang: uiLang(),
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
    arenaSeats: bots,
  };
  createTable(config, null); // throws E-ENG-INVALID-INIT (dry run: the Worker's own rule, before the Worker is taken)

  const room = openLocalRoom({ config, host: null, mode: 'arena', deps, acquire });
  const onVisibility = (): void => room.send({ t: 'W.VISIBILITY', hidden: document.visibilityState === 'hidden' });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
    room.onEnd(() => document.removeEventListener('visibilitychange', onVisibility));
  }

  const store = room.store;
  const noSeat = () => Promise.resolve({ ok: false as const, code: 'E-ROOM-BAD-TRANSITION' as const });
  return {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (listener) => store.subscribe(listener),
    act: noSeat,
    chat: noSeat,
    sit: () => undefined,
    refill: () => undefined,
    takeSeat: noSeat,
    standUp: () => undefined,
    showCards: () => undefined,
    react: (code) => room.send({ t: 'W.CMD', cmd: { t: 'REACT', code } }),
    dealNow: () => room.send({ t: 'W.CMD', cmd: { t: 'DEAL_NOW' } }),
    leave: () => room.leave(),
    inviteInfo: () => null,
    dispose: () => room.release(),
    pause: () => room.send({ t: 'W.CMD', cmd: { t: 'PAUSE' } }),
    resume: () => room.send({ t: 'W.CMD', cmd: { t: 'RESUME' } }),
  };
}
