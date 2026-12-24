// Bot seats (3-3 AC-8, AC-11; components 3.3 / 6) and the folded / sitting-out contrast (AC-22 ④, w5-r2-design-pre 3).
// Views come from the fake scenarios (arena: Claude LLM to act with turnMs, GPT folded with a fallback action, two
// rule bots); the Popover commands go through a recording TableActions context.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { defaults } from '@/config';
import { fakeView, renderWithActions, stubActions } from '../testing/table-fixtures';
import { seatTurnClock } from './format';
import { Seat, type SeatProps } from './Seat';

afterEach(cleanup);

const arena = () => fakeView('arena');
function props(seat: number, over: Partial<SeatProps> = {}): SeatProps {
  const v = arena();
  const s = v.seats.find((x) => x.seat === seat)!;
  return {
    seat,
    occupant: s.occupant!,
    isToAct: v.hand?.toAct === seat,
    turn: seatTurnClock(s, v.hand, v.room.settings, defaults),
    turnKey: 'k',
    frozen: false,
    inPlay: true,
    lastAction: null,
    isButton: false,
    isSB: false,
    isBB: false,
    wonAmount: null,
    ...over,
  };
}

describe('AC-8 bot seat display', () => {
  it('LLM bot to act: square avatar with its face + AI tag, "Thinking…", the DV9 ring (turnMs given)', () => {
    const p = props(0);
    expect(p.occupant.bot?.engine).toBe('llm');
    expect(p.turn).toEqual({ remainingMs: 7400, totalMs: defaults.DV9 });
    renderWithActions(<Seat {...p} />);
    const seat = screen.getByTestId('T-01.seat0');
    expect(seat.getAttribute('data-state')).toBe('thinking');
    expect(within(seat).getByText('Thinking').parentElement!.textContent).toBe('Thinking...');
    expect(screen.getByTestId('T-01.turnTimer')).toBeTruthy();
    const avatar = seat.querySelector('.rounded-md[aria-hidden="true"]')!;
    expect(avatar.querySelector('[data-face]')).not.toBeNull();
    expect(avatar.textContent).toBe('AI'); // the mini tag
    expect(seat.getAttribute('aria-label')).toContain('AI · Claude');
  });

  it('LLM bot to act without turnMs: no ring; a rule bot to act: never a ring', () => {
    const p = props(0);
    renderWithActions(<Seat {...p} turn={seatTurnClock({ seat: 0, occupant: p.occupant }, { ...arena().hand!, turnMs: null }, arena().room.settings, defaults)} />);
    expect(screen.queryByTestId('T-01.turnTimer')).toBeNull();
    cleanup();
    const v = arena();
    const rule = v.seats.find((x) => x.occupant?.bot?.engine === 'rule')!;
    const hand = { ...v.hand!, toAct: rule.seat };
    expect(seatTurnClock(rule, hand, v.room.settings, defaults)).toBeNull();
    renderWithActions(<Seat {...props(rule.seat, { isToAct: true, turn: seatTurnClock(rule, hand, v.room.settings, defaults) })} />);
    expect(screen.queryByTestId('T-01.turnTimer')).toBeNull();
    expect(screen.getByText('Thinking').parentElement!.textContent).toBe('Thinking...');
  });

  it('BotBadge: none on a house bot (its label says it), AI "AI · GPT" (tooltip "Runs on the host\'s AI key"), provider-less "AI"', () => {
    renderWithActions(<Seat {...props(2)} />);
    expect(screen.getByTestId('T-01.seat2').textContent).not.toContain('House');
    expect(screen.getByTestId('T-01.seat2').getAttribute('aria-label')).toContain('House');
    cleanup();
    renderWithActions(<Seat {...props(1, { inPlay: false })} />); // folded this hand: "Folded" goes first while it is played
    expect(screen.getByTestId('T-01.seat1').textContent).toContain('AI · GPT');
    cleanup();
    const p = props(1);
    renderWithActions(<Seat {...p} occupant={{ ...p.occupant, bot: { ...p.occupant.bot!, provider: null } }} />);
    const seat = screen.getByTestId('T-01.seat1');
    expect(seat.getAttribute('aria-label')).toContain(', AI');
    expect(seat.textContent).not.toContain('AI · ');
  });

  it('"Backup move" (warn) for a hand with a fallback decision of this seat, in the label too; ja', () => {
    renderWithActions(<Seat {...props(1)} backup />);
    const tag = screen.getByTestId('T-01.backup1');
    expect(tag.textContent).toBe('Backup move');
    expect(screen.getByTestId('T-01.mark1').className).toContain('text-warn');
    expect(screen.getByTestId('T-01.seat1').getAttribute('aria-label')).toContain('Backup move');
    cleanup();
    renderWithActions(<Seat {...props(1)} backup />, stubActions(), 'ja');
    expect(screen.getByTestId('T-01.backup1').textContent).toBe('代わりに判断');
  });

  it('"Leaves after this hand" while a remove waits for the hand end', () => {
    renderWithActions(<Seat {...props(2)} leaving />);
    expect(screen.getByTestId('T-01.leaving2').textContent).toBe('Leaves after this hand');
  });

  it('M-REVEAL: the flip lives on an inner box with the token delay; no flip without a slot', () => {
    renderWithActions(<Seat {...props(2)} reveal={{ i: 1, n: 3 }} />);
    const flip = screen.getByTestId('T-01.seatCards2').firstElementChild as HTMLElement;
    expect(flip.className).toContain('motion-reveal-flip');
    expect(flip.dataset.motion).toBe('flip');
    expect(flip.style.animationDelay).toBe('calc(var(--dur-base) + 1 * var(--stagger))');
    cleanup();
    renderWithActions(<Seat {...props(2)} />);
    expect((screen.getByTestId('T-01.seatCards2').firstElementChild as HTMLElement).className).not.toContain('motion-reveal-flip');
  });
});

describe('AC-11 the host\'s bot Popover', () => {
  it('AI bot: Mute chat · Change model or style · Remove bot -> editBot / removeBot once', () => {
    const actions = stubActions({ role: 'host' });
    renderWithActions(<Seat {...props(0)} menu={{ muted: false, canKick: false, bot: 'llm' }} />, actions);
    fireEvent.click(screen.getByTestId('T-01.seatButton0'));
    const menu = screen.getByTestId('T-01.seatMenu0');
    expect([...menu.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Mute chat', 'Change model or style', 'Remove bot']);
    fireEvent.click(screen.getByTestId('T-01.botRemove0'));
    expect(actions.removeBot).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByTestId('T-01.seatButton0'));
    fireEvent.click(screen.getByTestId('T-01.botChange0'));
    expect(actions.editBot).toHaveBeenCalledWith(0);
  });

  it('house bot: "Change style"; a guest\'s Popover has Mute chat only', () => {
    renderWithActions(<Seat {...props(2)} menu={{ muted: false, canKick: false, bot: 'rule' }} />, stubActions({ role: 'host' }));
    fireEvent.click(screen.getByTestId('T-01.seatButton2'));
    expect(screen.getByTestId('T-01.botChange2').textContent).toBe('Change style');
    cleanup();
    renderWithActions(<Seat {...props(2)} menu={{ muted: false, canKick: false, bot: null }} />, stubActions({ role: 'guest' }));
    fireEvent.click(screen.getByTestId('T-01.seatButton2'));
    expect([...screen.getByTestId('T-01.seatMenu2').querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Mute chat']);
  });
});

// AC-22 ④: only the avatar picture dims; name --text-muted, stack --text-subtle; cards, D, rings and chips stay at 1.
describe('AC-22 ④ folded / sitting-out contrast', () => {
  it.each([
    ['folded', { status: 'ACTIVE' as const, folded: true }, 'opacity-50', 'Folded'],
    ['sitting out', { status: 'SITTING_OUT' as const, folded: false }, 'opacity-60', 'Sitting out'],
  ])('%s: section without opacity, the picture dimmed, the plate a tone quieter, the chip in words', (_, st, dim, chip) => {
    const p = props(1);
    const occupant = { ...p.occupant, status: st.status, inHand: { ...p.occupant.inHand!, folded: st.folded, cards: ['8d', '8s'] as ['8d', '8s'] } };
    renderWithActions(<Seat {...p} occupant={occupant} isToAct={false} turn={null} isButton />);
    const section = screen.getByTestId('T-01.seat1');
    expect(section.className.split(' ').filter((c) => c.startsWith('opacity-'))).toEqual([]);
    const picture = section.querySelector('.rounded-md[aria-hidden="true"]')!;
    expect(picture.getAttribute('class')).toContain(dim);
    expect(screen.getByTestId('T-01.seatName1').className).toContain('text-muted-foreground');
    expect(screen.getByTestId('T-01.seatStack1').className).toContain('text-subtle');
    // No dimmed ancestor between the section and the revealed cards, the D button or the chips.
    const cards = screen.getByTestId('T-01.seatCards1');
    for (let el: HTMLElement | null = cards; el !== null && el !== section; el = el.parentElement) expect(el.className).not.toMatch(/\bopacity-/);
    const d = [...section.querySelectorAll('span')].find((n) => n.textContent === 'D')!;
    for (let el: HTMLElement | null = d; el !== null && el !== section; el = el.parentElement) expect(el.className).not.toMatch(/\bopacity-/);
    expect(section.textContent).toContain(chip);
  });

  it('an active seat keeps the normal plate (name --text, stack --text-muted) and an undimmed picture', () => {
    renderWithActions(<Seat {...props(2)} />);
    expect(screen.getByTestId('T-01.seatName2').className).not.toContain('text-muted-foreground');
    expect(screen.getByTestId('T-01.seatStack2').className).toContain('text-muted-foreground');
    expect(screen.getByTestId('T-01.seat2').querySelector('.rounded-md[aria-hidden="true"]')!.getAttribute('class')).not.toMatch(/opacity-/);
  });
});
