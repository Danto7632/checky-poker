// TableHud (components.md 3.14, ui-spec T-01). Left: Leave (host: opens R-08 — a host closes, never leaves).
// Middle: the room chip — practice "Practice · 50/100" (no code); friend room "Blinds 50/100 · K7QX2-MA9XP", a button
// that opens the menu (its Room section has Copy invite link: the address bar is never an invite). Right:
//   practice     PauseControl in the connection dot's place (>= 768) + menu
//   friend room  the connection dot (label from 768; w5-r2-design-pre section 5, O-R1-13): green "Connected" only
//                while this device's link to the room is really up; "Reconnecting…" (--warn) while reconnecting
//                (offline included), during R-06 (host_lost — the guest is trying to get back) and while the host is
//                isolated; "Opening…" (--text-subtle) while the host's room opens. Not live: R-06 and the banners
//                speak for those states. Then chat (< 1024 only, with its
//                unread badge, "9+" at most — the side panel shows chat from 1024) + menu. No pause control here
//                for the host either (ui-spec pause table: the dot owns this place; the slot pill and the menu pause).
// Every table then has the mute button and the chips / BB toggle before the menu. To make room for them below 768 the
// room chip shows only the blinds (the code is in the menu's invite) and, in a friend room below 480, Leave keeps its
// icon and loses its word (it stays in the accessible name).
// No refill button (R0-L25).
import { ArrowLeft, Menu, MessageCircle } from 'lucide-react';
import type { PlayerView, SpectatorCards, WatcherView } from '@checky/engine/protocol';
import { SoundButton } from '../audio/SoundButton';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useMinWidth } from '../ui/useMinWidth';
import { UnitButton } from './chips';
import { FullscreenButton } from './FullscreenButton';
import { formatChips, mustRefill } from './format';
import { PauseControl } from './PauseControl';
import { useTableActions } from './TableActionsContext';
import { WatchersChip } from './WatchersChip';

export type HudConnection = 'connected' | 'reconnecting' | 'opening';

const DOT: Record<HudConnection, { dot: string; key: 'table.connected' | 'seat.reconnecting' | 'create.opening' }> = {
  connected: { dot: 'bg-good', key: 'table.connected' },
  reconnecting: { dot: 'bg-warn', key: 'seat.reconnecting' },
  opening: { dot: 'bg-subtle', key: 'create.opening' },
};

export interface HudFriend {
  /** XXXXX-XXXXX, or null (shown as "—") while the host's room opens: the code exists, but R-02 loading withholds it. */
  code: string | null;
  connection: HudConnection;
  /** < 1024: the chat bottom sheet. */
  chat: { unread: number; onOpen: () => void };
  /** ux37: who watches, and what the room shows them of the cards (the chip and its plain sentence). */
  watchers?: { list: readonly WatcherView[]; cards: SpectatorCards };
}

const CHIP = 'num truncate rounded-pill border border-border px-3 py-1 text-small text-muted-foreground max-xs:px-1.5';

export function TableHud({ view, onOpenMenu, friend = null }: { view: PlayerView; onOpenMenu: () => void; friend?: HudFriend | null }) {
  const { t, lang } = useI18n();
  const actions = useTableActions();
  const sb = formatChips(view.room.settings.sb, lang);
  const bb = formatChips(view.room.settings.bb, lang);
  const wide = useMinWidth(768);
  const room = t('table.roomChip', { sb, bb, code: friend?.code ?? '—' });
  const unread = friend?.chat.unread ?? 0;
  return (
    <header className="z-(--z-hud) flex h-12 items-center justify-between gap-2 border-b border-border bg-background px-2 md:h-14 md:gap-4 md:px-4 flat:h-11">
      <Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap" icon={<ArrowLeft aria-hidden="true" width={20} height={20} />} onClick={actions.requestLeave} data-testid="T-01.leave">
        <span className={friend === null ? undefined : 'sr-only xs:not-sr-only'}>{t('table.leave')}</span>
      </Button>
      {friend === null ? (
        <span className={CHIP} data-testid="T-01.roomChip">
          {wide ? t('table.roomChip.practice', { sb, bb }) : `${sb}/${bb}`}
        </span>
      ) : (
        <button type="button" onClick={onOpenMenu} aria-label={room} className={`${CHIP} min-h-11 hover:text-foreground`} data-testid="T-01.roomChip">
          {wide ? room : `${sb}/${bb}`}
        </button>
      )}
      <div className="flex shrink-0 items-center md:gap-2">
        {friend === null ? (
          <PauseControl paused={view.room.paused} phase={view.room.phase} mustRefill={mustRefill(view)} onPause={actions.pause} onResume={actions.resume} />
        ) : (
          <>
            <span className="flex items-center gap-2 px-1 text-small text-muted-foreground" data-testid="T-01.connection" data-state={friend.connection}>
              <span aria-hidden="true" className={`size-2 rounded-pill ${DOT[friend.connection].dot}`} />
              <span className="sr-only md:not-sr-only">{t(DOT[friend.connection].key)}</span>
            </span>
            {friend.watchers !== undefined && (friend.watchers.list.length > 0 || friend.watchers.cards !== 'hidden') ? <WatchersChip list={friend.watchers.list} cards={friend.watchers.cards} /> : null}
            <span className="relative lg:hidden">
              <IconButton
                label={unread > 0 ? t('table.chat.openNew', { n: new Intl.NumberFormat(lang).format(unread) }) : t('table.chat.open')}
                icon={<MessageCircle width={20} height={20} />}
                onClick={friend.chat.onOpen}
                data-testid="T-01.chat"
              />
              {unread > 0 ? (
                <span aria-hidden="true" className="num pointer-events-none absolute -top-0.5 -right-0.5 rounded-pill bg-primary px-1.5 text-micro font-bold text-primary-foreground" data-testid="T-01.chatBadge">
                  {unread > 9 ? '9+' : unread}
                </span>
              ) : null}
            </span>
          </>
        )}
        <SoundButton testId="T-01.sound" />
        <UnitButton testId="T-01.unit" />
        <FullscreenButton testId="T-01.fullscreen" />
        <IconButton label={t('table.menu.open')} icon={<Menu width={20} height={20} />} onClick={onOpenMenu} data-testid="T-01.menu" />
      </div>
    </header>
  );
}
