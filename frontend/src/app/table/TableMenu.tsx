// TableMenu (components.md 3.14, ui-spec T-05). Sections by who is looking (TableActions.role):
//   practice  Room (blinds, starting chips, time per turn, the play-money line) · Game (the pause row, Live odds, Bot
//             chatter — setOption, MA-R1-07) · You · Help (Keyboard shortcuts only: the friend-room topics answer
//             questions about other people's browsers — w5-r1-design-pre 9.7). The shortcuts row lists the keys and
//             opens their editor in place, so nobody has to leave the table to change one
//   host      Room (+ Copy invite link, seats, the pending blinds, the live-odds status line: one fixed sentence for on
//             and one for off, 9.7) · Host tools (HostTools.tsx) ·
//             You · Help (+ Is this fair?, Connection tips)
//   guest     Room (the same, Copy invite link included — D28 / D-7) · You · Help. No Host tools section at all.
// 3-3: "Mute all bots" in You (any table with a bot, my screen only) and "AI usage" (UsageMeter) at the end of Host
// tools / the practice Game section, for whoever owns the room's decider, while an AI bot is seated.
// You: Sit out / Sit back in — "Sit back in" is not drawn with my stack at 0 in any room (the contract drops SIT{in}
// then; the bottom slot's refill card or "refill.missed" line takes over — w5-r1-design-pre 4 d) — and Leave table
// (components 3.14, every room; for the host it opens R-08 like the HUD Leave — a host closes, never leaves).
// Help items open the Help sheet over the table (no navigation: a guest who left the route would lose the seat).
// Full screen (You, every room): a switch where the Fullscreen API exists (ui/useFullscreen); on an iPhone / iPad
// without it and not yet installed, a row that opens H-02's Add to Home Screen steps instead (full screen there is
// only the Home Screen app); elsewhere nothing.
//
// The pause row follows the pause table (PauseRow): Pause ("Pause after this hand" during a hand, plain "Pause"
// between hands, where it stops at once) · pending: "Pausing before the next hand" + Keep playing · Resume · stopped
// with my stack at 0 (format.mustRefill, R0-L3): the sheet's one "Get chips again" with the "free, as many times as
// you like" sentence (R0-L25). Every state row closes the sheet when pressed (lead review 4 D-R3-2: below 768 the
// open sheet covered the action bar while my turn clock ran), and focus goes back to the menu button (ui/Sheet).
// Pressing Pause during a hand also toasts "Pausing before the next hand" once (the sheet closes and the HUD label is
// not in view); that toast states a condition, so it closes the moment the pause stops being pending — cancelled or
// reached at hand end (components 1.10, MS run 4 O-1) — and it is visual only, because TableAnnouncer reads the same
// sentence at the same moment (fix 4 review O-17). Keep playing has no toast: TableAnnouncer reads "Pause cancelled".
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Hourglass } from 'lucide-react';
import type { PlayerView } from '@checky/engine/protocol';
import type { InviteInfo } from '@/session';
import { useI18n } from '../i18n/useT';
import { AddToHomeSheet } from '../shell/AddToHomeSheet';
import { useInstall } from '../shell/install';
import { usePreferences } from '../shell/preferences';
import { copyText } from '../room/copy';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { dismissToast, showToast, type ToastId } from '../ui/Toast';
import { Toggle } from '../ui/Toggle';
import { useFullscreen } from '../ui/useFullscreen';
import { formatChips, mustRefill, pauseState, type PauseState } from './format';
import { HandRanksEntry } from './HandRanks';
import { HostTools } from './HostTools';
import { SHORTCUT_ACTIONS, SHORTCUT_NAME, ShortcutEditor } from './ShortcutEditor';
import { useTableActions } from './TableActionsContext';
import { keyLabel } from './useShortcuts';

export type HelpTopic = 'fair' | 'connect';

export interface TableMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: PlayerView;
  liveOdds: boolean;
  onLiveOdds: (on: boolean) => void;
  /** Friend room: the invite to copy — useFriendTable's, null while the host's room opens (R-02 loading). Ignored in practice. */
  invite?: InviteInfo | null;
  /** Friend room: open the Help sheet at a topic. */
  onHelp?: ((topic: HelpTopic) => void) | undefined;
  /** Dev server / E2E builds: the dev panel toggle row. */
  dev?: ReactNode;
  /** "Mute all bots" (You — my screen only, 3-3 AC-9). */
  botsMuted?: boolean;
  onBotsMuted?: ((on: boolean) => void) | undefined;
  /** The owner's "AI usage" meter (host tools / practice game section) when an AI bot is seated, else null. */
  usage?: ReactNode;
}

function SectionTitle({ children }: { children: string }) {
  return <h3 className="label-caps pt-2 text-muted-foreground">{children}</h3>;
}

/** Shows the "pausing" toast and closes it once `state` leaves `pending` (or the table goes). */
function usePendingToast(state: PauseState): (message: string) => void {
  const id = useRef<ToastId | null>(null);
  useEffect(() => {
    if (state === 'pending' || id.current === null) return;
    dismissToast(id.current);
    id.current = null;
  }, [state]);
  useEffect(
    () => () => {
      if (id.current !== null) dismissToast(id.current);
    },
    [],
  );
  return (message) => {
    id.current = showToast(message, { announce: false });
  };
}

function PauseRow({ view, close, pendingToast }: { view: PlayerView; close: () => void; pendingToast: (message: string) => void }) {
  const { t, lang } = useI18n();
  const actions = useTableActions();
  const { paused, phase, settings } = view.room;
  const state = pauseState(paused, phase);
  const refillBodyId = useId();
  if (state === 'running') {
    return (
      <Button
        onClick={() => {
          actions.pause();
          if (phase === 'IN_HAND') pendingToast(t('table.pausing'));
          close();
        }}
        data-testid="T-05.pause"
      >
        {t(phase === 'IN_HAND' ? 'menu.pause' : 'table.pause')}
      </Button>
    );
  }
  if (state === 'pending') {
    return (
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-small text-muted-foreground">
          <Hourglass aria-hidden="true" width={16} height={16} />
          {t('table.pausing')}
        </p>
        <Button
          onClick={() => {
            actions.resume();
            close();
          }}
          data-testid="T-05.keepPlaying"
        >
          {t('table.keepPlaying')}
        </Button>
      </div>
    );
  }
  if (mustRefill(view)) {
    return (
      <div className="flex flex-col gap-2">
        <Button
          onClick={() => {
            actions.refill();
            close();
          }}
          aria-describedby={refillBodyId}
          data-testid="T-05.refill"
        >
          {t('refill.cta')}
        </Button>
        <p id={refillBodyId} className="num text-small text-muted-foreground">
          {t('refill.body', { chips: formatChips(settings.startStack, lang) })}
        </p>
      </div>
    );
  }
  return (
    <Button
      onClick={() => {
        actions.resume();
        close();
      }}
      data-testid="T-05.resume"
    >
      {t('menu.resume')}
    </Button>
  );
}

/** Copy invite link: a refused clipboard shows the toast and the link in a selected field (E-UI-CLIPBOARD). */
function CopyInvite({ invite }: { invite: InviteInfo | null }) {
  const t = useI18n().t;
  const field = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused === 0) return;
    field.current?.focus();
    field.current?.select();
  }, [refused]);
  if (invite === null) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button
        onClick={() =>
          void copyText(invite.link).then((ok) => {
            if (ok) return showToast(t('invite.copied'));
            showToast(t('invite.clipboardFail'));
            setRefused((n) => n + 1);
          })
        }
        data-testid="T-05.copyInvite"
      >
        {t('menu.copyInvite')}
      </Button>
      {refused > 0 ? <input ref={field} readOnly value={invite.link} aria-label={t('invite.link')} className="h-11 w-full rounded-md border border-border-strong bg-input px-3 font-mono text-small" data-testid="T-05.inviteLink" /> : null}
    </div>
  );
}

/** "AI usage" (3-3 AC-12): this room's calls and tokens, for the decider's owner. */
function UsageRow({ usage }: { usage: ReactNode }) {
  const t = useI18n().t;
  return (
    <div className="flex flex-col gap-2" data-testid="T-05.usage">
      <h4 className="text-body font-semibold">{t('menu.usage')}</h4>
      {usage}
    </div>
  );
}

/** Help: shortcuts on / off with the keys that work here (a friend room has no pause key), and the editor under it. */
function Shortcuts({ friend }: { friend: boolean }) {
  const { t } = useI18n();
  const { prefs, update } = usePreferences();
  const [editing, setEditing] = useState(false);
  const keys = SHORTCUT_ACTIONS.filter((a) => !friend || a !== 'pause').map((a) => `${keyLabel(prefs.shortcutKeys[a])} ${t(SHORTCUT_NAME[a])}`);
  return (
    <div className="flex flex-col gap-2">
      <Toggle label={t('menu.shortcuts')} description={keys.join(' · ')} checked={prefs.shortcutsOn} onCheckedChange={(shortcutsOn) => update({ shortcutsOn })} testId="T-05.shortcuts" />
      <Button size="sm" className="self-start" aria-expanded={editing} onClick={() => setEditing(!editing)} data-testid="T-05.shortcutsEdit">
        {t('shortcuts.edit')}
      </Button>
      {editing ? <ShortcutEditor screen="T-05" /> : null}
    </div>
  );
}

/** You: the full-screen switch, or on iOS the row to the Add to Home Screen steps (see the header). */
function FullscreenRow() {
  const t = useI18n().t;
  const full = useFullscreen();
  const { kind } = useInstall();
  const [howTo, setHowTo] = useState(false);
  if (full.supported) return <Toggle label={t('big.fullscreen')} checked={full.on} onCheckedChange={() => full.toggle()} testId="T-05.fullscreen" />;
  if (kind !== 'ios') return null;
  return (
    <>
      <Button onClick={() => setHowTo(true)} data-testid="T-05.fullscreenHowTo">
        {t('install.menuIos')}
      </Button>
      <AddToHomeSheet open={howTo} onOpenChange={setHowTo} />
    </>
  );
}

export function TableMenu({ open, onOpenChange, view, liveOdds, onLiveOdds, invite = null, onHelp, dev = null, botsMuted = false, onBotsMuted, usage = null }: TableMenuProps) {
  const { t, lang } = useI18n();
  const actions = useTableActions();
  const friend = actions.role !== 'practice';
  const { settings, pendingSettings } = view.room;
  const close = () => onOpenChange(false);
  const me = view.seats.find((s) => s.occupant?.isMe)?.occupant ?? null;
  const seated = view.seats.filter((s) => s.occupant !== null).length;
  const sittingOut = view.me.status === 'SITTING_OUT';
  const seatRow = me === null || view.me.status === 'WAITING_NEXT' ? null : sittingOut ? (me.stack > 0 ? 'in' : null) : 'out';
  // Here, not in PauseRow: the row unmounts with the sheet, the toast must outlive it.
  const pendingToast = usePendingToast(pauseState(view.room.paused, view.room.phase));
  const pauseRow = <PauseRow view={view} close={close} pendingToast={pendingToast} />;
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={t('menu.sheetTitle')} closeLabel={t('common.close')} testId="T-05.sheet">
      <div className="flex flex-col gap-3">
        <SectionTitle>{t('menu.room')}</SectionTitle>
        {friend ? <CopyInvite invite={invite} /> : null}
        <ul className="num flex flex-col gap-1 text-body">
          {friend ? <li>{t('menu.seats', { n: String(seated), max: String(view.seats.length) })}</li> : null}
          <li>
            {t('menu.blinds', { sb: formatChips(settings.sb, lang), bb: formatChips(settings.bb, lang) })}
            {pendingSettings !== null ? (
              <span className="ml-2 text-muted-foreground" data-testid="T-05.blindsPending">
                {t('menu.blinds.pending', { sb: formatChips(pendingSettings.sb, lang), bb: formatChips(pendingSettings.bb, lang) })}
              </span>
            ) : null}
          </li>
          <li>{t('menu.stack', { chips: formatChips(settings.startStack, lang) })}</li>
          <li>{settings.turnSeconds === null ? t('menu.turn.none') : t('menu.turn', { s: String(settings.turnSeconds) })}</li>
          {friend ? <li data-testid="T-05.liveOddsStatus">{t(settings.liveEquity ? 'menu.liveOddsStatus' : 'menu.liveOddsStatus.off')}</li> : null}
          <li className="text-small text-muted-foreground">{t('menu.noCash')}</li>
        </ul>

        {actions.role === 'practice' ? (
          <>
            <SectionTitle>{t('menu.game')}</SectionTitle>
            {pauseRow}
            <Toggle label={t('menu.liveOdds')} checked={liveOdds} onCheckedChange={onLiveOdds} testId="T-05.liveOdds" />
            <Toggle
              label={t('menu.chatter')}
              description={t(settings.botChatter ? 'menu.chatter.on' : 'menu.chatter.off')}
              checked={settings.botChatter}
              onCheckedChange={(on) => actions.setOption({ botChatter: on })}
              testId="T-05.chatter"
            />
            {usage !== null ? <UsageRow usage={usage} /> : null}
          </>
        ) : null}
        {actions.role === 'host' ? (
          <section className="flex flex-col gap-3" data-testid="T-05.host">
            <SectionTitle>{t('menu.host')}</SectionTitle>
            <HostTools view={view} pauseRow={pauseRow} close={close} />
            {usage !== null ? <UsageRow usage={usage} /> : null}
          </section>
        ) : null}

        <SectionTitle>{t('menu.you')}</SectionTitle>
        {seatRow !== null ? (
          <Button
            onClick={() => {
              actions.sit(seatRow);
              close();
            }}
            data-testid={seatRow === 'in' ? 'T-05.sitIn' : 'T-05.sitOut'}
          >
            {t(seatRow === 'in' ? 'menu.sitIn' : 'menu.sitOut')}
          </Button>
        ) : null}
        {onBotsMuted !== undefined && view.seats.some((s) => s.occupant?.kind === 'bot') ? (
          <Toggle label={t('chat.muteBots')} checked={botsMuted} onCheckedChange={onBotsMuted} testId="T-05.muteBots" />
        ) : null}
        {actions.standUp !== undefined && me !== null ? (
          <Button
            onClick={() => {
              close();
              actions.standUp?.();
            }}
            data-testid="T-05.standUp"
          >
            {t('watch.standUp')}
          </Button>
        ) : null}
        {actions.bigScreen !== undefined && me === null ? (
          <Button
            onClick={() => {
              close();
              actions.bigScreen?.toggle();
            }}
            aria-pressed={actions.bigScreen.on}
            data-testid="T-05.bigScreen"
          >
            {t(actions.bigScreen.on ? 'big.exit' : 'big.toggle')}
          </Button>
        ) : null}
        <FullscreenRow />
        <Button
          onClick={() => {
            close();
            actions.requestLeave();
          }}
          data-testid="T-05.leave"
        >
          {t('menu.leave')}
        </Button>

        <SectionTitle>{t('menu.help')}</SectionTitle>
        <HandRanksEntry />
        {friend && onHelp ? (
          <>
            <Button variant="ghost" className="justify-start" onClick={() => onHelp('fair')} data-testid="T-05.fair">
              {t('menu.fair')}
            </Button>
            <Button variant="ghost" className="justify-start" onClick={() => onHelp('connect')} data-testid="T-05.connectTips">
              {t('fail.tips')}
            </Button>
          </>
        ) : null}
        <Shortcuts friend={friend} />
        {dev}
      </div>
    </Sheet>
  );
}
