// What the table chat keeps for one table client, outside any screen (3-3 AC-21, R2 review M-1). ChatPanel comes and
// goes — the >= 1024 side panel keeps it mounted, but the < 1024 chat sheet mounts it only while open, and the whole
// table unmounts on H-01 "Back to the table" while the client lives on — so what must not be lost lives here:
//   pins   the seat's name for each N-BOT-NEXT-HAND line and the seat's bot for each bot line, read from the view the
//          entry arrived with. "Ada leaves after this hand." keeps its name after Ada has left, and a departed LLM
//          bot's lines keep "AI · GPT" (D31 P8: model output must never read as the house bot).
//   draft  the composer's text and E-CHAT-BLOCKED, so closing the chat sheet (to act on my turn) or switching tabs
//          does not throw away what was typed.
//   marks  what I set on this table — seats whose chat I muted, "Mute all bots" — and the < 1024 chat button's unread
//          count with the last line it counted, so H-01 "Back to the table" (which unmounts the table) resets none of
//          them, and lines that came while I was on H-01 count as unread when I return (lead R2-L19). The table's
//          hooks start from these and write them back; they are plain values, not a store (nothing else reads them).
// One memory per client (WeakMap: it goes when the client goes). Pins are taken in the client's own subscription, so
// every snapshot is seen — including two envelopes applied before React renders once (a bot's last line, then the
// view where its seat is empty) and everything that arrives while no table screen is mounted.
// TableSessionProvider.begin starts the memory with the room; any screen that renders a client first starts it then.
import type { BotInfo } from '@checky/engine/protocol';
import type { ClientNotice, ClientSnapshot, TableClient } from '@/session';
import { CHAT_NOTICE_CODES } from '../room/notice-lines';

export interface ChatPins {
  /** Notice key (chatNotices) -> the seat's name when the notice arrived. */
  readonly names: ReadonlyMap<string, string>;
  /** Bot line id -> the seat's bot when the line arrived (null: no bot sat there then — drawn as a house bot). */
  readonly bots: ReadonlyMap<string, BotInfo | null>;
}

export const NO_PINS: ChatPins = { names: new Map(), bots: new Map() };

/**
 * The notices that read as chat lines, each with a key that stays the same while session's window (last 20) moves:
 * time + code + how many identical (time, code) notices came before it. A key must not depend on the position, or
 * every line would remount (and be read again as an addition) each time the window moves.
 */
export function chatNotices(notices: readonly ClientNotice[]): { key: string; notice: ClientNotice }[] {
  const seen = new Map<string, number>();
  return notices.flatMap((notice) => {
    if (!(CHAT_NOTICE_CODES as readonly string[]).includes(notice.code)) return [];
    const base = `n${notice.atMs}:${notice.code}`;
    const nth = seen.get(base) ?? 0;
    seen.set(base, nth + 1);
    return [{ key: `${base}:${nth}`, notice }];
  });
}

/**
 * The pins after `snap`. A pinned entry keeps its value and is never read again (another bot may sit in that seat
 * later); a new entry reads the seat now — a name only once the seat has one (an "add" notice can come before the view
 * that seats the bot), a bot only once there is a view at all. Entries that left session's windows are dropped, so
 * the maps never outgrow 100 lines + 20 notices. Returns `prev` itself when nothing changed (a stable memo input).
 */
export function pinChat(prev: ChatPins, snap: ClientSnapshot): ChatPins {
  const view = snap.view;
  const occupant = (seat: unknown) => (typeof seat === 'number' ? view?.seats.find((s) => s.seat === seat)?.occupant : undefined);
  const names = new Map<string, string>();
  for (const { key, notice } of chatNotices(snap.notices)) {
    const name = prev.names.get(key) ?? occupant(notice.p.seat)?.name;
    if (name !== undefined) names.set(key, name);
  }
  const bots = new Map<string, BotInfo | null>();
  for (const line of snap.chat) {
    if (line.kind !== 'bot') continue;
    const pinned = prev.bots.get(line.id);
    if (pinned !== undefined) bots.set(line.id, pinned);
    else if (view !== null) bots.set(line.id, occupant(line.seat)?.bot ?? null);
  }
  // Values never change once set, so "same keys" is "same pins".
  const same = (a: ReadonlyMap<string, unknown>, b: ReadonlyMap<string, unknown>) => a.size === b.size && [...b.keys()].every((k) => a.has(k));
  return same(prev.names, names) && same(prev.bots, bots) ? prev : { names, bots };
}

export interface ChatDraft {
  text: string;
  /** E-CHAT-BLOCKED came back: the input stays away (ChatComposer). */
  blocked: boolean;
}

/** The composer's lasting state as a tiny external store: typing re-renders the composer only, not the table. */
export interface DraftStore {
  get(): ChatDraft;
  set(next: ChatDraft): void;
  subscribe(listener: () => void): () => void;
}

export function createDraftStore(): DraftStore {
  let draft: ChatDraft = { text: '', blocked: false };
  const listeners = new Set<() => void>();
  return {
    get: () => draft,
    set(next) {
      if (next.text === draft.text && next.blocked === draft.blocked) return;
      draft = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface ChatMarks {
  /** Seats whose chat I folded ("Mute chat" — my screen only, US25 AC3). */
  muted: ReadonlySet<number>;
  /** "Mute all bots" (TableMenu You — my screen only). */
  botsMuted: boolean;
  /** Other people's lines since the chat sheet was last open, and the id of the last line counted (null: none yet). */
  unread: number;
  seenLine: string | null;
}

export interface ChatMemory {
  /** Replaced (never mutated) when a pin is added or dropped. */
  readonly pins: ChatPins;
  readonly draft: DraftStore;
  readonly marks: ChatMarks;
}

const memories = new WeakMap<TableClient, ChatMemory>();

/**
 * The client's chat memory, made on first use. Idempotent per client, so calling it while rendering is safe: a
 * render React throws away still leaves exactly one memory and one subscription for that client.
 */
export function chatMemory(client: TableClient): ChatMemory {
  const known = memories.get(client);
  if (known !== undefined) return known;
  const first = client.getSnapshot();
  // Lines already there when the room begins are not unread (as for a table opened on them).
  const marks: ChatMarks = { muted: new Set(), botsMuted: false, unread: 0, seenLine: first.chat.at(-1)?.id ?? null };
  const memory = { pins: pinChat(NO_PINS, first), draft: createDraftStore(), marks };
  memories.set(client, memory);
  // Never unsubscribed: the memory lives exactly as long as the client, and a disposed client emits nothing more.
  client.subscribe(() => {
    memory.pins = pinChat(memory.pins, client.getSnapshot());
  });
  return memory;
}
