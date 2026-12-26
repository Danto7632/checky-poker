// ux37 items 10, 13, 14 at the table: tournament strip / my place / final ranking, Show my cards, reactions.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type ClientSnapshot } from '@/session';
import { renderI18n } from '../testing/render';
import { myPlace, ReactionBubbles, ReactionPicker, ShowCardsButton, TournamentOut, TournamentRanking, TournamentStrip } from './TableModes';

type ReactionLine = NonNullable<ClientSnapshot['reactions']>[number];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function viewOf(scenario: string): PlayerView {
  const v = createFakeClient(scenario).getSnapshot().view;
  if (v === null) throw new Error('no view');
  return v;
}

function outOfTournament(finished: boolean): PlayerView {
  const v = viewOf('tournament');
  const tour = v.room.tournament;
  if (!tour) throw new Error('no tournament');
  return {
    ...v,
    me: { ...v.me, seat: null, status: null },
    room: {
      ...v.room,
      watchers: [{ name: 'Mina', avatarSeed: 7, isMe: true, isHost: false }],
      tournament: { ...tour, finished, running: !finished, places: [{ place: 3, name: 'Mina', kind: 'human' }, { place: 4, name: 'Bot', kind: 'bot' }] },
    },
  } as PlayerView;
}

describe('tournament', () => {
  it('the strip shows level, blinds, next blinds and the level clock', () => {
    renderI18n(<TournamentStrip view={viewOf('tournament')} />);
    const strip = screen.getByTestId('T-10.strip');
    expect(strip.textContent).toContain('Level 2');
    expect(strip.textContent).toContain('Next 150/300');
    expect(strip.textContent).toContain('Next level in 2:05');
  });

  it('no strip in a normal game', () => {
    renderI18n(<TournamentStrip view={viewOf('my-turn')} />);
    expect(screen.queryByTestId('T-10.strip')).toBeNull();
  });

  it('my place once I am out: "You finished 3rd of 6"', () => {
    const v = outOfTournament(false);
    expect(myPlace(v)).toBe(3);
    renderI18n(<TournamentOut view={v} />);
    expect(screen.getByTestId('T-10.out').textContent).toBe('You finished 3rd of 6. You are watching now.');
  });

  it('final ranking: places in order, Play again only for the host', () => {
    const again = vi.fn();
    renderI18n(<TournamentRanking view={outOfTournament(true)} onAgain={again} />);
    const sheet = screen.getByTestId('T-10.ranking');
    expect(sheet.textContent).toMatch(/3rd.*Mina.*4th.*Bot/);
    fireEvent.click(screen.getByTestId('T-10.again'));
    expect(again).toHaveBeenCalledTimes(1);
    cleanup();
    renderI18n(<TournamentRanking view={outOfTournament(true)} onAgain={null} />);
    expect(screen.queryByTestId('T-10.again')).toBeNull();
  });

  it('ja: place line', () => {
    renderI18n(<TournamentOut view={outOfTournament(false)} />, 'ja');
    expect(screen.getByTestId('T-10.out').textContent).toBe('6人中3位でした。ここからは観戦です。');
  });
});

describe('show cards', () => {
  it('only when view.me.canShow', () => {
    const onShow = vi.fn();
    renderI18n(<ShowCardsButton view={viewOf('can-show')} onShow={onShow} />);
    fireEvent.click(screen.getByTestId('T-01.showCards'));
    expect(onShow).toHaveBeenCalledTimes(1);
    cleanup();
    renderI18n(<ShowCardsButton view={viewOf('my-turn')} onShow={onShow} />);
    expect(screen.queryByTestId('T-01.showCards')).toBeNull();
  });
});

describe('reactions', () => {
  it('the picker sends the chosen code; every emoji has a spoken name', () => {
    const onReact = vi.fn();
    renderI18n(<ReactionPicker onReact={onReact} />);
    fireEvent.click(screen.getByTestId('T-01.react'));
    const fire = screen.getByTestId('T-01.react-fire');
    expect(fire.getAttribute('aria-label')).toBe('On fire');
    fireEvent.click(fire);
    expect(onReact).toHaveBeenCalledWith('fire');
  });

  it('new lines pop up at the seat (or the watchers) for about 2 s; old lines are not replayed; bubbles take no touches', () => {
    vi.useFakeTimers();
    const old: ReactionLine[] = [{ id: 1, seat: 0, name: 'Ari', code: 'clap', atMs: 0 }];
    const { rerender } = renderI18n(<ReactionBubbles lines={old} />);
    expect(screen.queryByTestId('T-01.reaction0')).toBeNull();
    const next: ReactionLine[] = [...old, { id: 2, seat: 2, name: 'Bo', code: 'party', atMs: 1 }, { id: 3, seat: null, name: 'Cy', code: 'wow', atMs: 2 }];
    rerender(<ReactionBubbles lines={next} />);
    expect(screen.getByTestId('T-01.reaction2')).toBeTruthy();
    expect(screen.getByTestId('T-01.reactionWatch')).toBeTruthy();
    expect(screen.getByTestId('T-01.reactions').className).toContain('pointer-events-none');
    expect(screen.getByText('Cy: Wow')).toBeTruthy();
    act(() => vi.advanceTimersByTime(2100));
    expect(screen.queryByTestId('T-01.reaction2')).toBeNull();
  });

  it('a bubble sits just above its seat (clamped in the viewport); a newer line on the same seat replaces it', () => {
    const plate = document.createElement('div');
    plate.dataset.testid = 'T-01.seat2';
    plate.getBoundingClientRect = () => ({ left: 100, top: 300, width: 80, height: 40, right: 180, bottom: 340, x: 100, y: 300, toJSON: () => ({}) });
    document.body.appendChild(plate);
    const edge = document.createElement('div');
    edge.dataset.testid = 'T-01.seat4';
    edge.getBoundingClientRect = () => ({ left: -30, top: 5, width: 40, height: 40, right: 10, bottom: 45, x: -30, y: 5, toJSON: () => ({}) });
    document.body.appendChild(edge);
    try {
      const { rerender } = renderI18n(<ReactionBubbles lines={[]} />);
      rerender(<ReactionBubbles lines={[{ id: 1, seat: 2, name: 'Bo', code: 'clap', atMs: 0 }, { id: 2, seat: 4, name: 'Di', code: 'sad', atMs: 0 }]} />);
      const box = screen.getByTestId('T-01.reaction2').parentElement as HTMLElement;
      expect(box.style.left).toBe('140px');
      expect(box.style.top).toBe('300px');
      const clamped = screen.getByTestId('T-01.reaction4').parentElement as HTMLElement;
      expect(clamped.style.left).toBe('24px');
      expect(clamped.style.top).toBe('24px');
      rerender(
        <ReactionBubbles
          lines={[
            { id: 1, seat: 2, name: 'Bo', code: 'clap', atMs: 0 },
            { id: 2, seat: 4, name: 'Di', code: 'sad', atMs: 0 },
            { id: 3, seat: 2, name: 'Bo', code: 'fire', atMs: 1 },
          ]}
        />,
      );
      const now = screen.getAllByTestId('T-01.reaction2');
      expect(now).toHaveLength(1);
      expect(now[0]?.textContent).toContain('\u{1F525}');
    } finally {
      plate.remove();
      edge.remove();
    }
  });

  it('watchers use the watchers chip when it is on screen', () => {
    const chip = document.createElement('div');
    chip.dataset.testid = 'T-01.watchers';
    chip.getBoundingClientRect = () => ({ left: 500, top: 40, width: 100, height: 44, right: 600, bottom: 84, x: 500, y: 40, toJSON: () => ({}) });
    document.body.appendChild(chip);
    try {
      const { rerender } = renderI18n(<ReactionBubbles lines={[]} />);
      rerender(<ReactionBubbles lines={[{ id: 7, seat: null, name: 'Cy', code: 'wow', atMs: 0 }]} />);
      const box = screen.getByTestId('T-01.reactionWatch').parentElement as HTMLElement;
      expect(box.style.left).toBe('550px');
      expect(box.style.top).toBe('40px');
    } finally {
      chip.remove();
    }
  });
});
