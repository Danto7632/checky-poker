// What the LLM-bot story adds to a table (story 3-3), so TableScreen stays an assembler (design-handoff 4.1). Given
// the one snapshot TableScreen subscribes to, it returns:
//   speech    bot seat -> its current speech bubble text (useBotSpeech; none while "Mute all bots" is on)
//   muted     "Mute all bots" (TableMenu You — my screen only, not stored: bubbles and bot chat lines hidden); in a
//             friend room it starts from and is written back to the client's chat memory, so H-01 does not reset it
//   leaving   bot seats whose removal waits for the hand's end ("Leaves after this hand", from N-BOT-NEXT-HAND remove)
//   banners   CallCapNotice for the decider's owner (friend-room host, practice player) when an AI bot is seated
//   usage     UsageMeter for the menu, same condition
//   layers    AddBotSheet and the K-01 sheet (KeysSheet) over the table — never a route change
//   commands  the host's AI-bot item, Remove bot, Change model or style / Change style, Open AI keys
// A guest gets none of the owner pieces (no decider, no BYOK API — ADR-0009: participants learn only that a bot is
// AI and its model label).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BotSpec, PlayerView, SeatIndex } from '@checky/engine/protocol';
import { debugLog } from '@/config';
import type { BotDecider, ClientSnapshot, HostTableClient } from '@/session';
import type { ChatMemory } from '../chat/chat-memory';
import type { AiApi } from '../game-services';
import { KeysSheet } from '../settings/KeysSection';
import { UsageMeter } from '../settings/UsageMeter';
import { AddBotSheet, type AddBotMode } from './AddBotSheet';
import { CallCapNotice } from './CallCapNotice';
import { keyedProviders } from './provider';
import { useBotSpeech } from './useBotSpeech';

/** The table owner's LLM pieces: the room's decider and the BYOK API (both null for a guest). */
export interface TableBots {
  decider: BotDecider | null;
  ai: AiApi | null;
}

export interface BotTable {
  speech: ReadonlyMap<number, string>;
  muted: boolean;
  setMuted(on: boolean): void;
  leaving: ReadonlySet<number>;
  banners: ReactNode;
  usage: ReactNode;
  layers: ReactNode;
  /** null = no BYOK API on this table (guest, practice, or not loaded): the AI item is not offered. */
  aiItem: { hasKey: boolean } | null;
  addAiBot(seat: SeatIndex | null): void;
  removeBot(seat: SeatIndex): void;
  editBot(seat: SeatIndex): void;
}

const NONE: ReadonlySet<number> = new Set();
const noticeKey = (n: ClientSnapshot['notices'][number]) => `${n.code}@${n.atMs}`;

/** Bot seats with an N-BOT-NEXT-HAND remove that arrived during the hand now being played. */
function useLeaving(snap: ClientSnapshot, view: PlayerView | null): ReadonlySet<number> {
  const handOf = useRef(new Map<string, string | null>());
  const handId = view?.hand?.handId ?? null;
  const playing = view !== null && (view.room.phase === 'IN_HAND' || view.room.phase === 'CLOSING_AFTER_HAND');
  return useMemo(() => {
    const out = new Set<number>();
    for (const n of snap.notices) {
      if (n.code !== 'N-BOT-NEXT-HAND' || n.p.change !== 'remove' || typeof n.p.seat !== 'number') continue;
      const k = noticeKey(n);
      // The hand it arrived in is pinned on first sight (render-time, idempotent).
      if (!handOf.current.has(k)) handOf.current.set(k, handId);
      const seat = n.p.seat;
      const bot = view?.seats.find((s) => s.seat === seat)?.occupant?.kind === 'bot';
      if (playing && bot && handOf.current.get(k) === handId) out.add(seat);
    }
    return out.size === 0 ? NONE : out;
  }, [snap.notices, view, handId, playing]);
}

export function useBotTable(snap: ClientSnapshot, host: HostTableClient | null, owner: boolean, bots: TableBots | undefined, memory: ChatMemory | null = null): BotTable {
  const view = snap.view;
  const ai = bots?.ai ?? null;
  const decider = owner ? (bots?.decider ?? null) : null;
  const [muted, setMuted] = useState(() => memory?.marks.botsMuted ?? false);
  useEffect(() => {
    if (memory !== null) memory.marks.botsMuted = muted;
  }, [memory, muted]);
  const [sheet, setSheet] = useState<AddBotMode | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  // An AI bot was asked for without a key: once a key is saved, AddBotSheet opens for that seat (C-AC3).
  const pendingSeat = useRef<SeatIndex | null | undefined>(undefined);
  // Whether a usable key is saved — keyedProviders, the rule AddBotSheet lists its providers by, so the item never
  // promises a provider the sheet then lacks (a Local entry left by a flag-on build is no key with the flag off: MS-R2
  // run 2 D-5). Read again only when the BYOK API arrives or changes, or when the key sheet closes or saves (the
  // places a key changes from this screen) — not on every snapshot render, since keys.list() reads Web Storage (R2
  // review m-8). Bound to `ai` and not read once on mount: /host draws the table before its game services resolve
  // (useGameServices starts 'loading', so `ai` is null on the first render), and a mount-time read kept a host with a
  // saved key on "Add an AI key first" (R2 re-review N-1, lead R2-L3). addAiBot applies the rule again when picked, so
  // a key saved in another tab is still found then.
  const [keysVersion, setKeysVersion] = useState(0);
  // keysVersion is a deliberate re-read trigger, not a value the memo reads.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hasKey = useMemo(() => ai !== null && keyedProviders(ai).length > 0, [ai, keysVersion]);
  const readKeys = () => setKeysVersion((v) => v + 1);
  const speech = useBotSpeech(snap.chat, view, muted);
  const leaving = useLeaving(snap, view);

  // Stable while nothing changed: it goes into TableActions, whose identity re-renders every seat.
  const aiItem = useMemo(() => (host !== null && ai !== null ? { hasKey } : null), [host, ai, hasKey]);
  const addAiBot = useCallback(
    (seat: SeatIndex | null) => {
      if (ai === null) return;
      if (keyedProviders(ai).length === 0) {
        pendingSeat.current = seat;
        setKeysOpen(true);
        return;
      }
      setSheet({ kind: 'add', seat });
    },
    [ai],
  );
  const removeBot = useCallback(
    (seat: SeatIndex) => {
      void host?.removeBot(seat).then((ack) => {
        if (!ack.ok) debugLog(ack.code, { seat });
      });
    },
    [host],
  );
  const editBot = useCallback(
    (seat: SeatIndex) => {
      const bot = view?.seats.find((s) => s.seat === seat)?.occupant?.bot ?? null;
      if (bot !== null) setSheet(bot.engine === 'llm' ? { kind: 'update', seat, current: bot } : { kind: 'style', seat, current: bot });
    },
    [view],
  );
  const submit = useCallback(
    (seat: SeatIndex | null, spec: BotSpec) => {
      if (host === null) return Promise.resolve({ ok: false as const, code: 'E-ROOM-BAD-TRANSITION' as const });
      return sheet?.kind === 'add' || seat === null ? host.addBot(seat, spec) : host.updateBot(seat, spec);
    },
    [host, sheet],
  );

  const hasLlm = view?.seats.some((s) => s.occupant?.bot?.engine === 'llm') ?? false;
  const showOwner = decider !== null && view !== null && hasLlm;
  const onSaved = () => {
    setKeysOpen(false);
    readKeys();
    if (pendingSeat.current !== undefined) {
      const seat = pendingSeat.current;
      pendingSeat.current = undefined;
      setSheet({ kind: 'add', seat });
    }
  };

  return {
    speech,
    muted,
    setMuted,
    leaving,
    banners: showOwner ? <CallCapNotice decider={decider} notices={snap.notices} view={view} onOpenKeys={() => setKeysOpen(true)} /> : null,
    usage: showOwner ? <UsageMeter decider={decider} /> : null,
    layers:
      host === null && !owner ? null : (
        <>
          {sheet !== null ? (
            <AddBotSheet
              open
              onOpenChange={(o) => !o && setSheet(null)}
              mode={sheet}
              ai={ai}
              onSubmit={submit}
              onNeedKey={() => {
                pendingSeat.current = sheet.seat;
                setSheet(null);
                setKeysOpen(true);
              }}
            />
          ) : null}
          <KeysSheet
            open={keysOpen}
            onOpenChange={(o) => {
              setKeysOpen(o);
              if (!o) {
                pendingSeat.current = undefined;
                readKeys();
              }
            }}
            ai={ai}
            onSaved={onSaved}
          />
        </>
      ),
    aiItem,
    addAiBot,
    removeBot,
    editBot,
  };
}
