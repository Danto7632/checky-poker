// Bot turns, bot chat and the after-hand reveal (SS14-SS17, bot.io.v1 worker_rules, story 3-1).
//
// A bot acts once BOTH its decision has arrived (BOT_DECISION — rule bots decide inside the Worker at once, LLM bots
// answer through W.BOT_RESULT or the Worker's DV9 fallback) and its thinking delay has elapsed (TIMER bot:<reqId>).
// A decision for an older request, or for a turn that already moved on, is ignored.
//
// Every decision goes through nearestLegal (rule and LLM bots alike), so a bot never stalls the hand; the correction
// leaves no trace in the action log (SS15-AC3). The applied action is remembered in the sealed BotMemory with its
// thought, metrics and fallback flag; a chat line goes to everyone in the same input (after the view of the action)
// unless room.settings.botChatter is off. When the hand is COMPLETE the memory becomes BotReveal[] (reveal.ts).
import { applyActionWith } from '../hand/apply';
import { legalActions, nearestLegal } from '../hand/legal';
import { envelope } from '../protocol/envelope';
import type { ChatLine } from '../protocol/view-types';
import { CheckyError } from '../util/checky-error';
import { randomId } from '../util/ids';
import { afterHand, guardInvariant } from './between-hands';
import { cutCodePoints } from './reveal';
import type { BotDecisionMemo, BotMemory, Effect, ReduceCtx, TableBotDecision, TableState } from './state';

/** Apply the pending bot decision if it is ready. Mutates `t` (a clone). */
export function maybeApplyBot(t: TableState, fx: Effect[], ctx: ReduceCtx): void {
  const pending = t.pendingBot;
  const hand = t.hand;
  if (pending === null || !pending.thinkDone || !pending.arrived || hand === null) return;
  if (hand.handId !== pending.handId || hand.turnSeq !== pending.turnSeq || hand.toAct !== pending.seat) {
    t.pendingBot = null;
    return;
  }
  t.pendingBot = null;
  const seat = pending.seat;
  // A null decision (the rule bot itself failed) plays nearestLegal's fold row: check when free, else fold.
  const d: TableBotDecision = pending.decision ?? { action: 'fold', amount: null };
  const fallbackCode = d.fallbackCode ?? null;
  guardInvariant(t, fx, () => {
    const legal = legalActions(hand, seat)!;
    let applied;
    try {
      applied = applyActionWith(hand, { seat, ...nearestLegal(d, legal) }, undefined, fallbackCode !== null);
    } catch (e) {
      // nearestLegal only returns what `legal` accepts (property-tested), so this is a defence line, not a path.
      if (!(e instanceof CheckyError) || e.code === 'E-ENG-INVARIANT') throw e;
      fx.push({ t: 'ERROR', code: 'E-ACT-ILLEGAL' });
      applied = applyActionWith(hand, { seat, type: legal.check ? 'check' : 'fold' }, undefined, fallbackCode !== null);
    }
    const entry = applied.state.actions[applied.state.seats.find((p) => p.seat === seat)!.lastActionIndex!]!;
    const memo: BotDecisionMemo = {
      actionIndex: entry.i,
      street: entry.street,
      action: entry.type,
      amount: entry.to,
      thought: cutCodePoints(d.thought ?? '', t.config.thoughtMaxLen),
      metrics: d.metrics ?? null,
      fallback: fallbackCode !== null,
      fallbackCode,
    };
    const chat = t.config.settings.botChatter && typeof d.chat === 'string' && d.chat.trim() !== '' ? cutCodePoints(d.chat, t.config.botChatMaxLen) : null;
    t.bots = remember(t.bots, seat, memo, chat);
    t.hand = applied.state;
    if (chat !== null) botChat(t, fx, ctx, seat, hand.handId, chat);
    afterHand(t, fx, ctx, applied.events);
  });
}

/** Copy-on-write: the memory object of the incoming table is never changed (a dropped input returns that table). */
function remember(m: BotMemory, seat: number, memo: BotDecisionMemo, chat: string | null): BotMemory {
  const cur = m.seats[seat] ?? { decisions: [], chat: [] };
  return {
    ...m,
    seats: {
      ...m.seats,
      [seat]: { decisions: [...cur.decisions, memo], chat: chat === null ? cur.chat : [...cur.chat, { actionIndex: memo.actionIndex, text: chat }] },
    },
  };
}

/** A bot line to everyone (practice and arena: this device only) and into the bot chat tail (DV14). */
function botChat(t: TableState, fx: Effect[], ctx: ReduceCtx, seat: number, handId: string, text: string): void {
  const line: ChatLine = { id: randomId(ctx.rng, 9), seat, name: t.seats[seat]?.nick ?? '', kind: 'bot', text, sys: null, handId, atMs: 0 };
  t.chatTail = [...t.chatTail, line].slice(-t.config.botChatTail);
  fx.push({ t: 'SEND', to: 'all', env: envelope('H.CHAT', 0, { line }) });
}
