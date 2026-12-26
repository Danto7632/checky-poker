// Friend-room modes at the table (ux37 items 10, 13, 14):
// - TournamentStrip: level, current and next blinds, the level clock (frozen while the room is paused).
// - TournamentOut: "You finished 3rd of 5" once I am out (I watch from then on).
// - TournamentRanking: the final ranking sheet when the tournament is finished; the host can start again.
// - ShowCardsButton: between hands when view.me.canShow; the seat's cards then appear face up for everyone.
// - Reactions: a button opening eight emoji, and a bubble per new snapshot.reactions entry for about 2 s, placed above
//   its seat (measured when the line arrives). Bubbles take no pointer events (they never block the table) and are
//   announced politely at most once per second.
// Copy stays neutral (no money or prize words, forbidden-copy test).
import { useEffect, useRef, useState } from 'react';
import { REACTIONS, type PlayerView, type Reaction } from '@checky/engine/protocol';
import type { ClientSnapshot } from '@/session';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';
import { Popover, PopoverClose } from '../ui/Popover';
import { Sheet } from '../ui/Sheet';
import { formatChips } from './format';
import { useCountdown } from './useCountdown';

type ReactionLine = NonNullable<ClientSnapshot['reactions']>[number];

export const REACTION_EMOJI: Record<Reaction, string> = {
  thumbs_up: '\u{1F44D}',
  clap: '\u{1F44F}',
  laugh: '\u{1F602}',
  wow: '\u{1F62E}',
  sad: '\u{1F622}',
  fire: '\u{1F525}',
  think: '\u{1F914}',
  party: '\u{1F389}',
};

const BUBBLE_MS = 2000;
const ANNOUNCE_GAP_MS = 1000;

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** English ordinal (1st, 2nd, 3rd, 4th); ja/ko messages carry their own counter word around a plain number. */
function placeLabel(place: number, lang: string): string {
  if (lang !== 'en') return String(place);
  const tens = place % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][place % 10] ?? 'th');
  return `${place}${suffix}`;
}

export function TournamentStrip({ view }: { view: PlayerView }) {
  const { t, lang } = useI18n();
  const tour = view.room.tournament ?? null;
  const left = useCountdown(tour?.levelMs ?? null, `${tour?.level ?? 0}`, view.room.paused);
  if (tour === null || !tour.running) return null;
  const { sb, bb } = view.room.settings;
  return (
    <div className="mx-auto flex w-full max-w-table flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 text-small text-muted-foreground md:px-4" data-testid="T-10.strip">
      <span className="text-foreground">{t('tourney.level', { n: formatChips(tour.level, lang) })}</span>
      <span className="num">{t('tourney.blinds', { sb: formatChips(sb, lang), bb: formatChips(bb, lang) })}</span>
      {tour.next !== null ? (
        <span className="num">{t('tourney.next', { sb: formatChips(tour.next.sb, lang), bb: formatChips(tour.next.bb, lang) })}</span>
      ) : (
        <span>{t('tourney.lastLevel')}</span>
      )}
      {left !== null && tour.next !== null ? (
        <span className="num" role="timer" aria-live="off">
          {t('tourney.clock', { time: clock(left) })}
        </span>
      ) : null}
    </div>
  );
}

/** My place once I am out of a running (or finished) tournament; null while I still play. */
export function myPlace(view: PlayerView): number | null {
  const tour = view.room.tournament ?? null;
  if (tour === null || view.me.seat !== null) return null;
  const me = view.room.watchers?.find((w) => w.isMe) ?? null;
  if (me === null) return null;
  return tour.places.find((p) => p.kind === 'human' && p.name === me.name)?.place ?? null;
}

export function TournamentOut({ view }: { view: PlayerView }) {
  const { t, lang } = useI18n();
  const tour = view.room.tournament ?? null;
  const place = myPlace(view);
  if (tour === null || place === null || tour.finished) return null;
  return (
    <p className="text-body text-muted-foreground" role="status" data-testid="T-10.out">
      {t('tourney.out', { place: placeLabel(place, lang), n: formatChips(tour.entrants, lang) })}
    </p>
  );
}

export function TournamentRanking({ view, onAgain }: { view: PlayerView; onAgain: (() => void) | null }) {
  const { t, lang } = useI18n();
  const tour = view.room.tournament ?? null;
  const finished = tour?.finished === true;
  const [open, setOpen] = useState(finished);
  useEffect(() => setOpen(finished), [finished]);
  if (tour === null || !finished) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen} title={t('tourney.final.title')} closeLabel={t('tourney.final.close')} testId="T-10.ranking">
      <div className="flex flex-col gap-4">
        <ol className="flex flex-col gap-2">
          {[...tour.places]
            .sort((a, b) => a.place - b.place)
            .map((p) => (
              <li key={`${p.place}-${p.name}`} className="flex min-h-11 items-center gap-3 text-body">
                <span className="num w-8 text-muted-foreground">{placeLabel(p.place, lang)}</span>
                <span className="text-foreground">{p.name}</span>
              </li>
            ))}
        </ol>
        {onAgain !== null ? (
          <Button
            variant="primary"
            onClick={() => {
              setOpen(false);
              onAgain();
            }}
            data-testid="T-10.again"
          >
            {t('tourney.final.again')}
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}

export function ShowCardsButton({ view, onShow }: { view: PlayerView; onShow: () => void }) {
  const { t } = useI18n();
  if (view.me.canShow !== true) return null;
  return (
    <Button size="sm" onClick={onShow} data-testid="T-01.showCards">
      {t('show.cta')}
    </Button>
  );
}

/** The reaction button (opens the eight emoji). */
export function ReactionPicker({ onReact }: { onReact: (code: Reaction) => void }) {
  const { t } = useI18n();
  return (
    <Popover
      label={t('react.open')}
      trigger={
        <button
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-full text-body text-foreground focus-visible:outline-2"
          aria-label={t('react.open')}
          data-testid="T-01.react"
        >
          <span aria-hidden="true">{REACTION_EMOJI.thumbs_up}</span>
        </button>
      }
    >
      <div className="grid grid-cols-4 gap-1" role="group" aria-label={t('react.open')}>
        {REACTIONS.map((code) => (
          <PopoverClose asChild key={code}>
            <button
              type="button"
              className="inline-flex size-11 items-center justify-center rounded-md text-title focus-visible:outline-2"
              aria-label={t(`react.${code}`)}
              onClick={() => onReact(code)}
              data-testid={`T-01.react-${code}`}
            >
              <span aria-hidden="true">{REACTION_EMOJI[code]}</span>
            </button>
          </PopoverClose>
        ))}
      </div>
    </Popover>
  );
}

/** Where a bubble sits: just above its seat's plate (or the watchers chip), clamped inside the viewport. */
interface Placed {
  line: ReactionLine;
  at: { x: number; y: number } | null; // null = the anchor is not on screen: the fallback stack
}

const EDGE_PX = 24;

/** The anchor's top centre, or null when it is missing or off screen. Measured once, when the line arrives. */
export function anchorPoint(seat: number | null): { x: number; y: number } | null {
  const id = seat === null ? 'T-01.watchers' : `T-01.seat${seat}`;
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (el === null) return null;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (r.width === 0 && r.height === 0) return null;
  if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return null;
  const clamp = (v: number, max: number) => Math.min(Math.max(v, EDGE_PX), Math.max(EDGE_PX, max - EDGE_PX));
  return { x: clamp(r.left + r.width / 2, vw), y: clamp(r.top, vh) };
}

/**
 * New reaction lines pop up for BUBBLE_MS above the seat they belong to (watchers: the watchers chip); an anchor that
 * is not on screen falls back to a stack at the top. One bubble per seat: a newer line on the same seat replaces it.
 * Lines already present when the table mounted are not replayed. Bubbles take no pointer events. The live region
 * speaks at most once per ANNOUNCE_GAP_MS (the newest line wins).
 */
export function ReactionBubbles({ lines }: { lines: readonly ReactionLine[] }) {
  const { t } = useI18n();
  const seen = useRef<number | null>(null);
  const [shown, setShown] = useState<ReadonlyMap<string, Placed>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [said, setSaid] = useState('');
  const lastSaid = useRef(0);
  useEffect(() => {
    const live = timers.current;
    return () => {
      for (const id of live.values()) clearTimeout(id);
      live.clear();
    };
  }, []);
  useEffect(() => {
    const newest = lines.length > 0 ? (lines[lines.length - 1]?.id ?? 0) : 0;
    if (seen.current === null) {
      seen.current = newest;
      return;
    }
    const from = seen.current;
    const fresh = lines.filter((l) => l.id > from);
    seen.current = Math.max(from, newest);
    if (fresh.length === 0) return;
    const placed = new Map<string, Placed>();
    for (const line of fresh) placed.set(line.seat === null ? 'w' : String(line.seat), { line, at: anchorPoint(line.seat) });
    setShown((s) => new Map([...s, ...placed]));
    for (const [key, p] of placed) {
      const old = timers.current.get(key);
      if (old !== undefined) clearTimeout(old);
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          setShown((s) => {
            if (s.get(key)?.line.id !== p.line.id) return s;
            const next = new Map(s);
            next.delete(key);
            return next;
          });
        }, BUBBLE_MS),
      );
    }
    const now = Date.now();
    const last = fresh[fresh.length - 1];
    if (last !== undefined && now - lastSaid.current >= ANNOUNCE_GAP_MS) {
      lastSaid.current = now;
      setSaid(t('react.said', { name: last.name, label: t(`react.${last.code}`) }));
    }
  }, [lines, t]);
  const all = [...shown.values()];
  const bubble = ({ line }: Placed) => (
    <span
      key={line.id}
      className="motion-fade-in rounded-full bg-surface px-3 py-1 text-body text-foreground shadow-md"
      data-testid={line.seat === null ? 'T-01.reactionWatch' : `T-01.reaction${line.seat}`}
    >
      {REACTION_EMOJI[line.code]} {line.name}
    </span>
  );
  return (
    <>
      <div className="pointer-events-none fixed inset-0 z-10" aria-hidden="true" data-testid="T-01.reactions">
        {all
          .filter((p) => p.at !== null)
          .map((p) => (
            <div key={p.line.id} className="absolute -translate-x-1/2 -translate-y-full pb-1" style={{ left: p.at?.x, top: p.at?.y }}>
              {bubble(p)}
            </div>
          ))}
        <div className="absolute inset-x-0 top-16 flex flex-col items-center gap-1">{all.filter((p) => p.at === null).map(bubble)}</div>
      </div>
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}
