// What the felt shows once a hand is decided (WinBanner, the winning five) and the chip piles, on the real TableScreen
// with the fake scenarios; and the two rules behind them (format.winOf, format.chipLevel).
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Card, PlayerView } from '@checky/engine/protocol';
import { renderI18n } from '../testing/render';
import { editedClient, fakeView, withView } from '../testing/table-fixtures';
import { cardState, CHIP_LEVELS, chipLevel, winOf } from './format';
import { TableScreen } from './TableScreen';

afterEach(cleanup);

function table(edit: (v: PlayerView) => PlayerView, lang: 'en' | 'ja' = 'en') {
  const client = editedClient('showdown', (snap) => withView(snap, edit(snap.view!)));
  renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />, lang);
}
const states = (testId: string) => [...screen.getByTestId(testId).querySelectorAll<HTMLElement>('[data-state]')].map((c) => c.dataset.state);

const view = fakeView('showdown');
const result = view.result!;
const winner = result.pots[0]!.winners[0]!;
const best5 = result.showdown.find((s) => s.seat === winner)!.best5;

describe('the decided hand on the felt', () => {
  it('the winner, the amount and the hand stand where the pot was, hidden from assistive tech', () => {
    table((v) => v);
    const banner = screen.getByTestId('T-01.win');
    expect(screen.queryByTestId('T-01.pot')).toBeNull();
    expect(banner.getAttribute('aria-hidden')).toBe('true');
    const name = view.seats[winner]!.occupant!;
    expect(banner.firstElementChild!.textContent).toMatch(name.isMe ? /^You win [\d,]+$/ : new RegExp(`^${name.name} wins [\\d,]+$`));
    expect(banner.children).toHaveLength(2);
  });

  it.each([
    ['en', / wins [\d,]+$/],
    ['ja', /が[\d,]+を獲得$/],
  ] as const)('%s: a long name is a box of its own, so it is cut and the amount is not', (lang, rest) => {
    const long = 'Professor Owl 12';
    table((v) => ({ ...v, seats: v.seats.map((s) => (s.seat === winner ? { ...s, occupant: { ...s.occupant!, name: long, isMe: false } } : s)) }), lang);
    const line = screen.getByTestId('T-01.win').firstElementChild!;
    expect(line.textContent).toMatch(new RegExp(`^${long}${rest.source}`));
    const name = [...line.children].find((x) => x.textContent === long)!;
    expect(name.className).toBe('truncate');
    expect(name.nextElementSibling!.className).toBe('whitespace-pre'); // on the box itself: a <p> always wraps (tokens.css)
  });

  it('exactly the winning five stand out: on the board, in the hands shown and in mine', () => {
    table((v) => v);
    const board = view.hand!.board;
    expect(states('T-01.board')).toEqual(board.map((c) => (best5.includes(c) ? 'win' : 'dim')));
    expect(states('T-01.board').filter((s) => s === 'win').length + states(`T-01.seatCards${winner}`).filter((s) => s === 'win').length).toBe(5);
    if (view.me.holeCards) expect(states('T-01.holeCards')).toEqual(view.me.holeCards.map((c) => (best5.includes(c) ? 'win' : 'dim')));
  });

  it('won without a showdown: the banner has no hand and no card is marked', () => {
    table((v) => ({ ...v, result: { ...v.result!, showdown: [] } }));
    expect(screen.getByTestId('T-01.win').children).toHaveLength(1);
    expect(new Set(states('T-01.board'))).toEqual(new Set(['default']));
  });

  it('while the hand is played nothing is marked', () => {
    cleanup();
    const client = editedClient('practice-my-turn', (snap) => snap);
    renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    expect(screen.queryByTestId('T-01.win')).toBeNull();
    expect(states('T-01.board')).not.toContain('win');
    expect(states('T-01.holeCards')).toEqual(['default', 'default']);
  });
});

describe('winOf', () => {
  const none = () => null;
  it('the main pot decides who won; the amount is what they got from every pot', () => {
    expect(winOf([{ winners: [2], shares: [900] }, { winners: [4], shares: [500] }], none)).toEqual({ seats: [2], amount: 900, cards: null });
    expect(winOf([{ winners: [2], shares: [900] }, { winners: [2], shares: [500] }], none)).toMatchObject({ amount: 1400 });
  });
  it('a tie: both winners, both shares, both hands', () => {
    const hands: Record<number, Card[]> = { 1: ['As', 'Kd', 'Qc', 'Jh', 'Ts'], 3: ['Ah', 'Kd', 'Qc', 'Jh', 'Ts'] };
    const win = winOf([{ winners: [1, 3], shares: [451, 450] }], (s) => hands[s]!)!;
    expect(win.amount).toBe(901);
    expect([...win.cards!].sort()).toEqual(['Ah', 'As', 'Jh', 'Kd', 'Qc', 'Ts']);
    expect([cardState('As', win.cards), cardState('2c', win.cards), cardState('2c', null)]).toEqual(['win', 'dim', 'default']);
  });
  it('no pot: nobody won', () => {
    expect(winOf([], none)).toBeNull();
  });
});

describe('chip piles', () => {
  it('grow with the amount in big blinds and never past the tallest', () => {
    expect([50, 100, 101, 250, 550, 1480, 5920, 10_000, 1_000_000].map((n) => chipLevel(n, 100))).toEqual([1, 1, 2, 3, 4, 5, 7, 8, CHIP_LEVELS]);
    expect(chipLevel(500, 200)).toBe(chipLevel(250, 100)); // the same bet at twice the blinds
    expect(chipLevel(250, null)).toBe(chipLevel(250, 100)); // no blinds known
  });
  it('the pot and every bet show one; the number beside it is the text', () => {
    const client = editedClient('my-turn', (snap) => snap);
    renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    const pills = [...document.querySelectorAll('[data-bet-pill]')];
    expect(pills.length).toBeGreaterThan(0);
    for (const box of [screen.getByTestId('T-01.pot'), ...pills]) {
      const pile = box.querySelector('[data-chip-level]')!;
      expect(pile.getAttribute('aria-hidden')).toBe('true');
      expect(pile.querySelectorAll('g')).toHaveLength(Number(pile.getAttribute('data-chip-level')));
    }
  });
});
