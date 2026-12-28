// TableScreen with Phillip's fake scenarios (A-SES-FAKE): the practice states of ui-spec T-01 — my turn, No limit,
// pause pending / paused, engine alert, showdown + countdown, sitting out, loading — plus the practice menu.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import { readRepoFile } from '../testing/node-fs';
import { renderI18n } from '../testing/render';
import { editedClient, fakeView, liveClient, sittingOutClient, withView } from '../testing/table-fixtures';
import { Toaster } from '../ui/Toast';
import { B_PLACES, COLUMN_PAD, EDGE_SLACK, FELT, feltCap, FLAT_QUERY, LAYOUT_A, pillAnchorA, screenPosition, SIDE_GAP, sideInset, TALL } from './layout';
import { Seat } from './Seat';
import { TableLayout } from './TableLayout';
import { TableScreen } from './TableScreen';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/**
 * practice-busted (Phillip's fake for the R0-L3 state: PAUSED, my stack 0, SITTING_OUT, canRefill) with a single bot
 * left, so fewer than two seats have chips — the refill must still be offered, not "Waiting for players".
 */
function headsUpBustedClient(): FakeClient {
  const base = createFakeClient('practice-busted');
  const snap = base.getSnapshot();
  const v = snap.view!;
  let bots = 0;
  const seats = v.seats.map((s) => {
    if (s.occupant === null || s.occupant.isMe) return s;
    bots += 1;
    return bots > 1 ? { ...s, occupant: null } : s;
  });
  // One stable snapshot object: useSyncExternalStore re-renders forever if getSnapshot returns a new one each call.
  const headsUp = { ...snap, view: { ...v, seats } };
  return { ...base, getSnapshot: () => headsUp };
}

function setup(scenario: string, client: FakeClient = createFakeClient(scenario)) {
  const onLeave = vi.fn();
  const onRestart = vi.fn();
  const onLiveOdds = vi.fn();
  renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={onLiveOdds} onLeave={onLeave} onRestart={onRestart} />);
  const count = (method: string) => client.calls.filter((c) => c.method === method).length;
  return { client, onLeave, onRestart, onLiveOdds, count };
}

describe('TableScreen (practice)', () => {
  it('practice-my-turn: practice HUD chip, action bar from legal, my turn ring (60 s)', () => {
    setup('practice-my-turn');
    expect(screen.getByTestId('T-01.roomChip').textContent).toBe('Practice · 50/100');
    expect(screen.getByTestId('T-01.call').textContent).toContain('Call 100');
    expect(screen.getByTestId('T-01.raise')).toBeTruthy();
    expect(screen.getByText('Your turn').textContent).toMatch(/Your turn · \d+s/);
    expect(within(screen.getByTestId('T-01.seat0')).getByTestId('T-01.turnTimer')).toBeTruthy();
    expect(screen.getByTestId('T-01.seat0').getAttribute('aria-label')).toMatch(/^Seat 1, .+, [\d,]+ chips, to act, \d+ seconds left$/);
  });

  it('practice-no-limit: no TurnTimer anywhere, "Your turn" only, no seconds in the seat label', () => {
    setup('practice-no-limit');
    expect(screen.queryAllByTestId('T-01.turnTimer')).toHaveLength(0);
    expect(screen.getByText('Your turn').textContent).toBe('Your turn');
    expect(screen.getByTestId('T-01.seat0').getAttribute('aria-label')).toMatch(/, to act$/);
  });

  it('practice-pausing: pending HUD with Keep playing -> resume()', () => {
    const { count } = setup('practice-pausing');
    expect(screen.getByTestId('T-01.pauseControl').dataset.state).toBe('pending');
    fireEvent.click(screen.getByTestId('T-01.pauseButton'));
    expect(count('resume')).toBe(1);
    expect(count('pause')).toBe(0);
  });

  it('practice-paused: "Paused" pill + Resume, last result still shown (F-JN-05)', () => {
    const { count } = setup('practice-paused');
    expect(screen.getByTestId('T-01.pausedPill').textContent).toContain('Paused');
    expect(screen.getByTestId('T-02.result')).toBeTruthy();
    fireEvent.click(screen.getByTestId('T-01.resumePill'));
    expect(count('resume')).toBe(1);
  });

  // R0-L3 + R0-L25 (V5): stopped on my empty stack, the slot's T-06 card is the one visible refill button — none in
  // the HUD, the felt or my area, no Resume anywhere, P does nothing; the menu sheet has one refill row with the
  // "free, as many times as you like" sentence. Heads-up too: the card, not "Waiting for players".
  it.each([false, true])('practice-busted (headsUp=%s): one visible "Get chips again" (the T-06 card) -> refill(); one in the sheet', async (headsUp) => {
    const { count } = setup('practice-busted', headsUp ? headsUpBustedClient() : undefined);
    expect(screen.getAllByRole('button', { name: 'Get chips again' })).toHaveLength(1);
    expect(within(screen.getByTestId('T-01.slot')).getByTestId('T-06.refill')).toBeTruthy();
    expect(screen.getByTestId('T-06.card').textContent).toContain('Paused'); // the pill's words, now on the card
    expect(screen.queryByTestId('T-01.pauseControl')).toBeNull();
    expect(screen.queryByTestId('T-01.pausedPill')).toBeNull();
    expect(screen.queryByTestId('T-01.refillPill')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
    expect(screen.queryByTestId('T-01.sitIn')).toBeNull();
    fireEvent.keyDown(window, { key: 'p' }); // P would send a RESUME the engine drops: it does nothing here
    fireEvent.click(screen.getByTestId('T-06.refill'));
    expect(count('refill')).toBe(1);
    expect(count('resume')).toBe(0);
    expect(count('pause')).toBe(0);
    expect(count('sit')).toBe(0);
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).queryByTestId('T-05.resume')).toBeNull();
    expect(within(sheet).getAllByRole('button', { name: 'Get chips again' })).toHaveLength(1);
    const row = within(sheet).getByTestId('T-05.refill');
    const body = document.getElementById(row.getAttribute('aria-describedby') ?? '');
    expect(body?.textContent).toBe('Get 10,000 chips again — free, as many times as you like.');
    await act(async () => {
      fireEvent.click(row);
    });
    expect(count('refill')).toBe(2);
    expect(count('resume')).toBe(0);
  });

  it('alert (E-ENG-INVARIANT): voided-hand screen with Resume, Start again and Leave — never "room closed"', () => {
    const { count, onRestart, onLeave } = setup('alert');
    const alert = screen.getByTestId('T-01.alert');
    expect(alert.textContent).toContain('Something went wrong, so we cancelled this hand');
    expect(alert.textContent).not.toMatch(/closed/i);
    fireEvent.click(screen.getByTestId('T-01.alertResume'));
    expect(count('resume')).toBe(1);
    fireEvent.click(screen.getByTestId('T-01.alertRestart'));
    expect(onRestart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('T-01.alertLeave'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(screen.getByText('E-ENG-INVARIANT')).toBeTruthy();
  });

  it('showdown: result panel and "Next hand in 5" with Pause next to it', () => {
    const { count } = setup('showdown');
    expect(screen.getByTestId('T-02.result')).toBeTruthy();
    expect(screen.getByTestId('T-01.countdown').textContent).toContain('Next hand in 5');
    fireEvent.click(screen.getByTestId('T-01.pauseCountdown'));
    expect(count('pause')).toBe(1);
  });

  it('sitting-out: the slot card with Sit back in -> sit("in")', () => {
    const { count, client } = setup('sitting-out', sittingOutClient());
    fireEvent.click(screen.getByTestId('T-01.sitIn'));
    expect(count('sit')).toBe(1);
    expect(client.calls.find((c) => c.method === 'sit')?.args).toEqual(['in']);
  });

  it('keyboard P pauses while running', () => {
    const { count } = setup('practice-my-turn');
    fireEvent.keyDown(window, { key: 'p' });
    expect(count('pause')).toBe(1);
  });

  it('shortcuts are off behind the Leave confirmation (focus on Stay) and work again once it closes (review M2)', async () => {
    const { count } = setup('practice-my-turn');
    fireEvent.click(screen.getByTestId('T-01.leave'));
    await screen.findByTestId('T-01.leaveDialog');
    const stay = document.activeElement;
    expect(stay?.textContent).toBe('Stay');
    for (const key of ['f', 'c', 'r', 'p']) fireEvent.keyDown(stay ?? window, { key });
    expect(count('act')).toBe(0);
    expect(count('pause')).toBe(0);
    await act(async () => {
      fireEvent.click(screen.getByText('Stay'));
    });
    expect(screen.queryByTestId('T-01.leaveDialog')).toBeNull();
    await act(async () => {
      fireEvent.keyDown(window, { key: 'f' });
    });
    expect(count('act')).toBe(1);
  });

  it('shortcuts are off while the menu sheet is open, including keys typed inside it (review M2)', async () => {
    const { count } = setup('practice-my-turn');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    fireEvent.keyDown(window, { key: 'f' });
    fireEvent.keyDown(within(sheet).getByTestId('T-05.leave'), { key: 'c' });
    fireEvent.keyDown(sheet, { key: 'p' });
    expect(count('act')).toBe(0);
    expect(count('pause')).toBe(0);
  });

  it('practice menu: room facts, play-money line, Game section with Pause, Live odds and Bot chatter', async () => {
    const { count, onLiveOdds } = setup('practice-my-turn');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(sheet.textContent).toContain('Blinds 50/100');
    expect(sheet.textContent).toContain('Starting chips 10,000');
    expect(sheet.textContent).toContain('Time per turn 60s');
    expect(sheet.textContent).toContain('Chips are play money — no cash value');
    expect(sheet.textContent).not.toMatch(/Lock room|Copy invite|Remove/);
    fireEvent.click(within(sheet).getByTestId('T-05.chatter'));
    expect(count('setOption')).toBe(1);
    fireEvent.click(within(sheet).getByTestId('T-05.liveOdds'));
    expect(onLiveOdds).toHaveBeenCalledWith(true);
    fireEvent.click(within(sheet).getByTestId('T-05.pause'));
    expect(count('pause')).toBe(1);
  });

  it('No-limit menu shows "Time per turn: No limit"', async () => {
    setup('practice-no-limit');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect((await screen.findByTestId('T-05.sheet')).textContent).toContain('Time per turn: No limit');
  });

  it('view === null: nothing for 300 ms, then seat skeletons', () => {
    vi.useFakeTimers();
    const base = createFakeClient('practice-my-turn');
    const empty = { ...base.getSnapshot(), view: null };
    const client: FakeClient = { ...base, getSnapshot: () => empty };
    setup('practice-my-turn', client);
    const loading = screen.getByTestId('T-01.loading');
    expect(loading.querySelector('[data-testid="T-01.felt"]')).toBeNull();
    act(() => vi.advanceTimersByTime(300));
    expect(loading.querySelector('[data-testid="T-01.felt"]')).toBeTruthy();
  });

  it('Leave outside a live hand leaves at once; inside one asks first with Stay focused', async () => {
    const paused = setup('practice-paused');
    fireEvent.click(screen.getByTestId('T-01.leave'));
    expect(paused.onLeave).toHaveBeenCalledTimes(1);
    cleanup();
    const live = setup('practice-my-turn');
    fireEvent.click(screen.getByTestId('T-01.leave'));
    expect(await screen.findByTestId('T-01.leaveDialog')).toBeTruthy();
    expect(live.onLeave).not.toHaveBeenCalled();
    expect(screen.getByText('Leave the table?')).toBeTruthy();
  });
});

/** A practice-my-turn client where the turn has passed to someone else (I am still in the hand). */
function waitingInHandClient(): FakeClient {
  const base = createFakeClient('practice-my-turn');
  const snap = base.getSnapshot();
  const v = snap.view!;
  const other = v.seats.find((x) => x.occupant !== null && !x.occupant.isMe)!.seat;
  const next = { ...snap, view: { ...v, me: { ...v.me, legal: null }, hand: { ...v.hand!, toAct: other } } };
  return { ...base, getSnapshot: () => next };
}

/** The `refill` scenario after its offer lapsed: still sitting out at 0 chips, no refill on offer. */
function missedClient(): FakeClient {
  const base = createFakeClient('refill');
  const snap = base.getSnapshot();
  const next = { ...snap, view: { ...snap.view!, me: { ...snap.view!.me, canRefill: false } } };
  return { ...base, getSnapshot: () => next };
}

describe('bottom slot and felt centre (W5 R0-2 R0-L19, MS-R0-3 D4 / O1 / O2)', () => {
  it.each([
    ['practice-my-turn', 'act', 'T-01.actionBar'],
    ['waiting-in-hand', 'pre', 'T-01.preAction'],
    ['showdown', 'next', 'T-01.countdown'],
    ['practice-paused', 'next', 'T-01.pausedPill'],
    ['refill', 'next', 'T-06.card'],
    ['practice-busted', 'next', 'T-06.card'],
    ['sitting-out', 'next', 'T-01.sitOut'],
    ['missed', 'next', 'T-06.missed'],
    ['waiting', 'empty', null],
  ] as const)('%s -> slot mode %s with %s inside it', (scenario, mode, inside) => {
    const client =
      scenario === 'waiting-in-hand' ? waitingInHandClient() : scenario === 'missed' ? missedClient() : scenario === 'sitting-out' ? sittingOutClient() : undefined;
    setup(scenario === 'waiting-in-hand' ? 'practice-my-turn' : scenario === 'missed' ? 'refill' : scenario, client);
    const slot = screen.getByTestId('T-01.slot');
    expect(slot.dataset.mode).toBe(mode);
    if (inside === null) expect(slot.textContent).toBe('');
    else expect(within(slot).getByTestId(inside)).toBeTruthy();
  });

  // D4: nothing pressable may sit on the felt, where the board cards drew over the pill's button.
  it.each(['showdown', 'practice-paused', 'practice-busted', 'refill', 'sitting-out'])('%s: no button on the felt; the next-step buttons are in the slot', (scenario) => {
    setup(scenario, scenario === 'sitting-out' ? sittingOutClient() : undefined);
    expect(screen.getByTestId('T-01.felt').querySelectorAll('button')).toHaveLength(0);
    expect(within(screen.getByTestId('T-01.slot')).getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('a card replaces the pill (no second Resume/Pause next to it) and carries its words: "Next hand in 5" in the refill window', () => {
    setup('refill');
    expect(screen.queryByTestId('T-01.countdown')).toBeNull();
    expect(screen.getByTestId('T-06.card').textContent).toContain('Next hand in 5');
  });

  // O2: between hands the pot is already shared out — no leftover "POT" for revealed top-seat badges to run into.
  it('the pot shows on the felt while the hand is played and not between hands or paused', () => {
    setup('practice-my-turn');
    expect(within(screen.getByTestId('T-01.felt')).getByTestId('T-01.pot').textContent).toMatch(/^Pot/i);
    cleanup();
    setup('showdown');
    expect(screen.queryByTestId('T-01.pot')).toBeNull();
    cleanup();
    setup('practice-paused');
    expect(screen.queryByTestId('T-01.pot')).toBeNull();
  });

  it('pot and board are one felt-centre box: the pot hangs off the board top, the board is anchored at (50 %, 56 %)', () => {
    setup('practice-my-turn');
    const board = screen.getByTestId('T-01.board');
    const centre = board.parentElement!;
    expect(centre.style.left).toBe('50%');
    expect(centre.style.top).toBe('56%');
    expect(centre.contains(screen.getByTestId('T-01.pot'))).toBe(true);
  });
});

describe('table toasts sit above the bottom slot and never take a click (R0-L18, MS-R0-3 D5)', () => {
  /** A ResizeObserver stand-in that records its callback so a test can report a new size. */
  function stubResizeObserver() {
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly cb: () => void) {
          observers.push(() => this.cb());
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    return { fire: () => observers.forEach((o) => o()) };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('--toast-bottom = slot height + 16 px, follows the slot (an opened BetSizer) and is removed with the table', () => {
    const ro = stubResizeObserver();
    let height = 112;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: this.dataset.testid === 'T-01.slot' ? height : 0 } as DOMRect;
    });
    const root = document.documentElement;
    const { unmount } = renderI18n(<TableScreen client={createFakeClient('practice-my-turn')} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    expect(root.style.getPropertyValue('--toast-bottom')).toBe('calc(112px + var(--s-4))');
    expect(root.dataset.tableToasts).toBe('');
    fireEvent.click(screen.getByTestId('T-01.raise'));
    height = 236; // the BetSizer opened inside the slot
    act(() => ro.fire());
    expect(root.style.getPropertyValue('--toast-bottom')).toBe('calc(236px + var(--s-4))');
    unmount();
    expect(root.style.getPropertyValue('--toast-bottom')).toBe('');
    expect(root.dataset.tableToasts).toBeUndefined();
  });

  it('an open sizer that makes the slot taller hands its extra height to the felt (--slot-extra) and shows my cards', () => {
    const ro = stubResizeObserver();
    let height = 116;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: this.dataset.testid === 'T-01.slot' ? height : 0 } as DOMRect;
    });
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal('getComputedStyle', (el: Element, pseudo?: string) => ((el as HTMLElement).dataset.testid === 'T-01.slot' ? { minHeight: '116px' } : real(el, pseudo)));
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(700);
    const root = document.documentElement;
    const { unmount } = renderI18n(<TableScreen client={createFakeClient('practice-my-turn')} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
    const column = screen.getByTestId('T-01.scroll');
    column.scrollTop = 12;
    expect(root.style.getPropertyValue('--slot-extra')).toBe('0px');
    fireEvent.click(screen.getByTestId('T-01.raise'));
    height = 216;
    act(() => ro.fire());
    expect(root.style.getPropertyValue('--slot-extra')).toBe('100px');
    expect(column.scrollTop).toBe(700);
    fireEvent.click(screen.getByTestId('T-01.sizerBack'));
    height = 116;
    act(() => ro.fire());
    expect(root.style.getPropertyValue('--slot-extra')).toBe('0px');
    expect(column.scrollTop).toBe(12); // back where it was
    unmount();
    expect(root.style.getPropertyValue('--slot-extra')).toBe('');
    expect(readRepoFile('frontend/src/styles/theme.css').match(/- var\(--slot-extra, 0px\)/g)).toHaveLength(2); // A and B
  });

  it('the Toaster offsets by --toast-bottom (24 px + safe area off the table), and table toasts are click-through', () => {
    const toast = readRepoFile('frontend/src/app/ui/Toast.tsx');
    expect(toast).toContain("const BOTTOM = 'var(--toast-bottom, calc(var(--s-6) + env(safe-area-inset-bottom)))';");
    expect(toast).toMatch(/offset=\{\{ bottom: BOTTOM \}\}/);
    expect(toast).toMatch(/mobileOffset=\{\{ bottom: BOTTOM \}\}/);
    const theme = readRepoFile('frontend/src/styles/theme.css').replace(/\s+/g, ' ');
    expect(theme).toContain(':root[data-table-toasts] [data-sonner-toaster], :root[data-table-toasts] [data-sonner-toast] { pointer-events: none; }');
  });
});

// D-R3-2 (MS-R0-3 run 3): below 768 the sheet covers the action bar, so a row that left it open ran my turn clock out
// behind it (Keep playing did). Every state row acts once and closes the sheet, and focus goes back to the menu
// button that opened it (components.md 1.8) instead of <body>.
describe('menu state rows close the sheet (T-05, lead review 4 D-R3-2)', () => {
  /** Opens the menu the way a keyboard user does: focus on the menu button, then press it. */
  async function openMenu() {
    const menu = screen.getByTestId('T-01.menu');
    menu.focus();
    fireEvent.click(menu);
    return { menu, sheet: await screen.findByTestId('T-05.sheet') };
  }

  it.each([
    ['practice-my-turn', 'T-05.pause', 'pause'],
    ['practice-pausing', 'T-05.keepPlaying', 'resume'],
    ['practice-paused', 'T-05.resume', 'resume'],
    ['practice-busted', 'T-05.refill', 'refill'],
  ] as const)('%s: %s -> %s() once, the sheet is gone and focus is back on the menu button', async (scenario, row, method) => {
    const { count } = setup(scenario);
    const { menu, sheet } = await openMenu();
    expect(document.activeElement).not.toBe(menu); // focus moved into the sheet
    await act(async () => {
      fireEvent.click(within(sheet).getByTestId(row));
    });
    expect(count(method)).toBe(1);
    expect(screen.queryByTestId('T-05.sheet')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(menu));
  });

  it('Esc and the close button also give focus back to the menu button', async () => {
    setup('practice-my-turn');
    for (const close of [(sheet: HTMLElement) => fireEvent.keyDown(sheet, { key: 'Escape' }), (sheet: HTMLElement) => fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))]) {
      const { menu, sheet } = await openMenu();
      await act(async () => close(sheet));
      expect(screen.queryByTestId('T-05.sheet')).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(menu));
    }
  });

  it('Leave table during a hand: the sheet is gone, the Leave confirmation asks and keeps focus on Stay', async () => {
    const { onLeave } = setup('practice-my-turn');
    const { menu, sheet } = await openMenu();
    const menuFocused = vi.fn();
    menu.addEventListener('focus', menuFocused);
    await act(async () => {
      fireEvent.click(within(sheet).getByTestId('T-05.leave'));
    });
    expect(screen.queryByTestId('T-05.sheet')).toBeNull();
    expect(await screen.findByTestId('T-01.leaveDialog')).toBeTruthy();
    await act(async () => new Promise((r) => setTimeout(r, 20))); // the sheet's close-focus step has run
    expect(document.activeElement?.textContent).toBe('Stay');
    expect(menuFocused).not.toHaveBeenCalled(); // not even for a moment (a screen reader would read it)
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('pause pending: the sheet says "Pausing before the next hand" next to Keep playing', async () => {
    setup('practice-pausing');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).getByText('Pausing before the next hand')).toBeTruthy();
    expect(within(sheet).getByTestId('T-05.keepPlaying').textContent).toBe('Keep playing');
  });
});

describe('menu Pause row and the refill window (T-05, R0-L25)', () => {
  it('between hands with a refill on offer: the row is plain "Pause" (it stops at once) and there is no refill row', async () => {
    setup('refill');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).getByTestId('T-05.pause').textContent).toBe('Pause');
    expect(within(sheet).queryByTestId('T-05.refill')).toBeNull();
  });
});

// F-JN-B1 (Jonnathan w5-r1-design-pre section 2; replaces the R0-L28 per-state room and the D-R3-1 SIDE_ROOM steps).
// Layout is measured in real Chrome (frontend.md R1 section); what a unit test holds is the contract that measurement
// relies on, read from what is really rendered and from theme.css — not from constants repeated here (NF-3):
//   - the column centres with auto margins (never justify-content: center — what it pushed out at the top could not
//     be scrolled to), and the room above / below the felt is the same in every state (cards are drawn over avatars);
//   - those paddings, theme.css's felt budget and layout.ts FELT are the same numbers;
//   - the A side cap keeps the side seat blocks inside the column, recomputed from the rendered column padding and the
//     rendered seat block width, and a cap is only applied where a side block would pass the column.
describe('table column and felt budget (F-JN-B1)', () => {
  const SPACING_PX = 4; // --spacing = --s-1
  /** Tailwind spacing class `<prefix>-N` (whole class, `md:` allowed, a leading `-` for negatives) -> px, or null. */
  const spacing = (className: string, prefix: string) => {
    const m = new RegExp(`(?:^|\\s)${prefix.replace(':', '\\:')}-(\\d+)(?:\\s|$)`).exec(className);
    return m ? Number(m[1]) * SPACING_PX : null;
  };
  const shows = (scenario: string) => fakeView(scenario).seats.some((s) => (s.occupant?.inHand?.cards ?? null) !== null);
  const layoutOf = (count: number) => {
    renderI18n(<TableLayout hud={null} felt={null} heroCards={null} heroInfo={null} actionBar={null} seatCards={false} seatCount={count} />);
    const out = { column: screen.getByTestId('T-01.scroll').className, row: screen.getByTestId('T-01.feltRow'), hero: screen.getByTestId('T-01.hero').className };
    return { ...out, cap: out.row.style.getPropertyValue('--felt-cap') };
  };

  it('the fixtures cover both states (cards shown / not)', () => {
    expect(['practice-my-turn', 'showdown', 'bot-reveal', 'practice-paused'].map(shows)).toContain(true);
    expect(['practice-my-turn', 'showdown', 'bot-reveal', 'practice-paused'].map(shows)).toContain(false);
  });

  it.each(['practice-my-turn', 'showdown', 'bot-reveal', 'practice-paused'])('%s: auto-margin centring, the same room in every state', (scenario) => {
    setup(scenario);
    const column = screen.getByTestId('T-01.scroll');
    const feltRow = screen.getByTestId('T-01.feltRow');
    const hero = screen.getByTestId('T-01.hero');
    expect(column.className).not.toMatch(/\bjustify-center\b/);
    expect(column.className).toContain('overflow-y-auto');
    expect(feltRow.className).toContain('mt-auto');
    expect(hero.className).toContain('mb-auto');
    expect(column.dataset.seatCards).toBe(String(shows(scenario)));
    expect([spacing(column.className, 'pt'), spacing(column.className, 'md:pt'), spacing(feltRow.className, 'pb'), spacing(feltRow.className, 'md:pb')]).toEqual([FELT.bTop, FELT.aTop, FELT.bBelow, FELT.aBelow]);
    // Revealed cards sit over the avatar, not between it and the name plate.
    for (const s of fakeView(scenario).seats) {
      if ((s.occupant?.inHand?.cards ?? null) === null) continue;
      expect(screen.getByTestId(`T-01.seatCards${s.seat}`).parentElement!.className).toContain('size-(--avatar)');
    }
  });

  it('A my area: the 3-column grid beside my seat, its top pulled up over the felt row padding to the felt bottom + 8', () => {
    const { hero, column } = layoutOf(4);
    expect(hero).toContain('md:grid-cols-(--hero-cols)');
    expect(hero).toContain('min-h-(--hero-min-h)');
    const gap = spacing(column, 'gap')!; // the column gap between the felt row and my area
    expect(-spacing(hero, 'md:-mt')! + FELT.aBelow + gap).toBe(gap); // top = felt bottom + aBelow - aBelow + gap = + 8
    expect(gap).toBe(8);
    expect(readRepoFile('frontend/src/styles/theme.css')).toMatch(/--hero-cols:\s*1fr 128px 1fr;/);
  });

  it('bot-only tables (tallSeats): the room is layout.ts TALL, and the column keeps its height in A', () => {
    renderI18n(<TableLayout hud={null} felt={null} heroCards={null} heroInfo={null} actionBar={null} seatCards tallSeats seatCount={6} />);
    const [column, row, hero] = ['scroll', 'feltRow', 'hero'].map((x) => screen.getByTestId(`T-01.${x}`).className) as [string, string, string];
    expect([spacing(column, 'pt'), spacing(row, 'pb'), spacing(row, 'md:pb')]).toEqual([TALL.bTop, TALL.bBelow, FELT.aBelow]);
    // Half steps of the spacing scale, which spacing() does not read.
    expect(column).toContain(`md:pt-${TALL.aTop / SPACING_PX} short:pt-${FELT.aTop / SPACING_PX}`);
    expect(hero).toContain(`md:min-h-${TALL.aHero / SPACING_PX}`);
    expect(hero).toContain(`md:pt-${TALL.aHeroTop / SPACING_PX}`);
    expect(TALL.aTop + TALL.aHero).toBe(FELT.aTop + FELT.aHero);
  });

  it('theme.css felt budget = layout.ts FELT (and the C minimum floor)', () => {
    const css = readRepoFile('frontend/src/styles/theme.css');
    const px = (name: string) => Number(new RegExp(`--${name}:\\s*(\\d+)px;`).exec(css)?.[1]);
    expect([px('felt-a-chrome'), px('felt-a-min-h'), px('felt-a-max-h'), px('felt-b-chrome'), px('felt-b-min-w'), px('felt-side-gap')]).toEqual([FELT.aChrome, FELT.aMinH, FELT.aMaxH, FELT.bChrome, FELT.bMinW, SIDE_GAP]);
    // My area's reserved height: B first, A in the >= 768 block, C in the landscape block.
    expect([...css.matchAll(/--hero-min-h:\s*(\d+)px;/g)].map((m) => Number(m[1]))).toEqual([FELT.bHero, FELT.aHero, FELT.cHero]);
    const c = new RegExp(`@media ${FLAT_QUERY.replace(/[()]/g, '\\$&')} \\{\\s*:root \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    expect(c).not.toBe('');
    expect(px('felt-c-min-h')).toBe(FELT.cMinH);
    // C minimum uses B's board, avatar and rail: the same values tokens.css gives below 768.
    const tokens = readRepoFile('frontend/src/styles/tokens.css');
    const b = /@media \(max-width: 767px\) \{\s*:root \{([^}]*)\}/.exec(tokens)?.[1] ?? '';
    for (const token of ['--board-card-w', '--board-card-h', '--avatar', '--rail-w']) {
      const value = new RegExp(`${token}:\\s*([^;]+);`).exec(b)?.[1];
      expect(c, token).toContain(`${token}: ${value};`);
    }
    // My cards fit the height reserved for them, at every size they have (a tilt of 4 degrees adds about 3 px).
    const height = (block: string) => Number(/--card-h:\s*(\d+)px;/.exec(block)?.[1]);
    expect(height(tokens)).toBeLessThanOrEqual(FELT.aHero - 6);
    expect(height(b)).toBeLessThanOrEqual(FELT.bHero - 6);
    // The short-table sizes must stay outside every layer: tokens.css is unlayered and would win over them.
    const layered = css.slice(css.indexOf('@layer base {'), css.indexOf('/* Sizes for short tables.'));
    expect(layered).not.toContain('--card-h:');
    const short = /@media \(min-width: 768px\) and \(min-height: 500px\) and \(max-height: (\d+)px\) \{\s*:root \{([^}]*)\}/.exec(css);
    expect(Number(short?.[1])).toBe(FELT.aMinH + FELT.aChrome - 1);
    expect(height(short?.[2] ?? '')).toBeLessThan(height(tokens));
    expect(readRepoFile('frontend/src/styles/tailwind.css')).toContain(`@custom-variant short (@media (min-width: 768px) and (min-height: 500px) and (max-height: ${short?.[1]}px));`);
  });

  it.each([2, 3, 4, 5, 6])('%i seats: the A side cap keeps the side blocks inside the column (recomputed from the rendered classes)', (count) => {
    const { column, cap } = layoutOf(count);
    cleanup();
    const seat = fakeView('practice-my-turn').seats.find((s) => s.occupant !== null && !s.occupant.isMe)!;
    renderI18n(<Seat seat={seat.seat} occupant={seat.occupant!} isToAct={false} turn={null} turnKey="none" frozen={false} inPlay lastAction={null} isButton={false} isSB={false} isBB={false} wonAmount={null} />);
    const block = screen.getByTestId(`T-01.seat${seat.seat}`).className;
    const columnPx = spacing(column, 'px')!;
    const halfA = spacing(block, 'md:w')! / 2;
    expect(cap).toBe(feltCap(count));
    expect(SIDE_GAP).toBe(2 * halfA - 2 * (columnPx - EDGE_SLACK)); // the cap's constant follows the rendered sizes
    const s = sideInset(count);
    for (const row of [768 - 17 - 2 * columnPx, 1024 - 360 - 2 * columnPx, 1920 - 360 - 2 * columnPx]) {
      const width = s === null ? row : Math.min(row, (row - SIDE_GAP) / (1 - 2 * s));
      const reach = Math.max(...LAYOUT_A[count]!.slice(1).map((pt) => halfA - (Math.min(pt.x, 100 - pt.x) / 100) * width));
      // The felt is centred in its row: beside it there is (row - width) / 2, then the column's padding less the slack.
      expect(reach, `${count} seats, row ${row}`).toBeLessThanOrEqual((row - width) / 2 + columnPx - EDGE_SLACK + 1e-9);
    }
    // No cap where no side block would pass the column (2 seats), so those tables keep the whole row.
    if (s === null) expect(cap).toBe('100%');
  });

  it('B: a compact opponent block (72) at a corner place (x >= 20 px) never passes the column (16)', () => {
    const seat = fakeView('practice-my-turn').seats.find((s) => s.occupant !== null && !s.occupant.isMe)!;
    renderI18n(<Seat seat={seat.seat} occupant={seat.occupant!} isToAct={false} turn={null} turnKey="none" frozen={false} inPlay lastAction={null} isButton={false} isSB={false} isBB={false} wonAmount={null} />);
    const halfB = spacing(screen.getByTestId(`T-01.seat${seat.seat}`).className, 'w')! / 2;
    expect(halfB).toBe(36);
    expect(B_PLACES[0]!.left).toBe('max(8%, 20px)');
    expect(halfB - 20).toBeLessThanOrEqual(COLUMN_PAD);
  });

  // R1 close ⑤: A pills hung at 30% toward the felt centre overlapped the board (-19.9 px at 1366x657) and their own
  // plates at the 544 x 272 felt floor. Now each pill is inside its own seat place, on the side pillAnchorA gives.
  it('every A BetPill hangs on its own seat place with the anchor of pillAnchorA (6 seats, everyone betting)', () => {
    const v = fakeView('practice-my-turn');
    const betting = { ...v, seats: v.seats.map((s) => (s.occupant?.inHand ? { ...s, occupant: { ...s.occupant, inHand: { ...s.occupant.inHand, bet: 100 } } } : s)) };
    setup('practice-my-turn', editedClient('practice-my-turn', (snap) => withView(snap, betting)));
    const pills = [...document.querySelectorAll('[data-pill-anchor]')];
    expect(pills).toHaveLength(betting.seats.filter((s) => s.occupant?.inHand).length);
    expect(pills.length).toBeGreaterThanOrEqual(4);
    expect(pills.some((p) => p.getAttribute('data-pill-anchor') === 'above')).toBe(true); // the ⑤ branch below runs
    for (const pill of pills) {
      const place = pill.parentElement!;
      const seat = Number(place.dataset.testid!.replace('T-01.place', ''));
      const anchor = pillAnchorA(screenPosition(seat, v.me.seat, v.seats.length), v.seats.length);
      expect(place.dataset.testid, `pill parent of seat ${seat}`).toBe(`T-01.place${seat}`);
      expect(pill.getAttribute('data-pill-anchor')).toBe(anchor);
      expect(pill.className).toContain(anchor === 'above' ? 'bottom-full' : 'top-0');
      // AC-22 ⑤ (close3 review O-4): the above anchor sits 4 px over the block — mb-1, nothing else.
      if (anchor === 'above') {
        expect(pill.className.split(' ')).toContain('mb-1');
        expect(pill.className.split(' ').filter((c) => /^mb-/.test(c))).toEqual(['mb-1']);
      }
      // Beside = 12 px from the avatar: past the turn ring (4 px, lead R1-L16) and the D / SB / BB token (8 px).
      if (anchor !== 'above') expect(pill.className).toContain(`${anchor === 'left' ? 'right' : 'left'}-[calc(50%+var(--avatar)/2+var(--s-3))]`);
      expect(pill.querySelector('[data-bet-pill]')).not.toBeNull();
      // Flex wrappers (A and B): a block wrapper put the inline-flex pill on a text baseline, off its edge by the
      // font's line box (3.1 px from a D button in ja, measured).
      expect(pill.className.split(' ')).toContain('md:flex');
      const pillB = [...place.children].find((n) => n !== pill && n.querySelector('[data-bet-pill]'));
      expect(pillB?.className.split(' ')).toEqual(expect.arrayContaining(['flex', 'md:hidden']));
    }
    // If the ring grows, the pill offset above must follow.
    expect(screen.getAllByTestId('T-01.turnTimer')[0]!.className.split(' ')).toContain('-inset-1');
    // No pill left at a felt percentage (the old --x/--y point outside the place wrappers).
    expect([...document.querySelectorAll('[data-bet-pill]')].every((p) => p.closest('[data-testid^="T-01.place"]') !== null)).toBe(true);
  });

  it('TableScreen passes its seat count (practice-my-turn, 6 seats)', () => {
    setup('practice-my-turn');
    expect(screen.getByTestId('T-01.feltRow').style.getPropertyValue('--felt-cap')).toBe(feltCap(fakeView('practice-my-turn').seats.length));
    expect(fakeView('practice-my-turn').seats).toHaveLength(6);
  });
});

// MS run 4 O-1 (Jonnathan: w5-r1-design-pre section 3) and fix 4 review O-17: the menu's "Pausing before the next
// hand" toast states a condition, so it goes when the pause stops being pending; and it is visual only, because
// TableAnnouncer reads the same sentence (sonner's list is a polite live region too).
describe('menu Pause toast lives while the pause is pending (run 4 O-1, O-17)', () => {
  const visibleToasts = () => [...document.querySelectorAll('[data-sonner-toast]')].filter((el) => el.getAttribute('data-removed') !== 'true');
  const pending = (v: PlayerView): PlayerView => ({ ...v, room: { ...v.room, paused: true } });

  async function pauseFromMenu(scenario: string) {
    const client = liveClient(scenario);
    renderI18n(
      <>
        <Toaster />
        <TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />
      </>,
    );
    fireEvent.click(screen.getByTestId('T-01.menu'));
    await act(async () => {
      fireEvent.click(within(await screen.findByTestId('T-05.sheet')).getByTestId('T-05.pause'));
    });
    await waitFor(() => expect(visibleToasts()).toHaveLength(1));
    const running = client.getSnapshot();
    act(() => client.push((s) => withView(s, pending(s.view!))));
    return { client, running };
  }

  it('Keep playing: the toast closes with the pending state, "Pause cancelled" is read once', async () => {
    const { client, running } = await pauseFromMenu('practice-my-turn');
    expect(visibleToasts()).toHaveLength(1); // still pending
    expect(visibleToasts()[0]!.textContent).toBe('Pausing before the next hand');
    act(() => client.push(running));
    await waitFor(() => expect(visibleToasts()).toHaveLength(0));
    expect(screen.getByTestId('T-01.announcePolite').textContent).toBe('Pause cancelled');
  });

  it('the hand ends and the room stops: the toast closes as PAUSED arrives', async () => {
    const { client } = await pauseFromMenu('practice-my-turn');
    act(() => client.push((s) => withView(s, { ...s.view!, room: { ...s.view!.room, phase: 'PAUSED' } })));
    await waitFor(() => expect(visibleToasts()).toHaveLength(0));
  });

  it('the toast is not read: its sentence is hidden from the accessibility tree, the announcer reads it once', async () => {
    await pauseFromMenu('practice-my-turn');
    const toast = visibleToasts()[0]!;
    expect(toast.querySelector('[aria-hidden="true"]')?.textContent).toBe('Pausing before the next hand');
    expect(screen.getByTestId('T-01.announcePolite').textContent).toBe('Pausing before the next hand');
  });
});

// 2-3 K2: ConfirmDialog gives focus back on close (components 1.9). Chrome before: HUD Leave -> Stay -> BODY.
describe('Leave confirmation: focus after Stay (components 1.9)', () => {
  it('opened from the HUD Leave button: Stay gives focus back to that button', async () => {
    setup('practice-my-turn');
    const leave = screen.getByTestId('T-01.leave');
    leave.focus();
    fireEvent.click(leave);
    const dialog = await screen.findByTestId('T-01.leaveDialog');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Stay'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(document.activeElement).toBe(leave));
  });

  it('opened from the menu row (its sheet closed): Stay gives focus to the table <main>', async () => {
    setup('practice-my-turn');
    const menu = screen.getByTestId('T-01.menu');
    menu.focus();
    fireEvent.click(menu);
    await act(async () => {
      fireEvent.click(within(await screen.findByTestId('T-05.sheet')).getByTestId('T-05.leave'));
    });
    const dialog = await screen.findByTestId('T-01.leaveDialog');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Stay'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(document.activeElement?.tagName).toBe('MAIN'));
  });
});
