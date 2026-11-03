// Seat badge line over revealed cards (R1 close, w5-r1-design-pre 9.1 ⑥b, accessibility.md 1). In layout B the line
// lies over the avatar's bottom edge, and revealed mini cards are centred on the avatar, so the line crosses them: it
// must be drawn above the cards (z = --z-cards, later in the DOM) with opaque chips, or the winner's amount (--good on
// a white card, ≈ 1.6) is hidden — 375x667 6-seat showdown screenshot, House 5. Real-browser hit test: frontend.md.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderI18n } from '../testing/render';
import { fakeView } from '../testing/table-fixtures';
import { Seat } from './Seat';

afterEach(cleanup);

const CHIP_B = ['max-md:h-4', 'max-md:rounded-pill', 'max-md:border', 'max-md:border-border-strong', 'max-md:bg-raised'];

function revealedWinner(state: { reconnecting?: boolean } = {}) {
  const seat = fakeView('showdown').seats.find((s) => s.occupant !== null && !s.occupant.isMe && s.occupant.inHand?.cards)!;
  const occupant = { ...seat.occupant!, connected: state.reconnecting ? false : seat.occupant!.connected };
  renderI18n(<Seat seat={seat.seat} occupant={occupant} isToAct={false} turn={null} turnKey="none" frozen={false} inPlay={false} lastAction={null} isButton isSB isBB={false} wonAmount={1200} />);
  const section = screen.getByTestId(`T-01.seat${seat.seat}`);
  const [avatar, , line] = [...section.children] as HTMLElement[];
  return { seat: seat.seat, section, avatar: avatar!, line: line! };
}

describe('Seat badge line over revealed cards (B)', () => {
  it('is drawn above the revealed cards: the same z (--z-cards) and after them in the DOM', () => {
    const { seat, avatar, line } = revealedWinner();
    const cards = screen.getByTestId(`T-01.seatCards${seat}`);
    expect(avatar.contains(cards)).toBe(true);
    expect(cards.className).toContain('z-(--z-cards)');
    expect(line.className).toContain('z-(--z-cards)');
    expect(line.className).toContain('absolute'); // positioned, so the z applies (A makes it static under the plate)
    expect(cards.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('every chip is opaque (--ink-850 + 1 px --line-strong), the won amount is such a chip in --good', () => {
    const { line } = revealedWinner();
    const items = [...line.children] as HTMLElement[];
    expect(items.map((i) => i.textContent)).toEqual(['SB', '+1,200']);
    for (const item of items) for (const c of CHIP_B) expect(item.className, item.textContent ?? '').toContain(c);
    expect(items[0]!.className).toContain('max-md:text-foreground'); // neutral chips: --text (14.8), not the muted grey
    const won = items[1]!;
    expect(won.className).toContain('text-good');
    expect(won.className).toContain('max-md:px-1.5');
  });

  it('a warn chip (reconnecting) keeps its tone in the text, on the same opaque chip', () => {
    const { line } = revealedWinner({ reconnecting: true });
    const chip = [...line.children].find((n) => /text-warn/.test(n.className)) as HTMLElement | undefined;
    expect(chip).toBeDefined();
    for (const c of CHIP_B) expect(chip!.className).toContain(c);
    expect(chip!.className).not.toContain('max-md:text-foreground');
  });
});
