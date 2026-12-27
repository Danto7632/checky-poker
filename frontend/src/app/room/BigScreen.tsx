// Big screen (TV) view of a friend room (ux37 item 12): for a host or guest who only watches, on a screen everybody
// in the room can see. It draws no hidden card — not even when the room shows watchers the cards (spectatorCards
// 'live'): the people at the table sit in front of it. Only what everybody saw at the showdown appears, after the hand. The felt fills the screen; the room code (large) and the invite
// link stay at the side so anybody can join; a full-screen button uses the Fullscreen API where the browser has it.
// No action area. The table menu (same TableMenu) turns the view off again; the choice lives for this session only
// (useFriendTable, sessionStorage 'checky.bigScreen').
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Maximize, Menu } from 'lucide-react';
import type { PlayerView } from '@checky/engine/protocol';
import type { InviteInfo } from '@/session';
import { useT } from '../i18n/useT';
import { Felt } from '../table/Felt';
import { FeltCentre } from '../table/FeltCentre';
import { BetweenHandsCountdown } from '../table/BetweenHandsCountdown';
import { SeatRing, type SeatRingBots } from '../table/SeatRing';
import { TournamentStrip } from '../table/TableModes';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { QrCode } from '../ui/QrCode';
import { canStart } from './useFriendTable';

/** Only cards the whole table saw: the showdown's and the bots' (public once the hand is over). Never the view's own. */
function publicCards(view: PlayerView): SeatRingBots {
  const shown = new Map([...(view.result?.botReveals ?? []).map((r) => [r.seat, r.holeCards] as const), ...(view.result?.showdown ?? []).map((r) => [r.seat, r.cards] as const)]);
  return { speech: new Map(), leaving: new Set(), cards: (seat) => shown.get(seat) ?? null };
}

/**
 * Grows the normal table to the free box: the inner block keeps its own layout size (the felt's usual clamp plus room
 * for the seats around it) and a CSS scale makes it fill the outer box, so seats, names, chips and the board grow
 * together and nothing is cut off. A ResizeObserver re-measures on resize, full screen and rotation; without one (tests,
 * old browsers) the table keeps scale 1.
 */
// The inner block sets --felt-cap to the felt's largest size (theme.css .table-felt): a percentage cap would size the
// felt against this shrink-to-fit box, which has no width of its own.
function useFitScale() {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (o === null || i === null || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const w = i.offsetWidth;
      const h = i.offsetHeight;
      if (w === 0 || h === 0) return;
      setScale(Math.max(0.5, Math.min(o.clientWidth / w, o.clientHeight / h)));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(o);
    ro.observe(i);
    fit();
    return () => ro.disconnect();
  }, []);
  return { outer, inner, scale };
}

function canFullscreen(): boolean {
  return typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';
}

/** `start`: the host's big screen runs the room too (Start game, then the between-hands buttons). null for a guest. */
export interface BigScreenProps {
  view: PlayerView;
  invite: InviteInfo | null;
  onOpenMenu: () => void;
  start?: (() => void) | null;
  layers?: ReactNode;
}

export function BigScreen({ view, invite, onOpenMenu, start = null, layers }: BigScreenProps) {
  const t = useT();
  const fit = useFitScale();
  const [full, setFull] = useState(false);
  const toggleFull = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
      setFull(false);
    } else {
      void document.documentElement.requestFullscreen().then(
        () => setFull(true),
        () => setFull(false),
      );
    }
  };
  return (
    <div className="flex h-dvh flex-col gap-4 overflow-hidden bg-background p-4 landscape:flex-row lg:flex-row" data-testid="T-09.screen">
      <main ref={fit.outer} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden" data-testid="T-09.table">
        <div ref={fit.inner} className="shrink-0 scale-(--big-scale) p-16" style={{ '--big-scale': String(fit.scale), '--felt-cap': 'calc(var(--felt-a-max-h) * 2)' } as CSSProperties} data-scale={fit.scale}>
          <Felt>
            <SeatRing view={view} phase={view.room.phase} bots={publicCards(view)} />
            <FeltCentre view={view} />
          </Felt>
        </div>
      </main>
      <aside className="flex shrink-0 flex-col items-center gap-4 rounded-lg bg-raised p-4 lg:w-96">
        {invite !== null ? <QrCode text={invite.link} label={t('qr.scan')} className="w-full max-w-56" /> : null}
        <p className="text-small text-muted-foreground">{t('big.code')}</p>
        <p className="num text-h2 font-bold tracking-wide text-foreground" data-testid="T-09.code">
          {invite?.display ?? '—'}
        </p>
        {invite !== null ? <p className="break-all text-center font-mono text-small text-muted-foreground">{invite.link}</p> : null}
        <TournamentStrip view={view} />
        <div className="mt-auto flex flex-col items-center gap-2" data-testid="T-09.controls">
          {start !== null && view.room.phase === 'WAITING' ? (
            <Button variant="primary" onClick={start} disabled={!canStart(view)} data-testid="R-02.start">
              {t('invite.start')}
            </Button>
          ) : (
            <BetweenHandsCountdown view={view} />
          )}
        </div>
        <div className="flex items-center gap-2">
          {canFullscreen() ? (
            <Button variant="secondary" icon={<Maximize aria-hidden="true" width={20} height={20} />} onClick={toggleFull} aria-pressed={full} data-testid="T-09.fullscreen">
              {t('big.fullscreen')}
            </Button>
          ) : null}
          <IconButton label={t('table.menu.open')} icon={<Menu width={20} height={20} />} onClick={onOpenMenu} data-testid="T-09.menu" />
        </div>
      </aside>
      {layers}
    </div>
  );
}
