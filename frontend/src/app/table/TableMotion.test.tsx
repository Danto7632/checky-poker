// TableMotion on the real TableScreen, with a stand-in layout and Web Animations: what flies, what is only faded under
// reduced motion, that a new view or an unmount leaves nothing behind, and that each sound is asked for once. The
// final state must be in the DOM the moment the view arrives.
import { act, cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, PlayerView } from '@checky/engine/protocol';
import { playEffect } from '../audio/sounds';
import { renderI18n } from '../testing/render';
import { liveClient, patchView, withView, type LiveClient } from '../testing/table-fixtures';
import { parseMs } from '../ui/motion';
import { TableScreen } from './TableScreen';

vi.mock('../audio/sounds', () => ({ playEffect: vi.fn(), playTurnChime: vi.fn() }));

interface Played {
  el: HTMLElement;
  frames: Keyframe[] | null;
  timing: KeyframeAnimationOptions;
  cancelled: boolean;
  /** Ends it the way the browser does. */
  finish: () => void;
}
let played: Played[] = [];
let frames: FrameRequestCallback[] = [];

const TOKENS = { '--dur-instant': '80ms', '--dur-fast': '140ms', '--dur-base': '220ms', '--dur-slow': '320ms', '--stagger': '90ms', '--ease-out': 'ease-out', '--ease-in': 'ease-in', '--ease-in-out': 'ease-in-out', '--ease-land': 'ease' };

beforeEach(() => {
  played = [];
  frames = [];
  for (const [name, value] of Object.entries(TOKENS)) document.documentElement.style.setProperty(name, value);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames[id - 1] = () => undefined;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 } as DOMRect);
  vi.spyOn(HTMLElement.prototype, 'animate').mockImplementation(function (this: HTMLElement, keyframes, timing) {
    const animation = {
      onfinish: null as (() => void) | null,
      playState: 'running',
      effect: { getComputedTiming: () => ({ progress: 0.5 }) },
      cancel: () => {
        entry.cancelled = true;
      },
    };
    const entry: Played = { el: this, frames: keyframes as Keyframe[] | null, timing: timing as KeyframeAnimationOptions, cancelled: false, finish: () => animation.onfinish?.() };
    played.push(entry);
    return animation as unknown as Animation;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.mocked(playEffect).mockClear();
});

const calm = () => vi.stubGlobal('matchMedia', (media: string) => ({ matches: media.includes('reduce'), media, addEventListener: () => undefined, removeEventListener: () => undefined }));
const sounds = () => vi.mocked(playEffect).mock.calls.map(([name]) => name);
/** What is on the motion layer besides its two templates (card back, chip piles). */
const flying = () => [...screen.getByTestId('T-01.motion').children].slice(2) as HTMLElement[];
const moves = () => played.filter((p) => p.frames !== null);
const moving = () => moves().filter((p) => p.frames!.some((f) => f.transform !== undefined && f.transform !== 'none'));

function table(scenario: string) {
  const client = liveClient(scenario);
  const ui = renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
  return { client, ui };
}
const view = (client: LiveClient): PlayerView => client.getSnapshot().view!;
const show = (client: LiveClient, next: PlayerView) => act(() => client.push((s) => withView(s, next)));

/** Seat bets replaced (every other bet cleared) and stacks changed by seat. */
function seats(v: PlayerView, bets: Record<number, number>, stacks: Record<number, number> = {}): PlayerView['seats'] {
  return v.seats.map((s) => {
    const o = s.occupant;
    return o === null || o.inHand === null ? s : { ...s, occupant: { ...o, stack: stacks[s.seat] ?? o.stack, inHand: { ...o.inHand, bet: bets[s.seat] ?? 0 } } };
  });
}
const log = (v: PlayerView, seat: number, type: 'bet' | 'call' | 'raise' | 'check', added: number) => [...v.hand!.actions, { i: v.hand!.actions.length, street: v.hand!.street, seat, type, to: added, added }];
const pots = (v: PlayerView, more: number) => [...v.hand!.pots, { amount: more, eligible: [] }];

// `my-turn`: seat 0 is me on the flop (pots 1,450), seats 3 and 5 have 400 in front, the call is 400.
const myCall = (v: PlayerView) => patchView(v, { seats: seats(v, { 0: 400, 3: 400, 5: 400 }, { 0: 9300 }), hand: { ...v.hand!, turnSeq: 12, toAct: 2, actions: log(v, 0, 'call', 400) }, me: { legal: null } });
const myRaise = (v: PlayerView) => patchView(v, { seats: seats(v, { 3: 1200, 5: 400 }, { 3: 8500 }), hand: { ...v.hand!, turnSeq: 12, actions: log(v, 3, 'raise', 800) } });
/** My call closes the street: every bet is in the pot and the turn card is out. */
const turnCard = (v: PlayerView, board: Card[] = [...v.hand!.board, 'Ad']) =>
  patchView(v, { seats: seats(v, {}, { 0: 9300 }), hand: { ...v.hand!, street: 'TURN', board, turnSeq: 12, pots: pots(v, 1200), actions: log(v, 0, 'call', 400) }, me: { legal: null } });
const newHand = (v: PlayerView, handId = 'next'): PlayerView =>
  patchView(v, {
    seats: seats(v, { 1: 50, 2: 100 }),
    hand: { ...v.hand!, handId, no: 8, street: 'PREFLOP', board: [], pots: [], turnSeq: 1, toAct: 3, actions: v.hand!.actions.slice(0, 2) },
    me: { legal: null },
  });

describe('TableMotion', () => {
  it('opening the table in the middle of a hand plays nothing', () => {
    table('my-turn');
    expect(moves()).toHaveLength(0);
    expect(sounds()).toEqual([]);
  });

  it('M-BET: the pill moves from the seat to its place, the number is final at once, one chip sound', () => {
    const { client } = table('my-turn');
    show(client, myCall(view(client)));
    const pill = within(screen.getByTestId('T-01.place0')).getAllByText('400')[0]!.closest('[data-bet-pill]')!;
    expect(moving().map((p) => p.el)).toEqual([pill]);
    expect(moving()[0]!.timing).toMatchObject({ duration: 220, easing: 'ease-out' });
    expect(screen.getByTestId('T-01.seatStack0').textContent).toBe('9,300');
    expect(sounds()).toEqual(['chip']);
  });

  it('M-BET, a raise: the chips already there stay under the new ones until those land', () => {
    const { client } = table('my-turn');
    show(client, myRaise(view(client)));
    expect(flying().map((el) => el.textContent)).toEqual(['400']);
    for (const p of moves()) act(p.finish);
    expect(flying()).toHaveLength(0);
  });

  it('M-POT and M-BOARD: the bets fly to the pot, the card turns from its back; one sound each', () => {
    const { client } = table('my-turn');
    show(client, turnCard(view(client)));
    expect(screen.getByTestId('T-01.pot').textContent).toContain('2,650');
    expect(screen.getByTestId('T-01.board').getAttribute('aria-label')).toContain('Ace of diamonds');
    const chips = flying().filter((el) => el.textContent !== '');
    expect(chips.map((el) => el.textContent)).toEqual(['400', '400', '400']); // mine never stood on the felt: from my seat
    const backs = flying().filter((el) => el.textContent === '');
    expect(backs).toHaveLength(1);
    expect(sounds()).toEqual(['chip', 'board']);
    for (const p of moves()) act(p.finish);
    expect(flying()).toHaveLength(0);
    expect(sounds()).toEqual(['chip', 'board']);
  });

  it('M-WIN: each pot goes to its winner 150 ms after the last, the pot stays as a silent copy, one win sound', () => {
    const { client } = table('showdown');
    const done = view(client);
    show(client, patchView(done, { room: { phase: 'IN_HAND' }, hand: { ...done.hand!, street: 'RIVER' }, result: null }));
    played = [];
    show(client, done);
    expect(screen.queryByTestId('T-01.pot')).toBeNull(); // the view has no pot between hands
    const chips = moving();
    expect(chips.map((p) => [p.el.textContent, p.timing.delay])).toEqual([
      ['1,250', 0],
      ['1,000', 150],
    ]);
    const pot = flying().at(-1)!;
    expect(pot.textContent).toContain('2,250');
    expect(pot.querySelector('[data-testid]')).toBeNull();
    expect(sounds()).toEqual([]); // not before the chips arrive
    for (const p of moves()) act(p.finish);
    expect(sounds()).toEqual(['win']);
    expect(flying()).toHaveLength(0);
  });

  it('M-DEAL: two backs per dealt seat, 60 ms apart; no face on the layer; one sound when my last card lands', () => {
    const { client } = table('my-turn');
    show(client, newHand(view(client)));
    const backs = flying();
    expect(backs).toHaveLength(12);
    expect(backs.every((el) => el.textContent === '' && el.querySelector('[role="img"]') === null)).toBe(true);
    const leave = moves().filter((p) => p.frames![0]?.opacity === 0);
    expect(leave.map((p) => p.timing.delay)).toEqual(Array.from({ length: 12 }, (_, i) => i * 60));
    // Until it leaves a back is not drawn: nothing else on it may set its opacity before that.
    for (const p of leave) {
      const others = moves().filter((x) => x.el === p.el && x !== p && x.frames!.some((f) => f.opacity !== undefined));
      expect(others.every((x) => x.timing.fill === 'forwards' && Number(x.timing.delay) >= Number(p.timing.delay) + 320)).toBe(true);
    }
    const last = Math.max(...moves().map((p) => Number(p.timing.duration) + Number(p.timing.delay ?? 0)));
    expect(last).toBeLessThanOrEqual(1100);
    expect(sounds()).toEqual([]);
    for (const p of moves()) act(p.finish);
    expect(sounds()).toEqual(['deal']);
    expect(flying()).toHaveLength(0);
  });

  it('M-SEAT-IN: a new player grows in, and their stack does not count up from the last player’s', () => {
    const { client } = table('waiting');
    const v = view(client);
    const free = v.seats.find((s) => s.occupant === null)!.seat;
    const guest = { ...v.seats.find((s) => s.occupant !== null)!.occupant!, name: 'Noa', isMe: false, isHost: false };
    show(client, patchView(v, { seats: v.seats.map((s) => (s.seat === free ? { ...s, occupant: guest } : s)) }));
    expect(moves()).toHaveLength(1);
    expect(moves()[0]!.frames![0]).toEqual({ opacity: 0, transform: 'scale(0.9)' });
    expect(screen.getByTestId(`T-01.place${free}`).contains(moves()[0]!.el)).toBe(true);
    expect(document.querySelectorAll('[data-count]')).toHaveLength(0);
  });

  it('M-CHIP-COUNT: runs over the final text and cleans up; a view with the same numbers runs nothing', () => {
    const { client } = table('my-turn');
    const stack = screen.getByTestId('T-01.seatStack0');
    show(client, myCall(view(client)));
    expect(stack.textContent).toBe('9,300');
    expect(stack.dataset.count).toBe('9,500'); // half-way from 9,700
    cleanup();
    expect(stack.dataset.count).toBeUndefined();
    played = [];
    const again = table('my-turn').client;
    show(again, patchView(view(again), { room: { paused: true } }));
    expect(played).toHaveLength(0);
  });

  it('a new street replaces what is still flying: old copies are gone, nothing is left after unmount', () => {
    const { client, ui } = table('my-turn');
    show(client, newHand(view(client)));
    const deal = moves();
    expect(flying()).toHaveLength(12);
    show(client, newHand(view(client), 'after'));
    expect(deal.every((p) => p.cancelled)).toBe(true);
    expect(flying()).toHaveLength(12);
    const copies = flying();
    ui.unmount();
    // The fixture's speech bubble left with its hand: that fade is the bubble's own (next test).
    expect(played.filter((p) => p.el.dataset.motion !== 'scale').every((p) => p.cancelled)).toBe(true);
    expect(copies.every((el) => !el.isConnected)).toBe(true);
    expect(sounds()).toEqual([]); // a cancelled deal never sounds
  });

  it('M-SPEECH: a bubble that goes leaves a silent copy to fade out, which removes itself', () => {
    const { client } = table('my-turn');
    const bubble = screen.getByTestId('T-01.speech5');
    show(client, myCall(view(client))); // the next action ends the bubble
    expect(screen.queryByTestId('T-01.speech5')).toBeNull();
    const fade = moves().find((p) => p.el.textContent === bubble.textContent)!;
    expect(fade.el.getAttribute('aria-hidden')).toBe('true');
    expect(fade.el.isConnected).toBe(true);
    act(fade.finish);
    expect(fade.el.isConnected).toBe(false);
  });

  it('a bet while cards are still being dealt leaves the deal alone', () => {
    const { client } = table('my-turn');
    show(client, newHand(view(client)));
    const v = view(client);
    show(client, patchView(v, { seats: seats(v, { 1: 50, 2: 100, 3: 100 }), hand: { ...v.hand!, turnSeq: 2, toAct: 4, actions: log(v, 3, 'call', 100) } }));
    expect(flying()).toHaveLength(12);
    expect(sounds()).toEqual(['chip']);
  });

  it('missed views and a hidden tab jump to the final state in silence', () => {
    const { client } = table('my-turn');
    const v = view(client);
    show(client, newHand(v));
    show(client, turnCard(v)); // back in the first hand, a street further: nothing to replay
    expect(flying()).toHaveLength(0);
    vi.mocked(playEffect).mockClear();
    played = [];
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    show(client, newHand(v, 'hidden'));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    act(() => client.push((s) => ({ ...s }))); // the tab is back; the view is the one already on screen
    expect(played).toHaveLength(0);
    expect(sounds()).toEqual([]);
  });

  it('reduced motion: fades only, no copies, no counting, and the same sounds', () => {
    calm();
    const { client } = table('my-turn');
    const v = view(client);
    show(client, turnCard(v));
    expect(sounds()).toEqual(['chip', 'board']);
    show(client, newHand(v));
    for (const p of moves()) act(p.finish);
    expect(sounds()).toEqual(['chip', 'board', 'deal']);
    expect(moves().length).toBeGreaterThan(0);
    expect(moving()).toHaveLength(0);
    expect(moves().every((p) => p.timing.duration === 140 && !p.timing.delay)).toBe(true);
    expect(flying()).toHaveLength(0);
    expect(document.querySelectorAll('[data-count]')).toHaveLength(0);
  });

  it('without layout or Web Animations the sounds still belong to their moments and nothing is animated', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 0, height: 0, left: 0, top: 0 } as DOMRect);
    const { client } = table('my-turn');
    show(client, turnCard(view(client)));
    show(client, newHand(view(client)));
    expect(played).toHaveLength(0);
    expect(sounds()).toEqual(['chip', 'board', 'deal']);
  });
});

it('parseMs reads both units a token can come in', () => {
  expect(parseMs(' 320ms')).toBe(320);
  expect(parseMs('.32s')).toBe(320);
  expect(parseMs('')).toBe(0);
});
