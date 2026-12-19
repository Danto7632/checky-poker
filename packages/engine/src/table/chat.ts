// Table chat (SS17 rules 1, 2, 5, 6 — the human part; bot lines ride on bot decisions, bots.ts). The host Worker
// relays a human line to everyone (H.CHAT to all, the host's own screen included, in the same input) and keeps the last
// botChatTail (DV14) lines for bot input only. Human chat never reaches a record (N14: RecordBuilder.onChat keeps bot
// lines only).
//
//   kicked sender                      -> E-CHAT-BLOCKED
//   more than chatMaxLen code points   -> E-CHAT-TOO-LONG (the text is relayed byte for byte otherwise — the screen
//                                         renders it as text, never HTML: SS17-AC1 is 2-3's)
//   a second line within 1 s / chatPerSec of the sender's last accepted one -> E-CHAT-RATE
// Rejections leave the table untouched (the caller's NACK carries the code).
import { envelope } from '../protocol/envelope';
import type { ChatLine, ChatSysCode, SeatIndex } from '../protocol/view-types';
import { randomId } from '../util/ids';
import type { Effect, ReduceCtx, TableState } from './state';

export class ChatRejected extends Error {
  constructor(readonly code: 'E-CHAT-BLOCKED' | 'E-CHAT-TOO-LONG' | 'E-CHAT-RATE' | 'E-ROOM-BAD-TRANSITION') {
    super(code);
  }
}

// ponytail: the system-line `text` is an English fallback for every room language; screens render
// chat.sys.<code> in the viewer's language (M3A-18), so only a client without that key shows it. Add ja/ko
// fallbacks here if a client that ignores `sys` ever ships.
// The sentences are the ui-spec-table T-03 chat.sys.* en values character for character (design-pre W5 R2 section 7).
// Bots never read them: host/bot-bridge.ts chatTailOf keeps human and bot lines only (bot.io.v1 chatTail). 'removed'
// is only the host's KICK, hence "by the host".
const SYSTEM_TEXT: Record<ChatSysCode, (name: string) => string> = {
  joined: (n) => `${n} joined`,
  left: (n) => `${n} left`,
  removed: (n) => `${n} was removed by the host`,
};

function relay(t: TableState, fx: Effect[], line: ChatLine): void {
  t.chatTail = [...t.chatTail, line].slice(-t.config.botChatTail);
  fx.push({ t: 'SEND', to: 'all', env: envelope('H.CHAT', 0, { line }) });
}

/** A human line from `rpk` (the host or a guest). Throws ChatRejected; the caller answers H.ACK / H.NACK. */
export function humanChat(t: TableState, fx: Effect[], ctx: ReduceCtx, from: { rpk: string; seat: SeatIndex | null; name: string }, text: string): void {
  if (t.kicked.includes(from.rpk)) throw new ChatRejected('E-CHAT-BLOCKED');
  const len = [...text].length;
  if (len === 0) throw new ChatRejected('E-ROOM-BAD-TRANSITION');
  if (len > t.config.chatMaxLen) throw new ChatRejected('E-CHAT-TOO-LONG');
  const last = t.lastChatMs[from.rpk];
  if (last !== undefined && t.nowMs - last < 1000 / t.config.chatPerSec) throw new ChatRejected('E-CHAT-RATE');
  t.lastChatMs[from.rpk] = t.nowMs;
  // atMs is stamped by each receiving device (ClientSnapshot chat); 0 on the wire.
  relay(t, fx, { id: randomId(ctx.rng, 9), seat: from.seat, name: from.name, kind: 'human', text, sys: null, handId: t.hand?.handId ?? null, atMs: 0 });
}

/** Joined / left / removed (M3A-18). */
export function systemChat(t: TableState, fx: Effect[], ctx: ReduceCtx, code: ChatSysCode, name: string): void {
  relay(t, fx, { id: randomId(ctx.rng, 9), seat: null, name: '', kind: 'system', text: SYSTEM_TEXT[code](name), sys: { code, name }, handId: t.hand?.handId ?? null, atMs: 0 });
}
