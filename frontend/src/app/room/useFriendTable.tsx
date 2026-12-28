// What a friend room adds to the table (TableScreen stays an assembler — design-handoff 4.1). Given the one snapshot
// TableScreen subscribes to, it returns the pieces TableScreen places, or nothing for practice:
//   hud       room chip code, connection dot, the < 1024 chat button with its unread count
//   banners   room/FriendBanners
//   overlay   phase OPENING or WAITING: the host's R-02 InviteCard / a guest's "Waiting for the host to start"
//   side      ChatPanel for the >= 1024 side panel
//   layers    the < 1024 chat sheet, the Help sheet, the kick alertdialog, R-06 (guest, conn.stage host_lost)
// Both chat panels read the client's chat memory (chat/chat-memory): the names and bots pinned when each entry
// arrived and the composer draft, so neither is lost when a panel unmounts (sheet closed, route left). The seat mutes
// and the unread count start from that memory's marks and are written back, so H-01 does not reset them (R2-L19).
//   muted     the seats whose chat I folded (my screen only — US25 AC3)
//   commands  addHouseBot, toggleMute, askKick for TableActions
//   invite    the one InviteInfo the HUD chip, the card and TableMenu's Copy invite link all read
// Toasts: room/useFriendToasts. R-02 opening (conn opening_room): the host client has its code from the start (I-04 as
// corrected in backend §15.0), and its first view is OPENING; the room cannot be found until the relays have registered
// it, so ui-spec-entry R-02's loading row is what shows: the card keeps its "Opening…" skeleton, the HUD chip reads
// "—" and the menu draws no Copy invite link. `invite` is null for all three until then (lead R1-L12), so no place
// offers a link the others still withhold.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlayerView, SeatIndex } from '@checky/engine/protocol';
import type { ClientSnapshot, HostTableClient, InviteInfo, TableClient } from '@/session';
import { houseBotSpec } from '../bots/AddSeatMenu';
import { houseName } from '../bots/house-names';
import { chatMemory, NO_PINS } from '../chat/chat-memory';
import { ChatPanel } from '../chat/ChatPanel';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { HelpSection, type HelpTopic } from '../settings/HelpSection';
import type { HudConnection, HudFriend } from '../table/TableHud';
import { useFlat } from '../table/useFlat';
import { watchCardsKey } from '../table/WatchersChip';
import { ConfirmDialog } from '../ui/Dialog';
import { Sheet } from '../ui/Sheet';
import { showToast } from '../ui/Toast';
import { useMinWidth } from '../ui/useMinWidth';
import { FriendBanners } from './FriendBanners';
import { HostLostOverlay } from './HostLostOverlay';
import { InviteCard } from './InviteCard';
import { useSeatChoice } from './SeatChoice';
import { useFriendToasts } from './useFriendToasts';

export interface FriendRoom {
  role: 'host' | 'guest';
  /** The host's commands (the same object as the table client); null for a guest. */
  host: HostTableClient | null;
  /** Host: open R-08. */
  onCloseRoom: () => void;
  /** Guest waiting for the next hand: cancelWait + dispose + home. */
  onCancelWait: () => void;
}

export interface FriendTable {
  hud: HudFriend | null;
  /** The invite to share; null in practice and while the host's room opens (conn opening_room). */
  invite: InviteInfo | null;
  banners: ReactNode;
  overlay: ReactNode;
  /** Layout C (a phone held sideways): what stands in the column beside the felt instead — the host's invite card,
   *  "You're watching". Null everywhere else. */
  aside: ReactNode;
  side: ReactNode;
  layers: ReactNode;
  muted: ReadonlySet<number> | null;
  onHelp: ((topic: 'fair' | 'connect') => void) | undefined;
  /** Close the chat sheet, Help and the kick question (a modal from the route screen is about to cover the table). */
  closeOverlays(): void;
  addHouseBot(seat: SeatIndex | null): void;
  toggleMute(seat: SeatIndex): void;
  askKick(seat: SeatIndex): void;
  /** ux37: watching -> this empty seat (SeatChoice); seated -> watching; the big screen view (session only). */
  sitAt(seat: SeatIndex): void;
  standUp(): void;
  bigScreen: { on: boolean; toggle: () => void };
}

const BIG_KEY = 'checky.bigScreen';
function readBig(): boolean {
  try {
    return sessionStorage.getItem(BIG_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * The HUD connection dot (w5-r2-design-pre section 5, O-R1-13): green only while this device's link is really up.
 * host_lost counts as reconnecting — the guest's beat is already trying to get back; the host isolated
 * (selfOnline false) too; the host's room still opening reads "Opening…".
 */
export function hudConnection(snap: ClientSnapshot, role: 'host' | 'guest'): HudConnection {
  if (snap.conn.stage === 'opening_room') return 'opening';
  if (snap.conn.reconnecting || snap.conn.stage === 'host_lost') return 'reconnecting';
  if (role === 'host' && snap.host !== null && !snap.host.selfOnline) return 'reconnecting';
  return 'connected';
}

/**
 * Two seats with chips, playing (display rule for Start; the reducer decides — E-ROOM-START-MIN-PLAYERS). After a
 * tournament Start is "play again": the engine gives those who are out their seats back first.
 */
export function canStart(view: PlayerView): boolean {
  if (view.room.tournament?.finished === true) return true;
  return view.seats.filter((s) => s.occupant !== null && s.occupant.stack > 0 && s.occupant.status === 'ACTIVE').length >= 2;
}

const NONE: ReadonlySet<number> = new Set();

export function useFriendTable(client: TableClient, snap: ClientSnapshot, room: FriendRoom | null, onLeave: () => void, botsMuted = false): FriendTable {
  const { t } = useI18n();
  const view = snap.view;
  // Practice has no chat UI, so only a friend room's client gets a memory (TableSessionProvider.begin already made it).
  const memory = room === null ? null : chatMemory(client);
  const pins = memory?.pins ?? NO_PINS;
  const [muted, setMuted] = useState<ReadonlySet<number>>(() => memory?.marks.muted ?? NONE);
  const [kick, setKick] = useState<SeatIndex | null>(null);
  const [help, setHelp] = useState<HelpTopic | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(() => memory?.marks.unread ?? 0);
  const seenLines = useRef(memory !== null ? memory.marks.seenLine : (snap.chat.at(-1)?.id ?? null));
  useFriendToasts(snap, room?.role ?? 'guest', room === null ? () => undefined : showToast);
  const seatChoice = useSeatChoice(client, view);
  const flat = useFlat();
  const [big, setBig] = useState(readBig);
  const bigScreen = useMemo(
    () => ({
      on: big,
      toggle: () =>
        setBig((b) => {
          try {
            sessionStorage.setItem(BIG_KEY, b ? '0' : '1');
          } catch {
            // Private mode without storage: the toggle still works for this page.
          }
          return !b;
        }),
    }),
    [big],
  );
  useEffect(() => {
    if (memory === null) return;
    memory.marks.muted = muted;
    memory.marks.unread = unread;
  }, [memory, muted, unread]);

  // Unread = other people's lines while the chat was out of reach: its sheet closed below 1024, the side panel folded
  // from there up. (An unfolded panel counts as read even while its Bot thoughts tab is in front.)
  const wide = useMinWidth(1024);
  const { thoughtsOpen } = usePreferences().prefs;
  const chatShown = chatOpen || (wide && thoughtsOpen);
  useEffect(() => {
    if (chatShown) setUnread(0);
  }, [chatShown]);
  useEffect(() => {
    const last = snap.chat[snap.chat.length - 1];
    if (last === undefined || last.id === seenLines.current) return;
    const from = snap.chat.findIndex((l) => l.id === seenLines.current) + 1;
    seenLines.current = last.id;
    if (memory !== null) memory.marks.seenLine = last.id;
    if (chatShown) return;
    const added = snap.chat.slice(from).filter((l) => l.kind !== 'system' && l.seat !== view?.me.seat).length;
    if (added > 0) setUnread((n) => n + added);
  }, [snap.chat, chatShown, view, memory]);

  const host = room?.host ?? null;
  const addHouseBot = useCallback(
    (seat: SeatIndex | null) => {
      const v = client.getSnapshot().view;
      if (host === null || v === null) return;
      void host.addBot(seat, houseBotSpec(v, (n) => houseName(t, n))).then((ack) => {
        if (!ack.ok && ack.code === 'E-ROOM-SEATS-FULL') showToast(t('err.seatsFull'));
      });
    },
    [client, host, t],
  );
  const toggleMute = useCallback((seat: SeatIndex) => {
    setMuted((m) => {
      const next = new Set(m);
      if (!next.delete(seat)) next.add(seat);
      return next;
    });
  }, []);
  const askKick = useCallback((seat: SeatIndex) => setKick(seat), []);
  const openHelp = useCallback((topic: 'fair' | 'connect') => setHelp(topic), []);
  const closeOverlays = useCallback(() => {
    setChatOpen(false);
    setHelp(null);
    setKick(null);
  }, []);
  useEffect(() => {
    if (help !== null) requestAnimationFrame(() => document.getElementById(`help-${help}`)?.scrollIntoView?.({ block: 'start' }));
  }, [help]);

  return useMemo<FriendTable>(() => {
    if (room === null || view === null || memory === null) {
      return { hud: null, invite: null, banners: null, overlay: null, aside: null, side: null, layers: null, muted: null, onHelp: undefined, closeOverlays, addHouseBot, toggleMute, askKick, sitAt: seatChoice.sitAt, standUp: seatChoice.standUp, bigScreen };
    }
    const paused = snap.conn.stage === 'host_lost';
    const panel = (
      <ChatPanel
        lines={snap.chat}
        notices={snap.notices}
        pins={pins}
        draft={memory.draft}
        roomLang={view.room.lang}
        muted={muted}
        onSend={(text) => client.chat(text)}
        paused={paused}
        botsMuted={botsMuted}
      />
    );
    const invite = snap.conn.stage === 'opening_room' ? null : (snap.host?.invite ?? client.inviteInfo());
    const waiting = view.room.phase === 'WAITING' || view.room.phase === 'OPENING';
    const others = view.seats.some((s) => s.occupant !== null && !s.occupant.isMe && s.occupant.kind === 'human');
    const freeSeat = view.seats.some((s) => s.occupant === null);
    const card =
      waiting && host !== null ? (
        <InviteCard invite={invite} compact={others} canStart={canStart(view)} onStart={() => host.start()} onAddBot={freeSeat ? () => addHouseBot(null) : null} />
      ) : null;
    // Layout C: the host's card stands beside the felt (`aside`), not over it — it would cover every seat there.
    const overlay = !waiting ? null : host !== null ? (
      flat ? null : card
    ) : (
      <p className="rounded-lg bg-raised/92 px-5 py-4 text-body shadow-e2" data-testid="R-02.waitingHost">
        {t('invite.waitingHost')}
      </p>
    );
    const aside =
      flat && (card !== null || seatChoice.line !== null) ? (
        <>
          {seatChoice.line}
          {card}
        </>
      ) : null;
    const kickName = kick === null ? '' : (view.seats.find((s) => s.seat === kick)?.occupant?.name ?? '');
    const lost = snap.conn.stage === 'host_lost' && snap.conn.hostLost !== null ? snap.conn.hostLost : null;
    return {
      hud: {
        code: invite?.display ?? null,
        connection: hudConnection(snap, room.role),
        chat: {
          unread,
          onOpen: () => {
            setChatOpen(true);
            setUnread(0);
          },
        },
        watchers: { list: view.room.watchers ?? [], cards: view.room.settings.spectatorCards ?? 'hidden' },
      },
      invite,
      banners: (
        <>
          {flat ? null : seatChoice.line}
          {/* Layout C has no height for this line: the HUD's watchers chip says it there (WatchersChip). */}
          {watchCardsKey(view.room.settings.spectatorCards ?? 'hidden') !== null ? (
            <p className="px-3 text-small text-muted-foreground flat:hidden" data-testid="T-01.watchCards">
              {t(watchCardsKey(view.room.settings.spectatorCards ?? 'hidden')!)}
            </p>
          ) : null}
          <FriendBanners snap={snap} role={room.role} />
        </>
      ),
      overlay,
      aside,
      side: panel,
      layers: (
        <>
          <Sheet
            open={chatOpen}
            onOpenChange={(o) => {
              setChatOpen(o);
              setUnread(0);
            }}
            title={t('chat.tab')}
            closeLabel={t('common.close')}
            testId="T-03.sheet"
          >
            <div className="flex h-[min(var(--sheet-max-h),45dvh)] flex-col sideways:h-[min(var(--sheet-max-h),72dvh)]">{panel}</div>
          </Sheet>
          <Sheet open={help !== null} onOpenChange={(o) => !o && setHelp(null)} title={t('menu.help')} closeLabel={t('common.close')} testId="S-03.sheet">
            <HelpSection />
          </Sheet>
          <ConfirmDialog
            open={kick !== null}
            onOpenChange={(o) => !o && setKick(null)}
            title={t('kick.title', { name: kickName })}
            body={t('kick.body')}
            safeLabel={t('common.cancel')}
            confirmLabel={t('kick.cta')}
            onConfirm={() => kick !== null && host?.kick(kick)}
            testId="T-01.kickDialog"
          />
          {seatChoice.layers}
          {lost !== null && room.role === 'guest' ? <HostLostOverlay key={lost.deadlineMs} deadlineMs={lost.deadlineMs} onLeave={onLeave} /> : null}
        </>
      ),
      muted,
      onHelp: openHelp,
      closeOverlays,
      addHouseBot,
      toggleMute,
      askKick,
      sitAt: seatChoice.sitAt,
      standUp: seatChoice.standUp,
      bigScreen,
    };
  }, [room, view, snap, client, memory, pins, host, muted, kick, help, chatOpen, unread, t, addHouseBot, toggleMute, askKick, openHelp, closeOverlays, onLeave, botsMuted, seatChoice, bigScreen, flat]);
}
