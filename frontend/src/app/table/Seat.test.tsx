// Marks on a seat (proposals 1, 3, 5 of 2026-12-24). One mark at a time, the most important; it never adds height to
// the block: below 768 px and in a replay it takes the stack's line inside the plate, on a roomy table it hangs under it.
// D / SB / BB is a round token on the avatar, over revealed cards and clear of their suits. Once a showdown is decided,
// the winning cards are lifted and every other card is darkened. Overlaps are measured in a real browser.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Card, Occupant } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { fakeView } from '../testing/table-fixtures';
import { Seat, type SeatProps } from './Seat';

afterEach(cleanup);

const shown = fakeView('showdown').seats.find((s) => s.occupant !== null && !s.occupant.isMe && s.occupant.inHand?.cards)!;
const N = shown.seat;

function seat(over: Partial<SeatProps> = {}, occupant: Partial<Occupant> = {}) {
  cleanup();
  renderI18n(<Seat seat={N} occupant={{ ...shown.occupant!, ...occupant }} isToAct={false} turn={null} turnKey="none" frozen={false} inPlay={false} lastAction={null} isButton={false} isSB={false} isBB={false} wonAmount={null} {...over} />);
  return screen.getByTestId(`T-01.seat${N}`);
}
const mark = () => screen.queryByTestId(`T-01.mark${N}`);
const stack = () => screen.getByTestId(`T-01.seatStack${N}`);

describe('one mark per seat', () => {
  it('the most important one wins; the label still says all of them', () => {
    const folded = { ...shown.occupant!.inHand!, folded: true };
    seat({ wonAmount: 1200, backup: true, leaving: true });
    expect(mark()!.dataset.mark).toBe('won');
    expect(mark()!.textContent).toBe('+1,200');
    expect(seat({ backup: true, leaving: true }, { connected: false }).getAttribute('aria-label')).toMatch(/Reconnecting.*Backup move/);
    expect(mark()!.dataset.mark).toBe('reconnecting');
    seat({ backup: true, leaving: true });
    expect(mark()!.dataset.mark).toBe('leaving');
    seat({ backup: true, inPlay: true }, { inHand: folded });
    expect(mark()!.dataset.mark).toBe('backup');
    seat({ inPlay: true }, { inHand: folded });
    expect(mark()!.dataset.mark).toBe('folded');
    seat({ inPlay: false }, { inHand: folded }); // the hand is over: the stack is what counts again
    expect(mark()).toBeNull();
  });

  it('sits inside the plate, in the stack\'s place, except on a roomy table; `dense` (a replay) keeps it there always', () => {
    const block = seat({ wonAmount: 1200 });
    const plate = stack().parentElement!;
    expect(block.children).toHaveLength(2); // avatar and plate: nothing that could add height
    expect(mark()!.parentElement).toBe(plate);
    expect(stack().className.split(' ')).toEqual(expect.arrayContaining(['hidden', 'roomy:inline']));
    expect(mark()!.className.split(' ')).toEqual(expect.arrayContaining(['roomy:absolute', 'roomy:top-full']));
    seat({ wonAmount: 1200, dense: true });
    expect(stack().className.split(' ')).toContain('hidden');
    expect(stack().className).not.toContain('roomy:');
    expect(mark()!.className).not.toContain('roomy:');
    seat();
    expect(stack().className.split(' ')).not.toContain('hidden');
  });

  it('over the board it hangs under the plate on a high felt only (the winner\'s lines are there), and so does the AI badge', () => {
    seat({ wonAmount: 1200, overBoard: true });
    expect(stack().className.split(' ')).toEqual(expect.arrayContaining(['hidden', 'high:inline']));
    expect(mark()!.className.split(' ')).toEqual(expect.arrayContaining(['high:absolute', 'high:top-full']));
    const block = seat({ overBoard: true }, { bot: { engine: 'llm', provider: 'openai', model: 'gpt-5-mini', label: 'Lena', style: 'tight' } });
    const badge = [...block.querySelectorAll('span.hidden')].map((x) => x.className.split(' '));
    expect(badge).toEqual([expect.arrayContaining(['absolute', 'top-full', 'high:inline-flex'])]);
    expect(badge[0]).not.toContain('roomy:inline-flex');
  });

  it('the two hanging tags are the same, but for when they hang', () => {
    const under = (overBoard: boolean) => {
      seat({ wonAmount: 1200, overBoard });
      return mark()!.className;
    };
    expect(under(true)).toBe(under(false).replaceAll('roomy:', 'high:'));
  });

  it('tones: won = good, reconnecting and backup = warn', () => {
    seat({ wonAmount: 1 });
    expect(mark()!.className).toContain('text-good');
    seat({}, { connected: false });
    expect(mark()!.className).toContain('text-warn');
    seat({ backup: true });
    expect(mark()!.className).toContain('text-warn');
  });
});

describe('D / SB / BB token', () => {
  it.each([
    [{ isButton: true, isSB: true }, 'D'], // heads-up: the button posts the small blind
    [{ isSB: true }, 'SB'],
    [{ isBB: true }, 'BB'],
  ])('%o -> %s, once, above the revealed cards and past their suits', (over, text) => {
    const block = seat(over);
    const tokens = [...block.querySelectorAll('span')].filter((n) => ['D', 'SB', 'BB'].includes(n.textContent ?? '') && n.childElementCount === 0);
    expect(tokens.map((n) => n.textContent)).toEqual([text]);
    const cards = screen.getByTestId(`T-01.seatCards${N}`);
    expect(tokens[0]!.className).toContain('z-(--z-cards)');
    expect(cards.className).toContain('z-(--z-cards)');
    expect(cards.compareDocumentPosition(tokens[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tokens[0]!.className).toContain('-right-5.5');
  });
});

describe('the winning cards', () => {
  it('a card of the winning five is lifted, any other is darkened (never see-through: the avatar is behind it)', () => {
    const [a, b] = shown.occupant!.inHand!.cards!;
    seat({ winning: new Set<Card>([a]) });
    const states = () => [...screen.getByTestId(`T-01.seatCards${N}`).querySelectorAll<HTMLElement>('[data-state]')];
    expect(states().map((c) => c.dataset.state)).toEqual(['win', 'dim']);
    expect(states()[0]!.className).toContain('ring-good');
    expect(states()[1]!.className).toContain('brightness-60');
    expect(states()[1]!.className).not.toMatch(/opacity-/);
    seat({ winning: null });
    expect(states().map((c) => c.dataset.state)).toEqual(['default', 'default']);
    expect(a).not.toBe(b);
  });
});
