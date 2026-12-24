// The table's motion (motion-spec section 2: M-DEAL, M-BOARD, M-BET, M-POT, M-WIN, M-SEAT-IN, M-CHIP-COUNT). One leaf
// inside the Felt; diff-views.ts says what happened between two views, this file draws it and calls the matching sound.
//
// The view is always on screen in full before anything moves: React commits it, then transforms play on top. So nothing
// waits for an animation, and tests and screen readers read the final state. What has to fly without being part of that
// state (card backs, chips on their way to the pot) is a copy on this component's own layer: aria-hidden, no pointer,
// removed when it lands. A hidden card's face is never here: flying cards are card backs.
//
// Why a class: getSnapshotBeforeUpdate is the one place React lets us read the page before it changes, which FLIP needs
// for the bets and the pot that the new view removes. It runs before every mutation of the commit, so this can stay a
// sibling of the pieces it animates. Pieces are found by data-fx / data-fx-seat, not by test ids.
//
// Layout is read twice per event (before and after the commit), never inside a frame. Only transform and opacity move.
// Numbers (M-CHIP-COUNT): the element keeps its final text; the running value is drawn over it from data-count
// (theme.css), so nothing ever reads a half-way amount.
//
// Nothing plays, and what is playing stops, when diffViews says "jump" (null) or the tab is hidden.
import { Component, createRef, type ReactNode } from 'react';
import type { EffectName } from '../audio/sounds';
import { CardBack } from '../cards/CardBack';
import { canAnimate, motionTokens, prefersReducedMotion, type MotionTokens } from '../ui/motion';
import { BET_LABEL, BET_PILL } from './BetPill';
import { ChipStackTemplates } from './ChipStack';
import { useBigBlind, useChipFormat } from './chips';
import { diffViews, type MotionEvent, type MotionView } from './diff-views';
import { chipLevel, type ChipFormat } from './format';

export interface TableMotionProps {
  view: MotionView;
  /** The table was opened by this screen (practice, arena), so a hand already dealt at mount is dealt on screen too. A
   *  friend room is joined, and joining replays nothing. */
  opening?: boolean;
  /** Sound for a moment on the table; without it (replays, the landing demo) motion is silent. */
  onEffect?: ((name: EffectName) => void) | undefined;
}

export function TableMotion(props: TableMotionProps) {
  const { format } = useChipFormat();
  return <MotionLayer {...props} format={format} bigBlind={useBigBlind()} />;
}

interface Point {
  x: number;
  y: number;
}
/** A piece on screen: its element and its centre, in the layer's own pixels. */
interface Piece extends Point {
  el: HTMLElement;
}
interface Scene {
  centre: Point;
  avatars: Map<number, Piece>;
  /** The bet pill that is visible in the current layout (SeatRing renders one per layout). */
  pills: Map<number, Piece>;
  /** Face-up cards a dealt card can turn into: mine, and in the arena everyone's. */
  cards: Map<number, Piece[]>;
  board: Piece[];
  pot: Piece | null;
}
interface Before {
  events: MotionEvent[] | null;
  scene: Scene | null;
  numbers: Map<HTMLElement, number>;
}
interface Playing {
  tag: string;
  el: HTMLElement;
  stop: () => void;
}

const shift = (from: Point, to: Point): string => `translate(${from.x - to.x}px, ${from.y - to.y}px)`;
/** One depth for every card flip; edge-on (90 degrees) a card has no width, which hides the face until half-way. */
const turned = (deg: number): string => `perspective(40em) rotateY(${deg}deg)`;
/** My dealt cards grow from about an opponent's card size to their own on the way. */
const DEAL_SCALE = 0.6;

class MotionLayer extends Component<TableMotionProps & Pick<ChipFormat, 'format'> & { bigBlind: number | null }, object, Before | null> {
  private readonly layer = createRef<HTMLDivElement>();
  private readonly back = createRef<HTMLSpanElement>();
  private readonly piles = createRef<HTMLSpanElement>();
  private readonly playing = new Set<Playing>();

  override componentDidMount(): void {
    if (this.props.opening === true) this.play(diffViews(null, this.props.view) ?? [], null);
  }

  override getSnapshotBeforeUpdate(prev: TableMotionProps): Before | null {
    if (prev.view === this.props.view) return null;
    const events = document.hidden ? null : diffViews(prev.view, this.props.view);
    const numbers = new Map<HTMLElement, number>();
    if (events !== null) for (const el of this.numbers()) numbers.set(el, Number(el.dataset.chips));
    return { events, scene: events !== null && events.length > 0 ? this.read() : null, numbers };
  }

  override componentDidUpdate(_props: TableMotionProps, _state: object, before: Before | null): void {
    if (before === null) return;
    if (before.events === null) return this.stop();
    this.count(before.numbers, before.events);
    this.play(before.events, before.scene);
  }

  override componentWillUnmount(): void {
    this.stop();
  }

  override render(): ReactNode {
    return (
      <div ref={this.layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-(--z-bet)" data-testid="T-01.motion">
        <span ref={this.back} hidden>
          <CardBack className="size-full" />
        </span>
        <span ref={this.piles} hidden>
          <ChipStackTemplates />
        </span>
      </div>
    );
  }

  // ---- reading the page ------------------------------------------------------------------------------------------

  /** My cards lie outside the felt: TableLayout marks the area that holds both. A replay has the felt only. */
  private scope(): HTMLElement | null {
    const layer = this.layer.current;
    return layer?.closest<HTMLElement>('[data-fx="scope"]') ?? layer?.parentElement ?? null;
  }

  private numbers(): HTMLElement[] {
    return [...(this.scope()?.querySelectorAll<HTMLElement>('[data-chips]') ?? [])];
  }

  /** Every piece an event may need, in one go, so no write comes between two layout reads. null = no layout. */
  private read(): Scene | null {
    const layer = this.layer.current;
    const scope = this.scope();
    if (layer === null || scope === null || !canAnimate(layer)) return null;
    const felt = layer.getBoundingClientRect();
    // The landing demo scales its canvas: screen pixels -> the layer's own.
    const k = layer.offsetWidth / felt.width;
    const at = (el: HTMLElement): Piece | null => {
      const r = el.getBoundingClientRect();
      return r.width > 0 ? { el, x: (r.left + r.width / 2 - felt.left) * k, y: (r.top + r.height / 2 - felt.top) * k } : null;
    };
    const all = (root: ParentNode, selector: string): Piece[] => [...root.querySelectorAll<HTMLElement>(selector)].map(at).filter((p): p is Piece => p !== null);
    const scene: Scene = {
      centre: { x: (felt.width * k) / 2, y: (felt.height * k) / 2 },
      avatars: new Map(),
      pills: new Map(),
      cards: new Map(),
      board: all(scope, '[data-fx="board"] > *'),
      pot: all(scope, '[data-fx="pot"]')[0] ?? null,
    };
    for (const place of scope.querySelectorAll<HTMLElement>('[data-fx-seat]')) {
      const seat = Number(place.dataset.fxSeat);
      const avatar = all(place, '[data-fx="avatar"]')[0];
      const pill = all(place, '[data-bet-pill]')[0];
      if (avatar !== undefined) scene.avatars.set(seat, avatar);
      if (pill !== undefined) scene.pills.set(seat, pill);
      scene.cards.set(seat, all(place, '[data-fx="cards"] > *'));
    }
    const mine = all(scope, '[data-fx="hole"] > *');
    if (this.props.view.me.seat !== null && mine.length > 0) scene.cards.set(this.props.view.me.seat, mine);
    return scene;
  }

  // ---- running animations ----------------------------------------------------------------------------------------

  /** Plays `frames` on `el` (none = just wait that long). A `copy` leaves the page with its animation, whether it ends or
   *  is stopped. */
  private run(tag: string, el: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions, opts: { copy?: boolean; then?: (() => void) | undefined } = {}): void {
    const animation = el.animate(frames, timing);
    const item: Playing = {
      tag,
      el,
      stop: () => {
        animation.onfinish = null;
        animation.cancel();
        if (opts.copy === true) el.remove();
      },
    };
    this.playing.add(item);
    animation.onfinish = () => {
      this.playing.delete(item);
      if (opts.copy === true) el.remove();
      opts.then?.();
    };
  }

  private stop(which: (item: Playing) => boolean = () => true): void {
    for (const item of [...this.playing]) {
      if (!which(item)) continue;
      this.playing.delete(item);
      item.stop();
    }
  }

  /** Puts a copy on the layer with its centre at `p`; React knows nothing about it. */
  private put(el: HTMLElement, p: Point): HTMLElement {
    el.style.position = 'absolute';
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.translate = '-50% -50%';
    this.layer.current?.append(el);
    return el;
  }

  private chips(amount: number, p: Point): HTMLElement {
    const el = document.createElement('span');
    el.className = BET_PILL;
    const pile = this.piles.current?.children[chipLevel(amount, this.props.bigBlind) - 1]?.cloneNode(true);
    if (pile !== undefined) el.append(pile);
    const label = document.createElement('span');
    label.className = BET_LABEL;
    label.textContent = this.props.format(amount, { compact: true });
    el.append(label);
    return this.put(el, p);
  }

  private cardBack(size: string, p: Point): HTMLElement {
    const el = document.createElement('span');
    // Lifted off the felt: a card back is almost the felt's own colour, and without an edge the deal is hard to see.
    el.className = `rounded-card shadow-e2 ${size}`;
    const face = this.back.current?.firstElementChild?.cloneNode(true);
    if (face !== undefined) el.append(face);
    return this.put(el, p);
  }

  // ---- the events ------------------------------------------------------------------------------------------------

  private play(events: MotionEvent[], was: Scene | null): void {
    if (events.length === 0) return;
    // A new street, result or hand replaces whatever is still moving; a bet only replaces the same seat's last one.
    if (events.some((e) => e.t !== 'bet' && e.t !== 'seatIn')) this.stop(({ tag }) => !tag.startsWith('seat') && tag !== 'count');
    const now = this.read();
    const m = motionTokens();
    const calm = prefersReducedMotion();
    // The last street's bets reach the pot, and the river turns, before the pot is paid out.
    const winAt = events.some((e) => e.t === 'collect' || e.t === 'board') ? m.slow : 0;
    for (const e of events) {
      if (e.t === 'seatIn') this.seatIn(e.seat, now, m, calm);
      if (e.t === 'deal') this.deal(e.seats, now, m, calm);
      if (e.t === 'bet') this.bet(e.seat, e.before, was, now, m, calm);
      if (e.t === 'collect' && !calm) this.collect(e, was, now, m);
      if (e.t === 'board') this.board(e.from, e.to, now, m, calm);
      if (e.t === 'win') this.win(e.pots, winAt, was, now, m, calm);
    }
  }

  private effect(name: EffectName): void {
    this.props.onEffect?.(name);
  }

  private seatIn(seat: number, now: Scene | null, m: MotionTokens, calm: boolean): void {
    const avatar = now?.avatars.get(seat);
    if (avatar === undefined) return;
    this.run(`seat${seat}`, avatar.el, [{ opacity: 0, transform: calm ? 'none' : 'scale(0.9)' }, { opacity: 1, transform: 'none' }], { duration: m.base, easing: m.easeLand });
  }

  /** Two rounds of card backs, 60 ms apart (two thirds of --stagger): 6 seats land within 980 ms, turned by 1,060. */
  private deal(seats: readonly number[], now: Scene | null, m: MotionTokens, calm: boolean): void {
    const me = this.props.view.me.seat;
    const mine = me !== null && seats.includes(me) && this.scope()?.querySelector('[data-fx="hole"]') != null;
    const landed = () => this.effect('deal');
    if (now === null) return mine ? landed() : undefined;
    if (calm) {
      for (const seat of seats) {
        now.cards.get(seat)?.forEach((card, i) => this.run('deal', card.el, [{ opacity: 0 }, { opacity: 1 }], { duration: m.fast }, { then: seat === me && i === 1 ? landed : undefined }));
      }
      return;
    }
    const gap = (m.stagger * 2) / 3;
    for (const round of [0, 1]) {
      seats.forEach((seat, k) => {
        const delay = (round * seats.length + k) * gap;
        const card = now.cards.get(seat)?.[round];
        const target = card ?? now.avatars.get(seat);
        if (target === undefined) return;
        const own = seat === me && mine;
        const copy = this.cardBack(own ? 'w-(--card-w) h-(--card-h)' : 'w-(--mini-card-w) h-(--mini-card-h)', target);
        const start = own ? `${shift(now.centre, target)} scale(${DEAL_SCALE})` : shift(now.centre, target);
        // Not drawn before it leaves: twelve backs waiting on the felt would cover the pot.
        this.run('deal', copy, [{ opacity: 0, transform: start }, { opacity: 1, offset: 0.1 }, { opacity: 1, transform: 'none' }], { duration: m.slow, delay, easing: m.easeOut, fill: 'both' });
        if (card === undefined) {
          this.run('deal', copy, [{ opacity: 1 }, { opacity: 0 }], { duration: m.instant, delay: delay + m.slow, fill: 'forwards' }, { copy: true });
          return;
        }
        // The back goes the moment it lands and the real card, edge-on until then, turns up in its place.
        this.run('deal', copy, [], { duration: delay + m.slow }, { copy: true, then: own && round === 1 ? landed : undefined });
        this.run('deal', card.el, [{ transform: turned(90) }, { transform: turned(0) }], { duration: m.instant, delay: delay + m.slow, easing: m.easeOut, fill: 'backwards' });
      });
    }
  }

  private bet(seat: number, before: number, was: Scene | null, now: Scene | null, m: MotionTokens, calm: boolean): void {
    this.effect('chip');
    const pill = now?.pills.get(seat);
    const avatar = now?.avatars.get(seat);
    if (pill === undefined || avatar === undefined) return; // the street closed: collect() carries these chips
    const tag = `bet${seat}`;
    this.stop((x) => x.tag === tag);
    if (calm) return this.run(tag, pill.el, [{ opacity: 0 }, { opacity: 1 }], { duration: m.fast });
    this.run(tag, pill.el, [{ opacity: 0, transform: shift(avatar, pill) }, { opacity: 1, transform: 'none' }], { duration: m.base, easing: m.easeOut });
    // A raise lands on the chips already there: the old amount stays until the new one is all but in place, then goes at
    // once. Two numbers fading through each other would read as a third.
    const old = was?.pills.get(seat);
    if (before > 0 && old !== undefined) this.run(tag, this.chips(before, old), [], { duration: m.base / 2 }, { copy: true });
  }

  private collect(e: Extract<MotionEvent, { t: 'collect' }>, was: Scene | null, now: Scene | null, m: MotionTokens): void {
    const pot = now?.pot ?? was?.pot;
    // From where the bet stood; the call that closed the street never stood there and comes from its seat.
    const from = (seat: number) => was?.pills.get(seat) ?? now?.avatars.get(seat);
    const gone = [{ opacity: 1, offset: 0.8 }, { opacity: 0, transform: 'none' }];
    for (const { seat, amount } of e.chips) {
      const start = from(seat);
      if (start === undefined || pot == null) continue;
      this.run('pot', this.chips(amount, pot), [{ opacity: 1, transform: shift(start, pot) }, ...gone], { duration: m.slow, easing: m.easeInOut }, { copy: true });
    }
    // Not in the spec's table: chips nobody matched go home the way they came, or they would seem to join the pot.
    const start = e.back === null ? undefined : from(e.back.seat);
    const home = e.back === null ? undefined : now?.avatars.get(e.back.seat);
    if (e.back !== null && start !== undefined && home !== undefined && start !== home) {
      this.run('pot', this.chips(e.back.amount, home), [{ opacity: 1, transform: shift(start, home) }, ...gone], { duration: m.slow, easing: m.easeInOut }, { copy: true });
    }
  }

  private board(from: number, to: number, now: Scene | null, m: MotionTokens, calm: boolean): void {
    this.effect('board');
    now?.board.slice(from, to).forEach((card, i) => {
      if (calm) return this.run('board', card.el, [{ opacity: 0 }, { opacity: 1 }], { duration: m.fast });
      const timing: KeyframeAnimationOptions = { duration: m.slow, delay: i * m.stagger, easing: m.easeLand, fill: 'backwards' };
      const half = (deg: number) => ({ transform: turned(deg), offset: 0.5 });
      this.run('board', this.cardBack('w-(--board-card-w) h-(--board-card-h)', card), [{ transform: turned(0) }, half(-90), { transform: turned(-90) }], timing, { copy: true });
      this.run('board', card.el, [{ transform: turned(90) }, half(90), { transform: turned(0) }], timing);
    });
  }

  private win(pots: Extract<MotionEvent, { t: 'win' }>['pots'], at: number, was: Scene | null, now: Scene | null, m: MotionTokens, calm: boolean): void {
    const arrived = () => this.effect('win');
    const pot = was?.pot ?? null;
    if (calm || now === null || pot === null) return arrived();
    const gap = (m.stagger * 5) / 3; // 150 ms between side pots
    let first = true;
    pots.forEach((winners, i) => {
      for (const { seat, amount } of winners) {
        const home = now.avatars.get(seat);
        if (home === undefined) continue;
        const frames = [{ opacity: 0, transform: shift(pot, home) }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.9 }, { opacity: 0, transform: 'none' }];
        this.run('win', this.chips(amount, home), frames, { duration: m.slow, delay: at + i * gap, easing: m.easeInOut, fill: 'backwards' }, { copy: true, then: first ? arrived : undefined });
        first = false;
      }
    });
    if (first) arrived();
    // The pot itself is gone from the view (nothing is played any more): a copy with the paid total waits for the last
    // chips to leave, then fades.
    const copy = pot.el.cloneNode(true) as HTMLElement;
    for (const el of [copy, ...copy.querySelectorAll('[data-testid]')]) el.removeAttribute('data-testid');
    const total = copy.querySelector<HTMLElement>('[data-chips]');
    if (total !== null) {
      total.textContent = this.props.format(pots.flat().reduce((n, c) => n + c.amount, 0));
      delete total.dataset.count;
      delete total.dataset.chips;
    }
    copy.classList.add('w-max');
    this.run('win', this.put(copy, pot), [{ opacity: 1 }, { opacity: 0 }], { duration: m.fast, delay: at + (pots.length - 1) * gap + m.slow, fill: 'backwards' }, { copy: true });
  }

  /** M-CHIP-COUNT: only a number whose own element changed value runs, so a change of unit or language never does. */
  private count(before: ReadonlyMap<HTMLElement, number>, events: readonly MotionEvent[]): void {
    const layer = this.layer.current;
    if (layer === null || prefersReducedMotion() || !canAnimate(layer)) return;
    const { slow, easeOut } = motionTokens();
    const newcomers = events.filter((e) => e.t === 'seatIn').map((e) => e.seat);
    for (const el of this.numbers()) {
      const from = before.get(el);
      const to = Number(el.dataset.chips);
      const seat = Number(el.closest<HTMLElement>('[data-fx-seat]')?.dataset.fxSeat ?? -1);
      if (from === undefined || from === to || newcomers.includes(seat)) continue; // another player's stack is not a change
      this.stop((x) => x.tag === 'count' && x.el === el);
      this.countUp(el, from, to, { duration: slow, easing: easeOut });
    }
  }

  private countUp(el: HTMLElement, from: number, to: number, timing: KeyframeAnimationOptions): void {
    // An animation of nothing: the browser's own clock and easing, read once per frame.
    const clock = el.animate(null, timing);
    const compact = el.dataset.compact !== undefined;
    let frame = 0;
    const item: Playing = {
      tag: 'count',
      el,
      stop: () => {
        cancelAnimationFrame(frame);
        clock.cancel();
        delete el.dataset.count;
      },
    };
    this.playing.add(item);
    const draw = () => {
      const p = clock.effect?.getComputedTiming().progress ?? null;
      if (p === null || clock.playState !== 'running') {
        this.playing.delete(item);
        return item.stop();
      }
      el.dataset.count = this.props.format(Math.round(from + (to - from) * p), { compact });
      frame = requestAnimationFrame(draw);
    };
    draw();
  }
}
