// A-02 arena spectator view (ui-spec A-02; FS-ARENA-2·3, US47 AC3·AC5·AC6·AC8, SS30, PH-13, MA-R1-06). It reuses the
// table pieces (TableLayout, Felt, SeatRing, FeltCentre, HandResult, TableAnnouncer, CallCapNotice) with what a
// spectator has instead of the player's: no action bar, menu, empty seats or hole cards of my own — SpectatorBar in
// the bottom slot, the "Bots only · every card visible" chip in the HUD, every seat's cards from
// view.arena.bots[].holeCards ONLY (the arena projection), ArenaMiniOdds by each seat and ArenaThoughtFeed (>= 1024 the
// side panel, < 1024 under the felt). A spectator's act/chat are refused by session and never called here.
// States: no view yet -> nothing for 300 ms (TableLoading) · snapshot.alert (E-ENG-INVARIANT) -> AlertScreen arena
// variant (Resume · Stop watching) · E-PROJ-ARENA-DENIED -> ErrorState with "play yourself" and home · paused, pausing,
// paused while away -> SpectatorBar + PausedAwayCard · a seat refilled by the arena -> "Refilled" for 2 s.
// Hidden tab: session pauses the arena itself (W.VISIBILITY); this screen only remembers "hidden while it ran" to pick
// the away wording, sends nothing, and never resumes on its own. The pause key toggles Pause / Resume (not while
// pausing — no cancel, F-JN-02).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { PlayerView, RoomSettings } from '@checky/engine/protocol';
import { defaults } from '@/config';
import type { ArenaTableClient, BotDecider } from '@/session';
import { playEffect } from '../audio/sounds';
import { SoundButton, useToggleMute } from '../audio/SoundButton';
import { CallCapNotice } from '../bots/CallCapNotice';
import { useBotSpeech } from '../bots/useBotSpeech';
import { useI18n } from '../i18n/useT';
import { usePreferences } from '../shell/preferences';
import { AlertScreen } from '../table/AlertScreen';
import { UnitButton, useToggleChipUnit } from '../table/chips';
import { FullscreenButton } from '../table/FullscreenButton';
import { Felt } from '../table/Felt';
import { FeltCentre } from '../table/FeltCentre';
import { pauseState } from '../table/format';
import { HandResult } from '../table/HandResult';
import { SeatRing } from '../table/SeatRing';
import { TableContexts, type TableActions } from '../table/TableActionsContext';
import { TableAnnouncer } from '../table/TableAnnouncer';
import { TableLayout } from '../table/TableLayout';
import { useFlat } from '../table/useFlat';
import { TableLoading } from '../table/TableLoading';
import { TableMotion } from '../table/TableMotion';
import { useActionShortcuts } from '../table/useShortcuts';
import { useTableClient } from '../table/useTableClient';
import { useWakeLock } from '../table/usePlayComfort';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/ErrorState';
import { useMinWidth } from '../ui/useMinWidth';
import { ArenaMiniOdds, FOOT } from './ArenaMiniOdds';
import { useResultShare } from '../share/ShareFromResult';
import { ArenaThoughtFeed, useArenaFeed } from './ArenaThoughtFeed';
import { PausedAwayCard } from './PausedAwayCard';
import { SpectatorBar } from './SpectatorBar';

const REFILLED_MS = 2000;
const noop = () => undefined;
// A spectator controls nothing at the seats: the context only exists because SeatRing reads it (no popovers, no "+").
const SPECTATOR: TableActions = {
  role: 'guest',
  host: null,
  aiItem: null,
  act: () => Promise.resolve({ ok: false, code: 'E-ROOM-BAD-TRANSITION' }),
  sit: noop,
  refill: noop,
  pause: noop,
  resume: noop,
  setOption: noop,
  requestLeave: noop,
  closeRoom: noop,
  addHouseBot: noop,
  toggleMute: noop,
  askKick: noop,
  addAiBot: noop,
  removeBot: noop,
  editBot: noop,
};

/** The arena's settings (A-01 has no fields for them): DV2 blinds, DV3 default depth, live odds and chatter on. */
export function arenaSettings(bots: number): RoomSettings {
  return { seatCount: bots, sb: defaults.DV2.sb, bb: defaults.DV2.bb, startStack: defaults.DV2.bb * defaults.DV3.defaultBb, turnSeconds: 30, liveEquity: true, botChatter: true };
}

/** Seats whose stack came back from 0 because the arena refilled them, not because an all-in won (result.endStacks), for 2 s. */
function useRefilled(view: PlayerView | null): ReadonlySet<number> {
  const prev = useRef(new Map<number, number>());
  const [seats, setSeats] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    if (view === null) return undefined;
    const back: number[] = [];
    for (const s of view.seats) {
      const stack = s.occupant?.stack ?? 0;
      const ended = view.result?.endStacks.find((x) => x.seat === s.seat)?.stack ?? 0;
      if (prev.current.get(s.seat) === 0 && stack > 0 && ended === 0) back.push(s.seat);
      prev.current.set(s.seat, stack);
    }
    if (back.length === 0) return undefined;
    setSeats((cur) => new Set([...cur, ...back]));
    const id = setTimeout(() => setSeats((cur) => new Set([...cur].filter((x) => !back.includes(x)))), REFILLED_MS);
    return () => clearTimeout(id);
  }, [view]);
  return seats;
}

/** "Hidden while it ran": set when the tab hides with play running (or pausing), cleared once play runs again. */
function useAway(view: PlayerView | null): { away: boolean; announce: boolean } {
  const state = view === null ? 'running' : pauseState(view.room.paused, view.room.phase);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [hiddenWhileRunning, setHidden] = useState(false);
  const [announce, setAnnounce] = useState(false);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        if (stateRef.current !== 'paused') setHidden(true);
      } else {
        setAnnounce(true);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    if (state === 'running') {
      setHidden(false);
      setAnnounce(false);
    }
  }, [state]);
  const away = hiddenWhileRunning && state === 'paused';
  return { away, announce: away && announce };
}

export interface ArenaTableProps {
  client: ArenaTableClient;
  decider: BotDecider | null;
  onLeave: () => void;
  onOpenKeys: () => void;
}

export function ArenaTable({ client, decider, onLeave, onOpenKeys }: ArenaTableProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const snap = useTableClient(client);
  const view = snap.view;
  // Play comfort 2: the screen stays on while the bots play.
  useWakeLock(view !== null && (view.room.phase === 'IN_HAND' || view.room.phase === 'BETWEEN_HANDS'));
  const wide = useMinWidth(1024);
  const refilled = useRefilled(view);
  const { away, announce } = useAway(view);
  const speech = useBotSpeech(snap.chat, view, false);
  // Held here, not in the feed: the feed moves between the side panel and the felt column at 1024 (a remount).
  const feedEntries = useArenaFeed(view);
  const share = useResultShare(view, 'arena');
  const toggle = useCallback(() => {
    const v = client.getSnapshot().view;
    if (v === null) return;
    const state = pauseState(v.room.paused, v.room.phase);
    if (state === 'running') client.pause();
    else if (state === 'paused') client.resume();
    // pending: nothing — the arena has no cancel (F-JN-02)
  }, [client]);
  const toggleUnit = useToggleChipUnit();
  const toggleMute = useToggleMute();
  const { prefs, update } = usePreferences();
  const flat = useFlat();
  const feedOpen = prefs.thoughtsOpen;
  const setFeedOpen = (thoughtsOpen: boolean) => update({ thoughtsOpen });
  useActionShortcuts(view !== null, { pause: toggle, unit: toggleUnit, mute: toggleMute, thoughts: () => setFeedOpen(!feedOpen) });
  const foot = useMemo(() => {
    const m = new Map<number, ReactNode>();
    for (const s of view?.seats ?? []) {
      m.set(
        s.seat,
        refilled.has(s.seat) ? (
          <div className={FOOT}>
            <Badge tone="info" caps={false} data-testid={`A-02.refilled${s.seat}`}>
              {t('arena.refilled')}
            </Badge>
          </div>
        ) : view !== null ? (
          <ArenaMiniOdds view={view} seat={s.seat} />
        ) : null,
      );
    }
    return m;
  }, [view, refilled, t]);
  const cards = useCallback((seat: number) => view?.arena?.bots.find((b) => b.seat === seat)?.holeCards ?? null, [view]);

  if (snap.conn.error === 'E-PROJ-ARENA-DENIED') {
    return (
      <main className="min-h-(--app-h) bg-background">
        <ErrorState
          testId="A-02.denied"
          title={t('arena.denied')}
          actions={
            <>
              <Button variant="primary" onClick={() => void navigate('/practice')} data-testid="A-02.playYourself">
                {t('arena.playYourself')}
              </Button>
              <Button variant="ghost" onClick={onLeave} data-testid="A-02.home">
                {t('notFound.cta')}
              </Button>
            </>
          }
        />
      </main>
    );
  }
  if (snap.alert !== null) return <AlertScreen code={snap.alert.code} onResume={() => client.resume()} exits={{ kind: 'arena', onLeave }} />;
  if (view === null) return <TableLoading />;
  const feedShare = share.onShare !== undefined && view.result !== null ? { handId: view.result.handId, onShare: share.onShare, note: share.note } : null;
  const feed = <ArenaThoughtFeed entries={feedEntries} share={feedShare} open={feedOpen} onOpen={setFeedOpen} stacked={!wide} />;
  return (
    <TableContexts actions={SPECTATOR} bigBlind={view.room.settings.bb}>
      <TableLayout
        seatCards
        tallSeats
        seatCount={view.seats.length}
        hud={
          <header className="z-(--z-hud) flex h-12 items-center justify-between gap-2 border-b border-border bg-background px-2 md:h-14 md:px-4 flat:h-11" data-testid="A-02.hud">
            <Button variant="ghost" size="sm" onClick={onLeave} data-testid="A-02.hudLeave">
              {t('table.leave')}
            </Button>
            <Badge tone="info" caps={false} wrap className="text-center" data-testid="A-02.badge">
              {t('arena.badge')}
            </Badge>
            <div className="flex shrink-0 items-center">
              <SoundButton testId="A-02.sound" />
              <UnitButton testId="A-02.unit" />
              <FullscreenButton testId="A-02.fullscreen" />
            </div>
          </header>
        }
        banners={decider !== null ? <div className="mx-auto flex w-full max-w-table flex-col gap-2 px-2 pt-2 md:px-4 flat:empty:hidden"><CallCapNotice decider={decider} notices={snap.notices} view={view} onOpenKeys={onOpenKeys} /></div> : null}
        overlay={away ? <PausedAwayCard onResume={() => client.resume()} announce={announce} /> : null}
        side={wide ? feed : null}
        sideOpen={feedOpen}
        felt={
          <Felt>
            <SeatRing view={view} phase={view.room.phase} bots={{ speech, leaving: new Set(), foot, cards }} />
            <FeltCentre view={view} />
            <TableMotion view={view} opening onEffect={playEffect} />
          </Felt>
        }
        heroCards={null}
        heroInfo={
          flat ? null : (
            <>
              <HandResult view={view} />
              {wide ? null : <div className="flex max-h-80 w-full flex-col overflow-hidden rounded-md bg-surface">{feed}</div>}
            </>
          )
        }
        actionBar={
          <SpectatorBar
            view={view}
            away={away}
            onPause={() => client.pause()}
            onResume={() => client.resume()}
            onLeave={onLeave}
            onDealNow={() => client.dealNow()}
            // Layout C: the feed fills the column; the felt's own line and the feed's hand entry name the winner there.
            aside={flat ? <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-raised">{feed}</div> : null}
          />
        }
      />
      <TableAnnouncer view={view} myTurn={null} />
      {share.layer}
    </TableContexts>
  );
}
