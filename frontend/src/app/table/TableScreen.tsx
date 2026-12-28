// TableScreen (T-01, T-02 result, T-05 menu, T-06 refill; friend room R-02 / R-06 / T-03 / T-04) — assembly only
// (design-handoff 4.1). One subscription (useTableClient); children get props; commands go through
// TableActionsContext. States: view === null -> 300 ms nothing, then skeletons · alert (E-ENG-INVARIANT) ->
// AlertScreen · else the table (worker crash: PracticeScreen / HostScreen).
// W5 R0-2 (R0-L19): the felt holds seats + FeltCentre (pot on the board) only; whatever can be pressed next lives in
// the bottom slot (BottomSlot), my area row keeps hole cards, live odds and the hand result.
// Practice when `room` is absent (the client is a PracticeTableClient); a friend room passes `room` and
// room/useFriendTable adds its pieces. Live odds: practice = the player's toggle, friend room = the room setting
// (each device computes only its own, SS21 — off by default, DV27).
// LLM bots (story 3-3): `bots` (the room's decider + the BYOK API, for the host and the practice player; a guest has
// none) feeds bots/useBotTable — speech bubbles, Mute all bots, the AI bot sheets, usage and cap banners — and
// reveal/useTableReveal places the hand-end RevealPanel: the >= 1024 side panel's Bot thoughts tab, or the < 1024
// sheet that also takes the hand result and the slot's next step. Its "Share this hand" (story 4-3) is
// share/ShareFromResult: offered for hands this device recorded, and the SH-01 it opens closes with the next hand.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { defaults, flags } from '@/config';
import type { DevTap, PracticeTableClient, TableClient } from '@/session';
import { useToggleMute } from '../audio/SoundButton';
import { playEffect } from '../audio/sounds';
import { useBotTable, type TableBots } from '../bots/useBotTable';
import { chatMemory } from '../chat/chat-memory';
import { useI18n } from '../i18n/useT';
import { useTableReveal } from '../reveal/useTableReveal';
import { useFriendTable, type FriendRoom } from '../room/useFriendTable';
import { useResultShare } from '../share/ShareFromResult';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/Dialog';
import { ActionBar } from './ActionBar';
import { AlertScreen } from './AlertScreen';
import { BottomSlot } from './BottomSlot';
import { useToggleChipUnit } from './chips';
import { DevPanel } from './DevPanel';
import { Felt } from './Felt';
import { FeltCentre, winOfView } from './FeltCentre';
import { formatChips, inLiveHand, mustRefill, pauseState, potTotal, seatTurnClock } from './format';
import { HoleCards } from './HoleCards';
import { LiveOdds, type ComputeMetrics } from './LiveOdds';
import { PreActionToggle, usePreAction } from './PreActionToggle';
import { SeatRing } from './SeatRing';
import { TableContexts, type TableActions } from './TableActionsContext';
import { TableAnnouncer } from './TableAnnouncer';
import { TableHud } from './TableHud';
import { TableLayout } from './TableLayout';
import { TableLoading } from './TableLoading';
import { TableMenu } from './TableMenu';
import { TableMotion } from './TableMotion';
import { ReactionBubbles, ReactionPicker, ShowCardsButton, TournamentOut, TournamentRanking, TournamentStrip } from './TableModes';
import { useActionShortcuts } from './useShortcuts';
import { useFlat } from './useFlat';
import { useTableClient } from './useTableClient';
import { useTimeoutToast } from './useTimeoutToast';
import { useTurnAlert, useWakeLock } from './usePlayComfort';
import { BigScreen } from '../room/BigScreen';
import { showToast } from '../ui/Toast';

interface Common {
  computeMetrics: ComputeMetrics | undefined;
  liveOdds: boolean;
  onLiveOdds: (on: boolean) => void;
  /** Leave + dispose + go home (owned by the route screen). */
  onLeave: () => void;
  /** Practice: a new table with the same settings. */
  onRestart: () => void;
  /** Dev server / E2E builds: this client's session dev tap. */
  devTap?: (() => DevTap | null) | undefined;
  /** The room's decider and the BYOK API (host, practice); absent for a guest. */
  bots?: TableBots | undefined;
  /**
   * A modal question from the route screen is over the table (JoinScreen's leave.* for another room): the table's own
   * sheets and dialogs close, so one modal shows at a time (w5-r2-design-pre 4.2). A seat popover closes by itself
   * when that dialog takes focus.
   */
  covered?: boolean | undefined;
}
export type TableScreenProps = Common & ({ client: PracticeTableClient; room?: undefined } | { client: TableClient; room: FriendRoom });

const DEV = import.meta.env.DEV || flags.E2E;

/** Friend-room banners first (connection, room state), then the owner's AI bill banners (CallCapNotice). */
function TableBanners({ friend, bots }: { friend: ReactNode; bots: ReactNode }) {
  if (friend === null && bots === null) return null;
  return (
    <div className="flex flex-col">
      {friend}
      {bots !== null ? <div className="mx-auto flex w-full max-w-table flex-col gap-2 px-2 pt-2 md:px-4">{bots}</div> : null}
    </div>
  );
}

export function TableScreen(props: TableScreenProps) {
  const { client, computeMetrics, liveOdds, onLiveOdds, onLeave, onRestart, devTap, bots, covered = false } = props;
  const room = props.room ?? null;
  // Who controls the pause: practice (the player) or the friend-room host; a guest controls nothing.
  const controller = props.room === undefined ? props.client : props.room.host;
  const { t, lang } = useI18n();
  const snap = useTableClient(client);
  const view = snap.view;
  const botTable = useBotTable(snap, room?.host ?? null, room === null || room.role === 'host', bots, room === null ? null : chatMemory(client));
  const friend = useFriendTable(client, snap, room, onLeave, botTable.muted);
  const share = useResultShare(view, 'table');
  const reveal = useTableReveal(view, room === null ? null : friend.side, share, friend.hud?.chat.unread);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  // Layout C (a phone held sideways): my area has room for one line, so the hand result stands in the slot's column.
  const flat = useFlat();
  const { closeOverlays } = friend;
  useEffect(() => {
    if (!covered) return;
    setMenuOpen(false);
    setLeaveOpen(false);
    closeOverlays();
  }, [covered, closeOverlays]);

  const actions = useMemo<TableActions>(
    () => ({
      role: room === null ? 'practice' : room.role,
      host: room?.host ?? null,
      act: (a) => client.act(a),
      sit: (m) => client.sit(m),
      refill: () => client.refill(),
      pause: () => controller?.pause(),
      resume: () => controller?.resume(),
      setOption: (o) => controller?.setOption(o),
      requestLeave: () => (room?.role === 'host' ? room.onCloseRoom() : inLiveHand(client.getSnapshot().view) ? setLeaveOpen(true) : onLeave()),
      closeRoom: () => room?.onCloseRoom(),
      addHouseBot: friend.addHouseBot,
      toggleMute: friend.toggleMute,
      askKick: friend.askKick,
      addAiBot: botTable.addAiBot,
      removeBot: botTable.removeBot,
      editBot: botTable.editBot,
      aiItem: botTable.aiItem,
      dealNow: controller ? () => controller.dealNow() : undefined,
      ...(room !== null ? { sitAt: friend.sitAt, standUp: friend.standUp, bigScreen: friend.bigScreen } : {}),
    }),
    [client, controller, room, onLeave, friend.sitAt, friend.standUp, friend.bigScreen, friend.addHouseBot, friend.toggleMute, friend.askKick, botTable.addAiBot, botTable.removeBot, botTable.editBot, botTable.aiItem],
  );

  const hand = view?.hand ?? null;
  const legal = view?.me.legal ?? null;
  const seat = view?.me.seat ?? 0;
  const turnKey = hand ? `${hand.handId}:${hand.turnSeq}` : 'none';
  const toggleUnit = useToggleChipUnit();
  const toggleMute = useToggleMute();
  const actPre = useCallback((a: Parameters<TableActions['act']>[0]) => void client.act(a), [client]);
  useTimeoutToast(view);
  // Play comfort 7: what a call costs me while I wait (capped by my stack) drives the Check / Call N pre-actions.
  const waitMe = view?.seats.find((s) => s.occupant?.isMe)?.occupant ?? null;
  const waitToCall = Math.max(0, Math.min((hand?.currentBet ?? 0) - (waitMe?.inHand?.bet ?? 0), waitMe?.stack ?? 0));
  const [preChoice, setPreChoice] = usePreAction({ handId: hand?.handId ?? '', legal, turnKey, seat, toCall: waitToCall, onAct: actPre });
  useTurnAlert(legal !== null, turnKey);
  useWakeLock(view !== null && (view.room.phase === 'IN_HAND' || view.room.phase === 'BETWEEN_HANDS'));
  useActionShortcuts(view !== null, {
    unit: toggleUnit,
    mute: toggleMute,
    thoughts: reveal.toggle,
    pause: () => {
      if (room !== null || view === null || mustRefill(view)) return; // practice only (the host has no pause key); refill first (R0-L3)
      if (pauseState(view.room.paused, view.room.phase) === 'running') actions.pause();
      else actions.resume(); // pending -> keep playing (cancel), paused -> resume
    },
  });

  if (snap.alert !== null) {
    const exits = room?.role === 'host' ? { kind: 'host' as const, onCloseRoom: room.onCloseRoom } : { kind: 'practice' as const, onRestart, onLeave };
    return <AlertScreen code={snap.alert.code} onResume={actions.resume} exits={exits} />;
  }
  if (view === null) return <TableLoading />;

  const mySeatView = view.seats.find((s) => s.occupant?.isMe);
  const me = mySeatView?.occupant ?? null;
  const myTurnClock = mySeatView ? seatTurnClock(mySeatView, hand, view.room.settings, defaults) : null;
  const pot = potTotal(hand, view.seats);
  const inHandNotMyTurn = legal === null && inLiveHand(view) && me?.inHand?.allIn !== true;
  // Practice: the player's toggle; friend room: the host's room setting (SS21 — each player sees only their own).
  const oddsOn = room === null ? liveOdds : view.room.settings.liveEquity;
  const waitingNext = room !== null && view.me.status === 'WAITING_NEXT';
  const startRoom = room === null || room.host === null ? null : () => void room.host?.start().then((ack) => (ack.ok ? undefined : showToast(t('invite.start.disabled'))));
  // ux37 big screen: a watcher's TV view (room/BigScreen) — no hole cards, no action area, the same menu to leave it.
  // No "Sit here" on it: people sit down on their own phones.
  if (room !== null && friend.bigScreen.on && view.me.seat === null) {
    return (
      <TableContexts actions={{ ...actions, sitAt: undefined }} bigBlind={view.room.settings.bb}>
        <BigScreen
          view={view}
          invite={friend.invite}
          onOpenMenu={() => setMenuOpen(true)}
          start={startRoom}
          layers={
            <>
              <TableMenu open={menuOpen} onOpenChange={setMenuOpen} view={view} liveOdds={liveOdds} onLiveOdds={onLiveOdds} invite={friend.invite} onHelp={friend.onHelp} />
              <TournamentRanking view={view} onAgain={startRoom} />
              {friend.layers}
            </>
          }
        />
      </TableContexts>
    );
  }

  return (
    <TableContexts actions={actions} bigBlind={view.room.settings.bb}>
      <TableLayout
        seatCards={view.seats.some((s) => (s.occupant?.inHand?.cards ?? null) !== null)}
        seatCount={view.seats.length}
        hud={<TableHud view={view} onOpenMenu={() => setMenuOpen(true)} friend={friend.hud} />}
        banners={
          <>
            {room !== null ? <TournamentStrip view={view} /> : null}
            <TableBanners friend={friend.banners} bots={botTable.banners} />
          </>
        }
        overlay={friend.overlay}
        side={reveal.side}
        sideOpen={reveal.sideOpen}
        dock={reveal.dock !== null}
        felt={
          <Felt>
            <SeatRing view={view} phase={view.room.phase} muted={friend.muted} bots={botTable} />
            <FeltCentre view={view} />
            <TableMotion view={view} opening={room === null} onEffect={playEffect} />
          </Felt>
        }
        heroCards={view.me.holeCards ? <HoleCards cards={view.me.holeCards} winning={winOfView(view)?.cards ?? null} /> : null}
        heroInfo={
          <>
            <LiveOdds view={view} compute={computeMetrics} enabled={oddsOn} />
            {flat ? null : reveal.heroResult}
            {reveal.reopen}
            {room !== null ? (
              <div className="flex flex-wrap items-center gap-3">
                <TournamentOut view={view} />
                <ShowCardsButton view={view} onShow={() => client.showCards()} />
                <ReactionPicker onReact={(code) => client.react(code)} />
              </div>
            ) : null}
            {room !== null && view.me.status === 'WAITING_BB' ? (
              <p className="text-body text-muted-foreground" data-testid="T-01.waitingBb">
                {t('seat.waitingBB')}
              </p>
            ) : null}
            {waitingNext ? (
              <div className="flex items-center gap-3" data-testid="T-01.waitingNext">
                <p className="text-body text-muted-foreground">{t('table.waitingNext')}</p>
                {/* ux37: Cancel goes back to watching (standUp), it no longer leaves the room. */}
                <Button size="sm" onClick={friend.standUp} data-testid="T-01.cancelWait">
                  {t('table.cancelWait')}
                </Button>
              </div>
            ) : null}
          </>
        }
        actionBar={
          <BottomSlot
            view={view}
            notices={snap.notices}
            disabled={snap.conn.reconnecting}
            nextTarget={reveal.slotTarget}
            aside={
              flat ? (
                <>
                  {friend.aside}
                  {reveal.heroResult}
                </>
              ) : null
            }
            act={legal !== null && me !== null ? <ActionBar legal={legal} seat={seat} pot={pot} myBet={me.inHand?.bet ?? 0} bb={view.room.settings.bb} turn={myTurnClock} turnKey={turnKey} onAct={actions.act} /> : null}
            pre={inHandNotMyTurn ? <PreActionToggle choice={preChoice} toCall={waitToCall} onChange={setPreChoice} /> : null}
            skip={
              room === null && me?.inHand?.folded === true && view.room.phase === 'IN_HAND' && hand !== null && hand.street !== 'COMPLETE' && hand.street !== 'VOIDED' ? (
                <Button onClick={() => props.room === undefined && props.client.fastForward()} data-testid="T-01.fastForward">
                  {t('comfort.skip')}
                </Button>
              ) : null
            }
          />
        }
      />
      <TableMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        view={view}
        liveOdds={liveOdds}
        onLiveOdds={onLiveOdds}
        invite={friend.invite}
        onHelp={friend.onHelp}
        dev={DEV && devTap !== undefined ? <DevPanel tap={devTap} /> : null}
        botsMuted={botTable.muted}
        onBotsMuted={botTable.setMuted}
        usage={botTable.usage}
      />
      {reveal.dock}
      {share.layer}
      {friend.layers}
      {botTable.layers}
      {room !== null ? <TournamentRanking view={view} onAgain={startRoom} /> : null}
      {room !== null ? <ReactionBubbles lines={snap.reactions ?? []} /> : null}
      <TableAnnouncer view={view} myTurn={legal !== null ? myTurnClock : null} />
      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title={t('leave.title')}
        body={
          <>
            <p>{t('leave.body', { chips: formatChips(view.room.settings.startStack, lang) })}</p>
            {me?.inHand?.allIn ? <p className="mt-2">{t('leave.allIn')}</p> : null}
          </>
        }
        safeLabel={t('leave.stay')}
        confirmLabel={t('leave.cta')}
        onConfirm={onLeave}
        testId="T-01.leaveDialog"
      />
    </TableContexts>
  );
}
