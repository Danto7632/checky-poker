// Layout C — the live table on a phone held sideways (the `flat` variant; layout.ts FLAT_QUERY). Two things are
// checked here: the numbers that layout.ts, theme.css, tailwind.css and the components' classes share, and what script
// moves between two places when the phone turns (the hand result, the host's invite card, the arena's feed, toasts, the
// full-screen button). How it looks is CSS, which jsdom does not lay out — e2e/tests/landscape.spec.ts measures that.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient, type FakeClient } from '@/session';
import { ArenaTable } from '../arena/ArenaTable';
import { readRepoFile } from '../testing/node-fs';
import { renderI18n, renderRoutes } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';
import { TOAST_BESIDE } from './BottomSlot';
import { FullscreenButton } from './FullscreenButton';
import { C_BLOCK_W, C_BOARD_END, C_BOARD_NARROW, C_BOARD_W, COLUMN_PAD, FELT, FELT_COL_C_MIN, FLAT_QUERY, LAYOUT_A, LAYOUT_C, pillSideC, seatPointC, SIDE_GAP_C, sideInset } from './layout';
import { TableLayout } from './TableLayout';
import { TableScreen } from './TableScreen';
import { useFlat } from './useFlat';

// A viewport that answers only the flat query, and tells its listeners when the phone turns.
let flat = true;
const listeners = new Set<() => void>();
const original = window.matchMedia;
beforeEach(() => {
  flat = true;
  listeners.clear();
  window.matchMedia = ((q: string) => ({
    get matches() {
      return q === FLAT_QUERY ? flat : false;
    },
    media: q,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  vi.restoreAllMocks();
});
const turn = (next: boolean) =>
  act(() => {
    flat = next;
    for (const cb of [...listeners]) cb();
  });

const SPACING_PX = 4; // --spacing = --s-1
const practice = (client: FakeClient) => <TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;

describe('one query, one set of numbers', () => {
  const theme = readRepoFile('frontend/src/styles/theme.css');
  const root = new RegExp(`@media ${FLAT_QUERY.replace(/[()]/g, '\\$&')} \\{\\s*:root \\{([^}]*)\\}`).exec(theme)?.[1] ?? '';

  it('tailwind.css (`flat`, `sideways`) and theme.css (tokens, felt) use layout.ts FLAT_QUERY, and it ends where the side panel begins', () => {
    expect(readRepoFile('frontend/src/styles/tailwind.css').split(`@media ${FLAT_QUERY}`)).toHaveLength(3);
    expect(theme.split(`@media ${FLAT_QUERY}`)).toHaveLength(3);
    expect(FLAT_QUERY).toContain('(max-width: 1023px)');
  });

  it('theme.css repeats layout.ts for layout C', () => {
    expect(root).not.toBe('');
    expect(root).toContain(`--felt-side-gap: ${SIDE_GAP_C}px;`);
    expect(root).toContain(`--hero-min-h: ${FELT.cHero}px;`);
    expect(root).toContain(`--hero-cols: 1fr ${C_BLOCK_W + 8}px 1fr;`);
    expect(root).toContain(`--felt-c-foot: max(${FELT.cFoot}px, var(--safe-bottom));`);
    expect(root).toContain(`--felt-col-c-min: ${FELT_COL_C_MIN}px;`);
    expect(theme).toContain(`--felt-c-min-h: ${FELT.cMinH}px;`);
    expect(theme).toContain(`min-height: calc(var(--felt-c-min-h) + ${FELT.cBelow}px);`);
    expect(theme).toContain(`width: min(var(--felt-cap, 100%), calc(100cqh * ${FELT.cRatio}));`);
  });

  it('the open sizer and the reveal panel never take the felt column under its floor, and never lie on the board', () => {
    for (const name of ['sizer', 'dock']) {
      expect(root, name).toContain(`--${name}-c-pull: min(0px, calc(var(--table-c-w) - var(--${name}-c-w) - var(--felt-col-c-min)));`);
      expect(root, name).toMatch(new RegExp(`--${name}-c-w: min\\([^;]*calc\\(var\\(--table-c-w\\) - var\\(--board-c-end\\)\\)\\);`));
    }
    expect(C_BOARD_END).toBe((FELT_COL_C_MIN + C_BOARD_W) / 2 + 4);
    expect(root).toContain(`--board-c-end: ${C_BOARD_END}px;`);
    expect(root).toContain('--table-c-w: calc(100vw - var(--safe-left) - var(--safe-right));');
    // The arena's column is always there, so it only takes what is spare and lies over nothing.
    expect(root).toContain('--arena-c-w: clamp(160px, calc(var(--table-c-w) - var(--felt-col-c-min)), 280px);');
    expect(readRepoFile('frontend/src/app/arena/SpectatorBar.tsx')).not.toContain('pull');
  });

  it('TableLayout and Seat carry the same numbers as spacing classes', () => {
    renderI18n(<TableLayout hud={null} felt={null} heroCards={null} heroInfo={null} actionBar={null} seatCards seatCount={6} dock />);
    const [column, row, hero] = ['scroll', 'feltRow', 'hero'].map((x) => screen.getByTestId(`T-01.${x}`).className) as [string, string, string];
    expect(column).toContain(`flat:pt-${FELT.cTop / SPACING_PX}`);
    expect(column).toContain('flat:pb-(--felt-c-foot)');
    expect(row).toContain(`flat:pb-${FELT.cBelow / SPACING_PX}`);
    expect(row).toContain('table-felt-row');
    // My area lies over the felt's lower edge and ends where the row's padding does: up by its height and the gap (8).
    expect(hero).toContain(`flat:-mt-${(FELT.cHero + 8) / SPACING_PX}`);
    expect(hero).toContain('flat:h-(--hero-min-h)');
    const body = screen.getByTestId('T-01.body');
    expect(body.className).toContain('flat:flex-row');
    expect(body.dataset.dock).toBe('');
    expect(readRepoFile('frontend/src/app/table/Seat.tsx')).toContain(`flat:w-${C_BLOCK_W / SPACING_PX} flat:flex-row`);
  });

  it('a full table\'s side blocks end short of the board at the felt column\'s floor, and under it with the smaller board', () => {
    // The felt is as wide as the side cap allows; a side block is centred s x W inside it (layout.ts SIDE_GAP).
    const clear = (column: number, board: number) => {
      const row = column - 2 * COLUMN_PAD;
      const s = sideInset(6)!;
      const felt = Math.min(row, (row - SIDE_GAP_C) / (1 - 2 * s));
      const blockEnd = (row - felt) / 2 + s * felt + C_BLOCK_W / 2;
      return (row - board) / 2 - blockEnd;
    };
    expect(clear(FELT_COL_C_MIN, C_BOARD_W)).toBeGreaterThanOrEqual(4);
    expect(clear(640 - 160, C_BOARD_NARROW.w)).toBeGreaterThanOrEqual(4); // a 640 wide phone with the slot beside
    expect(clear(640 - 160, C_BOARD_W)).toBeLessThan(0); // why the smaller board exists
    expect(theme).toContain(`@container (max-width: ${FELT_COL_C_MIN - 2 * COLUMN_PAD - 1}px)`);
    expect(theme).toContain(`--board-card-w: ${C_BOARD_NARROW.card}px;`);
    expect(readRepoFile('frontend/src/app/table/Board.tsx')).toContain('flat:gap-1'); // the gap of 4 in C_BOARD_W
  });

  it('without the reveal panel the body carries no data-dock', () => {
    renderI18n(<TableLayout hud={null} felt={null} heroCards={null} heroInfo={null} actionBar={null} seatCards={false} seatCount={6} />);
    expect(screen.getByTestId('T-01.body').dataset.dock).toBeUndefined();
  });
});

describe('layout C seats', () => {
  it("A's points, with a full table's lower side seats raised clear of my cards", () => {
    for (const count of [2, 3, 4, 5]) expect(LAYOUT_C[count]).toEqual(LAYOUT_A[count]);
    expect(LAYOUT_C[6]?.map(({ x, y }) => [x, y])).toEqual([[50, 104], [6, 64], [12, 14], [50, -4], [88, 14], [94, 64]]);
    expect(seatPointC(1, 6)).toEqual({ x: 6, y: 64 });
    expect(() => seatPointC(6, 6)).toThrow(RangeError);
  });

  it('the bet pill stands between a block and the middle of the felt: under an upper block, over a lower one', () => {
    expect([0, 1, 2, 3, 4, 5].map((position) => pillSideC(position, 6))).toEqual(['above', 'above', 'below', 'below', 'below', 'above']);
    expect([0, 1, 2, 3].map((position) => pillSideC(position, 4))).toEqual(['above', 'above', 'below', 'above']);
    expect([0, 1].map((position) => pillSideC(position, 2))).toEqual(['above', 'below']);
  });
});

describe('useFlat', () => {
  function Probe() {
    return <output data-testid="probe">{String(useFlat())}</output>;
  }

  it('follows the phone turning', () => {
    renderI18n(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('true');
    turn(false);
    expect(screen.getByTestId('probe').textContent).toBe('false');
    turn(true);
    expect(screen.getByTestId('probe').textContent).toBe('true');
  });

  it('a browser without matchMedia is never flat', () => {
    (window as { matchMedia?: unknown }).matchMedia = undefined;
    renderI18n(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('false');
  });
});

describe('the HUD full-screen button', () => {
  const html = document.documentElement;
  let request: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    request = vi.fn(() => Promise.resolve());
    Object.defineProperty(html, 'requestFullscreen', { value: request, configurable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(html, 'requestFullscreen');
    Reflect.deleteProperty(document, 'fullscreenElement');
  });

  it('on a phone held sideways: one tap asks for full screen with the navigation bar hidden, and aria-pressed follows the document', () => {
    renderI18n(<FullscreenButton testId="T-01.fullscreen" />);
    const button = screen.getByTestId('T-01.fullscreen');
    expect(button.getAttribute('aria-label')).toBe('Full screen');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(request).toHaveBeenCalledWith({ navigationUI: 'hide' });
    Object.defineProperty(document, 'fullscreenElement', { value: html, configurable: true });
    act(() => void document.dispatchEvent(new Event('fullscreenchange')));
    expect(screen.getByTestId('T-01.fullscreen').getAttribute('aria-pressed')).toBe('true');
  });

  it('upright or on a desktop there is none (the table menu has the switch)', () => {
    flat = false;
    renderI18n(<FullscreenButton testId="T-01.fullscreen" />);
    expect(screen.queryByTestId('T-01.fullscreen')).toBeNull();
    turn(true);
    expect(screen.getByTestId('T-01.fullscreen')).toBeTruthy();
  });

  it('where the page cannot go full screen (iPhone Safari) there is none either', () => {
    Reflect.deleteProperty(html, 'requestFullscreen');
    renderI18n(<FullscreenButton testId="T-01.fullscreen" />);
    expect(screen.queryByTestId('T-01.fullscreen')).toBeNull();
  });

  it('the practice table and the arena have it in their HUD', () => {
    renderI18n(practice(createFakeClient('practice-my-turn')));
    expect(screen.getByTestId('T-01.fullscreen').closest('header')).not.toBeNull();
    cleanup();
    renderRoutes([{ path: '/arena', element: <ArenaTable client={liveClient('arena')} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} /> }], '/arena');
    expect(screen.getByTestId('A-02.hud').contains(screen.getByTestId('A-02.fullscreen'))).toBe(true);
  });
});

describe('what moves into the column beside the felt', () => {
  it('the hand result: in the slot when flat, back in my area when upright (one copy)', () => {
    renderI18n(practice(createFakeClient('bot-reveal')));
    fireEvent.click(screen.getByTestId('T-02.sheetClose'));
    const result = () => screen.getByTestId('T-02.result');
    expect(screen.getByTestId('T-01.slot').contains(result())).toBe(true);
    expect(screen.getByTestId('T-01.hero').contains(result())).toBe(false);
    turn(false);
    expect(screen.getByTestId('T-01.hero').contains(result())).toBe(true);
    expect(screen.getByTestId('T-01.slot').contains(result())).toBe(false);
    expect(screen.getAllByTestId('T-02.result')).toHaveLength(1);
  });

  it("a host's invite card: in the slot at the open sizer's width (data-wide), so no seat lies under it; upright it floats over the felt", () => {
    const client = createFakeClient('waiting');
    const room = { role: 'host' as const, host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() };
    renderI18n(<TableScreen client={client} room={room} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    const card = () => screen.getByTestId('R-02.card');
    expect(screen.getByTestId('T-01.slot').contains(card())).toBe(true);
    expect(card().dataset.wide).toBe('');
    expect(screen.getByTestId('T-01.slot').className).toContain('flat:has-[[data-sizer],[data-wide]]:w-(--sizer-c-w)');
    turn(false);
    expect(screen.getByTestId('T-01.slot').contains(card())).toBe(false);
    expect(screen.getAllByTestId('R-02.card')).toHaveLength(1);
  });

  it("the arena's feed: in the spectator bar when flat (with the hand result on the felt only), under the felt when upright", () => {
    renderRoutes([{ path: '/arena', element: <ArenaTable client={liveClient('arena')} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} /> }], '/arena');
    const feed = () => screen.getByTestId('A-02.thoughtFeed');
    expect(screen.getByTestId('A-02.spectatorBar').contains(feed())).toBe(true);
    expect(screen.getByTestId('T-01.hero').contains(feed())).toBe(false);
    turn(false);
    expect(screen.getByTestId('A-02.spectatorBar').contains(feed())).toBe(false);
    expect(screen.getByTestId('T-01.hero').contains(feed())).toBe(true);
    expect(screen.getAllByTestId('A-02.thoughtFeed')).toHaveLength(1);
  });
});

describe('toasts beside the column', () => {
  it('a slot that starts above the felt column\'s end stands beside it: the toast goes under the HUD and the felt gives no height', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.testid === 'T-01.slot') return { top: 44, height: 296 } as DOMRect;
      if (this.dataset.testid === 'T-01.scroll') return { top: 44, bottom: 340, height: 296 } as DOMRect;
      return { top: 0, bottom: 0, height: 0 } as DOMRect;
    });
    const root = document.documentElement;
    const { unmount } = renderI18n(practice(createFakeClient('practice-my-turn')));
    expect(root.style.getPropertyValue('--toast-bottom')).toBe(TOAST_BESIDE);
    expect(root.style.getPropertyValue('--slot-extra')).toBe('0px');
    fireEvent.click(screen.getByTestId('T-01.raise'));
    expect(root.style.getPropertyValue('--slot-extra')).toBe('0px'); // an open sizer is wider there, not higher
    unmount();
    expect(root.style.getPropertyValue('--toast-bottom')).toBe('');
  });

  it('a slot under the column (upright) lifts the toast over itself as before', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.testid === 'T-01.slot') return { top: 728, height: 116 } as DOMRect;
      if (this.dataset.testid === 'T-01.scroll') return { top: 48, bottom: 728, height: 680 } as DOMRect;
      return { top: 0, bottom: 0, height: 0 } as DOMRect;
    });
    renderI18n(practice(createFakeClient('practice-my-turn')));
    expect(document.documentElement.style.getPropertyValue('--toast-bottom')).toBe('calc(116px + var(--s-4))');
  });
});
