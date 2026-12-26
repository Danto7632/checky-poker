// TableScreen in a friend room (AC-1, AC-7, AC-8, AC-9 wiring, AC-15; ui-spec T-01 friend rows, R-02, R-06), with
// Phillip's fake scenarios (host = seat 0, guest = seat 1 or 2) and views derived from them.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type ClientSnapshot, type FakeClient } from '@/session';
import type { ComputeMetrics } from './LiveOdds';
import { renderI18n } from '../testing/render';
import { editedClient, liveClient, patchView, withView } from '../testing/table-fixtures';
import { Toaster } from '../ui/Toast';
import { TableScreen } from './TableScreen';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function show(client: FakeClient, role: 'host' | 'guest', extra: { compute?: ComputeMetrics; lang?: 'en' | 'ja' } = {}) {
  const cb = { onCloseRoom: vi.fn(), onCancelWait: vi.fn(), onLeave: vi.fn() };
  const room = { role, host: role === 'host' ? client : null, onCloseRoom: cb.onCloseRoom, onCancelWait: cb.onCancelWait };
  renderI18n(
    <>
      <Toaster />
      <TableScreen client={client} room={room} computeMetrics={extra.compute} liveOdds={false} onLiveOdds={vi.fn()} onLeave={cb.onLeave} onRestart={vi.fn()} />
    </>,
    extra.lang ?? 'en',
  );
  const count = (method: string) => client.calls.filter((c) => c.method === method).length;
  return { ...cb, client, count };
}

const view = (scenario: string) => createFakeClient(scenario).getSnapshot().view!;
const withViewOf = (scenario: string, edit: (v: PlayerView) => PlayerView, snapEdit: (s: ClientSnapshot) => ClientSnapshot = (s) => s) =>
  editedClient(scenario, (s) => snapEdit(withView(s, edit(s.view!))));
const toasts = () => [...document.querySelectorAll('[data-sonner-toast]')].filter((el) => el.getAttribute('data-removed') !== 'true').map((el) => el.textContent);

describe('R-02 waiting (host) and the guest waiting for the host', () => {
  it('host alone: the full invite card, the room chip with the code, "Connected", "+" on every empty seat, Start disabled', () => {
    show(createFakeClient('waiting'), 'host');
    const card = screen.getByTestId('R-02.card');
    expect(card.dataset.compact).toBe('false');
    expect(within(card).getByTestId('R-02.code').textContent).toBe('K7M2Q-9XRT4');
    expect(screen.getByTestId('T-01.roomChip').textContent).toBe('Blinds 50/100 · K7M2Q-9XRT4');
    expect(screen.getByTestId('T-01.connection').textContent).toBe('Connected');
    const v = view('waiting');
    const empty = v.seats.filter((s) => s.occupant === null).map((s) => s.seat);
    expect(empty.length).toBeGreaterThan(0);
    for (const seat of empty) expect(screen.getByTestId(`T-01.addSeat${seat}`).getAttribute('aria-label')).toBe('Add seat');
    expect(screen.getByTestId('R-02.start').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('R-02.startWhy').textContent).toBe('Needs 2 players with chips — bots count.');
  });

  // Lead R1-L12 (review N-2): while opening_room the card withheld the code but the HUD chip showed it and the menu
  // offered Copy invite link — one screen said "not yet" and "here it is" at once. ui-spec-entry R-02 loading rules.
  it.each(['en', 'ja'] as const)('opening_room (%s): the code in none of card, HUD chip, menu; ready -> in all three', async (lang) => {
    const client = liveClient('stage:opening_room');
    const code = client.inviteInfo()!.display;
    show(client, 'host', { lang });
    const menuCopy = async () => {
      fireEvent.click(screen.getByTestId('T-01.menu'));
      const sheet = await screen.findByTestId('T-05.sheet');
      const copy = within(sheet).queryByTestId('T-05.copyInvite');
      fireEvent.keyDown(sheet, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByTestId('T-05.sheet')).toBeNull());
      return copy;
    };
    expect(within(screen.getByTestId('R-02.card')).getByTestId('R-02.loading')).toBeTruthy();
    expect(within(screen.getByTestId('R-02.card')).queryByTestId('R-02.code')).toBeNull();
    expect(screen.getByTestId('T-01.roomChip').textContent).not.toContain(code);
    expect(screen.getByTestId('T-01.roomChip').textContent).toMatch(/—$/);
    expect(await menuCopy()).toBeNull();
    expect(document.body.textContent).not.toContain(code);
    act(() =>
      client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'ready' }, host: { invite: s.host!.invite, selfOnline: true }, view: patchView(s.view!, { room: { phase: 'WAITING' } }) })),
    );
    expect(within(screen.getByTestId('R-02.card')).getByTestId('R-02.code').textContent).toBe(code);
    expect(screen.getByTestId('T-01.roomChip').textContent).toContain(code);
    expect(await menuCopy()).not.toBeNull();
  });

  it('a guest sees "Waiting for the host to start", no invite card, no "+", empty seats are "Open seat" (US7 AC6, US12 AC4)', () => {
    show(createFakeClient('guest-waiting'), 'guest');
    expect(screen.getByTestId('R-02.waitingHost').textContent).toBe('Waiting for the host to start');
    expect(screen.queryByTestId('R-02.card')).toBeNull();
    expect(screen.queryAllByLabelText('Add seat')).toHaveLength(0);
    expect(screen.getAllByText('Open seat').length).toBe(view('guest-waiting').seats.filter((s) => s.occupant === null).length);
  });

  it('layout B places every seat, empty ones included: one block per seat of seatCount (seatCount - 1 rail points)', () => {
    show(createFakeClient('waiting'), 'host');
    const v = view('waiting');
    const blocks = v.seats.map((s) => screen.queryByTestId(s.occupant === null ? `T-01.seatEmpty${s.seat}` : `T-01.seat${s.seat}`));
    expect(blocks.every((b) => b !== null)).toBe(true);
    expect(blocks).toHaveLength(v.room.settings.seatCount);
  });

  it('Add a bot while you wait / "+" -> House bot: addBot with a house spec; a full room (E-ROOM-SEATS-FULL) toasts', async () => {
    const client = createFakeClient('waiting');
    const refused = { ...client, addBot: vi.fn(() => Promise.resolve({ ok: false, code: 'E-ROOM-SEATS-FULL' } as const)) };
    show(refused, 'host');
    fireEvent.click(screen.getByTestId('R-02.addBot'));
    expect(refused.addBot).toHaveBeenCalledWith(null, { engine: 'rule', style: 'balanced', provider: null, model: null, label: 'Moss' });
    await waitFor(() => expect(toasts()).toContain('All seats are taken.'));
    const seat = view('waiting').seats.find((s) => s.occupant === null)!.seat;
    fireEvent.click(screen.getByTestId(`T-01.addSeat${seat}`));
    fireEvent.click(await screen.findByTestId('T-04.house'));
    expect(refused.addBot).toHaveBeenLastCalledWith(seat, expect.objectContaining({ engine: 'rule', label: 'Moss' }));
  });
});

describe('pause in a friend room (AC-7, AC-15 1: the same pause table; the slot pill; nothing on the felt centre)', () => {
  const pausedHost = () => withViewOf('my-turn', (v) => patchView(v, { room: { phase: 'PAUSED', paused: true }, me: { legal: null } }));

  it('host, paused: the slot pill "Paused" + Resume, no pause control in the HUD, no button in FeltCentre', () => {
    const { count } = show(pausedHost(), 'host');
    const slot = screen.getByTestId('T-01.slot');
    expect(slot.dataset.mode).toBe('next');
    expect(within(slot).getByTestId('T-01.pausedPill').textContent).toContain('Paused');
    fireEvent.click(within(slot).getByTestId('T-01.resumePill'));
    expect(count('resume')).toBe(1);
    expect(screen.queryByTestId('T-01.pauseControl')).toBeNull();
    expect(within(screen.getByTestId('T-01.board').parentElement!).queryAllByRole('button')).toHaveLength(0);
  });

  it('guest, paused: "Paused by the host" with no button; guest, between hands: the countdown has no Pause', () => {
    show(withViewOf('waiting-next', (v) => patchView(v, { room: { phase: 'PAUSED', paused: true }, me: { status: 'ACTIVE' } })), 'guest');
    const pill = screen.getByTestId('T-01.pausedPill');
    expect(pill.textContent).toBe('Paused by the host');
    expect(within(pill).queryAllByRole('button')).toHaveLength(0);
    cleanup();
    show(withViewOf('waiting-next', (v) => patchView(v, { room: { phase: 'BETWEEN_HANDS', paused: false, countdownMs: 5000 }, me: { status: 'ACTIVE' } })), 'guest');
    expect(within(screen.getByTestId('T-01.countdown')).queryAllByRole('button')).toHaveLength(0);
  });

  it('guest, the host\'s hand was cancelled (VOIDED): the info banner and the paused pill, no alert screen', () => {
    const voided = withViewOf('waiting-next', (v) => patchView(v, { room: { phase: 'PAUSED', paused: true }, me: { status: 'ACTIVE' }, hand: { ...v.hand!, street: 'VOIDED' } }));
    show(voided, 'guest');
    expect(screen.getByTestId('T-01.voided').textContent).toContain('The hand in progress was cancelled.');
    expect(screen.getByTestId('T-01.pausedPill').textContent).toBe('Paused by the host');
    expect(screen.queryByTestId('T-01.alert')).toBeNull();
  });

  it('host, E-ENG-INVARIANT: the alert screen with Resume and Close room…, no Start again (MA-R1-06)', () => {
    const { count, onCloseRoom } = show(withViewOf('my-turn', (v) => patchView(v, { room: { phase: 'PAUSED', paused: true } }), (s) => ({ ...s, alert: { code: 'E-ENG-INVARIANT', atMs: 1 } })), 'host');
    expect(screen.getByTestId('T-01.alert')).toBeTruthy();
    expect(screen.queryByTestId('T-01.alertRestart')).toBeNull();
    fireEvent.click(screen.getByTestId('T-01.alertResume'));
    fireEvent.click(screen.getByTestId('T-01.alertClose'));
    expect([count('resume'), onCloseRoom.mock.calls.length]).toEqual([1, 1]);
  });

  it('host leave = R-08 (the HUD Leave asks to close, never leaves)', () => {
    const { onCloseRoom, onLeave } = show(createFakeClient('my-turn'), 'host');
    fireEvent.click(screen.getByTestId('T-01.leave'));
    expect([onCloseRoom.mock.calls.length, onLeave.mock.calls.length]).toEqual([1, 0]);
  });
});

// 3-3 AC-22 ② + O-R1-13 (w5-r2-design-pre 2.4, 5): a guest that comes back (its own tab froze) is `reconnecting`, never
// R-06; the banner only when that lasts over 300 ms; the toast "You're back in your seat." either way; R-06 and "The
// host is back" stay for a host that went quiet. The HUD dot is green only while the link is really up.
describe('coming back to the seat (AC-22 ②) and the HUD dot (O-R1-13)', () => {
  const RECONNECTING = (s: ClientSnapshot): ClientSnapshot => ({ ...s, conn: { ...s.conn, stage: 'reconnecting', reconnecting: true, error: null } });
  const READY = (s: ClientSnapshot): ClientSnapshot => ({ ...s, conn: { ...s.conn, stage: 'ready', reconnecting: false, error: null, hostLost: null } });

  it.each(['en', 'ja'] as const)('ready -> reconnecting 200 ms -> ready (%s): no banner, no R-06, the back-in-seat toast once', async (lang) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const client = liveClient('my-turn');
    show(client, 'guest', { lang });
    act(() => client.push(RECONNECTING));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByTestId('T-01.reconnecting')).toBeNull();
    expect(screen.getByTestId('T-01.connection').dataset.state).toBe('reconnecting');
    act(() => client.push(READY));
    act(() => vi.advanceTimersByTime(400));
    expect(screen.queryByTestId('T-01.reconnecting')).toBeNull();
    expect(screen.queryByTestId('R-06.card')).toBeNull();
    await waitFor(() => expect(toasts()).toEqual([lang === 'en' ? "You're back in your seat." : '席に戻りました。']));
    expect(screen.getByTestId('T-01.connection').dataset.state).toBe('connected');
  });

  it('ready -> reconnecting 800 ms -> ready: the banner from 300 ms, gone with ready; one toast', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const client = liveClient('my-turn');
    show(client, 'guest');
    act(() => client.push(RECONNECTING));
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByTestId('T-01.reconnecting')).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId('T-01.reconnecting').textContent).toBe('Reconnecting… Your seat is kept.');
    act(() => vi.advanceTimersByTime(500));
    act(() => client.push(READY));
    expect(screen.queryByTestId('T-01.reconnecting')).toBeNull();
    await waitFor(() => expect(toasts()).toEqual(["You're back in your seat."]));
  });

  it('reconnecting + E-NET-OFFLINE: "offline" at once; back online (still reconnecting): the same node, new sentence', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const client = liveClient('my-turn');
    show(client, 'guest');
    act(() => client.push((s) => ({ ...RECONNECTING(s), conn: { ...RECONNECTING(s).conn, error: 'E-NET-OFFLINE' } })));
    const banner = screen.getByTestId('T-01.reconnecting');
    expect(banner.textContent).toBe("You're offline. Reconnecting when the network is back.");
    act(() => client.push(RECONNECTING));
    act(() => vi.advanceTimersByTime(50));
    expect(screen.getByTestId('T-01.reconnecting')).toBe(banner);
    expect(banner.textContent).toBe('Reconnecting… Your seat is kept.');
  });

  it('regression: ready -> host_lost -> ready still shows R-06 and "The host is back — game on."; the dot reads Reconnecting… meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(1_000_000);
    const client = liveClient('my-turn');
    show(client, 'guest');
    act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'host_lost', hostLost: { startedAtMs: Date.now(), deadlineMs: Date.now() + 30000 } } })));
    expect(screen.getByTestId('R-06.card')).toBeTruthy();
    const dot = screen.getByTestId('T-01.connection');
    expect(dot.dataset.state).toBe('reconnecting');
    expect(dot.textContent).toBe('Reconnecting…');
    expect(dot.querySelector('[aria-hidden="true"]')?.className).toContain('bg-warn');
    act(() => client.push(READY));
    await waitFor(() => expect(toasts()).toEqual(['The host is back — game on.']));
  });

  it.each([
    ['ready', (s: ClientSnapshot) => s, 'host', 'connected', 'bg-good', 'Connected', '接続中'],
    ['reconnecting (offline included)', RECONNECTING, 'guest', 'reconnecting', 'bg-warn', 'Reconnecting…', '再接続中…'],
    ['host_lost (R-06)', (s: ClientSnapshot) => ({ ...s, conn: { ...s.conn, stage: 'host_lost' as const, hostLost: { startedAtMs: 1, deadlineMs: 30001 } } }), 'guest', 'reconnecting', 'bg-warn', 'Reconnecting…', '再接続中…'],
    ['host isolated (selfOnline false)', (s: ClientSnapshot) => ({ ...s, host: { ...s.host!, selfOnline: false } }), 'host', 'reconnecting', 'bg-warn', 'Reconnecting…', '再接続中…'],
    ['host opening_room', (s: ClientSnapshot) => ({ ...s, conn: { ...s.conn, stage: 'opening_room' as const } }), 'host', 'opening', 'bg-subtle', 'Opening…', '作成中…'],
  ] as const)('HUD dot: %s -> %s', (_, edit, role, state, dot, en, ja) => {
    for (const lang of ['en', 'ja'] as const) {
      show(editedClient('my-turn', edit), role, { lang });
      const el = screen.getByTestId('T-01.connection');
      expect(el.dataset.state).toBe(state);
      expect(el.querySelector('[aria-hidden="true"]')?.className).toContain(dot);
      expect(el.textContent).toBe(lang === 'en' ? en : ja);
      cleanup();
    }
  });
});

describe('connection states (AC-7 US14 AC3/AC5, AC-8 US15 AC1/AC2, US16 AC2)', () => {
  it('reconnecting: the warn banner (after 300 ms), the HUD dot, the seat chip, and the bottom slot cannot be used (inert)', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show(createFakeClient('reconnecting'), 'guest');
    expect(screen.queryByTestId('T-01.reconnecting')).toBeNull(); // w5-r2-design-pre 2.2: no flash under 300 ms
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId('T-01.reconnecting').textContent).toBe('Reconnecting… Your seat is kept.');
    expect(screen.getByTestId('T-01.connection').dataset.state).toBe('reconnecting');
    const slot = screen.getByTestId('T-01.slot');
    expect(slot.dataset.disabled).toBe('true');
    expect((slot as HTMLElement & { inert: boolean }).inert).toBe(true);
    expect(screen.getByTestId('T-01.seat1').getAttribute('aria-label')).toContain('Reconnecting…');
  });

  it('offline (E-NET-OFFLINE): "You\'re offline. Reconnecting when the network is back."', () => {
    show(editedClient('reconnecting', (s) => ({ ...s, conn: { ...s.conn, error: 'E-NET-OFFLINE' } })), 'guest');
    expect(screen.getByTestId('T-01.reconnecting').textContent).toBe("You're offline. Reconnecting when the network is back.");
  });

  it('host lost: R-06 over the table, chat input paused', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(1_000_000);
    show(createFakeClient('host-lost'), 'guest');
    expect(screen.getByRole('alertdialog', { name: "The host's connection dropped" })).toBeTruthy();
    const input = screen.getAllByTestId('T-03.input')[0] as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.placeholder).toBe('Chat is paused while the host reconnects.');
  });

  it('R-06 closes because the host is back: focus returns to what had it before, not <body> (m-6)', async () => {
    const client = liveClient('guest-waiting');
    show(client, 'guest');
    const menu = screen.getByTestId('T-01.menu');
    menu.focus();
    const lost = (on: boolean) =>
      act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: on ? 'host_lost' : 'ready', hostLost: on ? { startedAtMs: Date.now(), deadlineMs: Date.now() + 30000 } : null } })));
    lost(true);
    await waitFor(() => expect(screen.getByTestId('R-06.card').contains(document.activeElement)).toBe(true));
    lost(false);
    await waitFor(() => expect(screen.queryByTestId('R-06.card')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('T-01.menu')));
  });

  // R1 close (review R2-O4, w5-r1-design-pre 9.2): the banner is not a live region and its visible sentence is its
  // accessible text, so a reader moving to it hears the current second (the old sr copy stayed at 30). One assertive
  // region reads the entry sentence once, then "{s} seconds left" at 10 s and 5 s.
  const ISOLATED = {
    en: { entry: "You're offline. If you don't reconnect within 30 seconds, the room ends for everyone.", at20: 'within 10 seconds', left: ['10 seconds left', '5 seconds left'] },
    ja: { entry: 'オフラインです。30秒以内に再接続しないと、全員のルームが終了します。', at20: '10秒以内', left: ['残り10秒', '残り5秒'] },
  } as const;
  it.each(['en', 'ja'] as const)('host isolated (%s): no live banner, its text is the current second; the region reads entry, 10 s, 5 s', (lang) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show(editedClient('my-turn', (s) => ({ ...s, host: { ...s.host!, selfOnline: false } })), 'host', { lang });
    const banner = screen.getByTestId('T-01.hostIsolated');
    const region = screen.getByTestId('T-01.hostIsolatedAnnounce');
    expect(banner.getAttribute('role')).toBeNull();
    expect(banner.closest('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    expect(banner.querySelectorAll('[aria-hidden="true"]:not(svg), .sr-only')).toHaveLength(0);
    expect(banner.textContent).toBe(ISOLATED[lang].entry);
    expect(region.getAttribute('aria-live')).toBe('assertive');
    expect(region.textContent).toBe(''); // in the DOM empty first, filled on the next tick
    const announced: string[] = [];
    let emptied = 0;
    let last = '';
    // Quarter-second samples: each sentence stays 1 s and the region empties again (3-3 AC-22 ③).
    for (let i = 0; i < 120; i++) {
      act(() => vi.advanceTimersByTime(250));
      const said = region.textContent ?? '';
      if (said !== '' && announced.at(-1) !== said) announced.push(said);
      if (said === '' && last !== '') emptied += 1;
      last = said;
      if (i === 79) expect(banner.textContent).toContain(ISOLATED[lang].at20); // t = 20 s -> 10 left
    }
    expect(announced).toEqual([ISOLATED[lang].entry, ...ISOLATED[lang].left]);
    expect(emptied).toBe(3);
    expect(region.textContent).toBe('');
  });

  it('toasts: back in my seat after reconnecting, the host back after R-06, N-RESUMED for a guest, N-BLINDS-NEXT once', async () => {
    const client = liveClient('reconnecting');
    show(client, 'guest');
    act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'ready', reconnecting: false } })));
    await waitFor(() => expect(toasts()).toContain("You're back in your seat."));
    act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'host_lost', hostLost: { startedAtMs: Date.now(), deadlineMs: Date.now() + 30000 } } })));
    act(() => client.push((s) => ({ ...s, conn: { ...s.conn, stage: 'ready', hostLost: null } })));
    await waitFor(() => expect(toasts()).toContain('The host is back — game on.'));
    act(() => client.push((s) => ({ ...s, notices: [...s.notices, { code: 'N-RESUMED', p: {}, atMs: 2 }] })));
    await waitFor(() => expect(toasts()).toContain('The host resumed the game.'));
    act(() => client.push((s) => ({ ...s, notices: [...s.notices, { code: 'N-BLINDS-NEXT', p: { sb: 100, bb: 200 }, atMs: 3 }] })));
    await waitFor(() => expect(toasts()).toContain('Blinds 100/200 from the next hand'));
    expect(within(screen.getAllByTestId('T-03.log')[0]!).getByText('Blinds 100/200 from the next hand')).toBeTruthy();
  });

  it('notices already in the snapshot when the table opens are not toasted again', () => {
    show(createFakeClient('my-turn'), 'host'); // carries an N-BLINDS-NEXT from before
    expect(toasts()).toEqual([]);
  });
});

describe('closing after this hand, the guest waiting for the next hand (AC-8, US5 AC3)', () => {
  it('CLOSING_AFTER_HAND: the info banner, the pot still drawn (handInPlay — w5-r1-design-pre 4 a)', () => {
    show(withViewOf('my-turn', (v) => patchView(v, { room: { phase: 'CLOSING_AFTER_HAND', closingAfterHand: true } })), 'host');
    expect(screen.getByTestId('T-01.closingAfterHand').textContent).toBe('The host will close the room after this hand.');
    expect(screen.getByTestId('T-01.pot')).toBeTruthy();
  });

  it('WAITING_NEXT: "You\'ll join from the next hand." + Cancel -> back to watching (ux37 standUp, not leave)', () => {
    const { onCancelWait, count } = show(createFakeClient('waiting-next'), 'guest');
    expect(screen.getByTestId('T-01.waitingNext').textContent).toContain("You'll join from the next hand.");
    fireEvent.click(screen.getByTestId('T-01.cancelWait'));
    // Not dealt in: nothing folds, so no question — straight back to watching.
    expect(screen.queryByTestId('T-05.standUpConfirm')).toBeNull();
    expect(count('standUp')).toBe(1);
    expect(onCancelWait).not.toHaveBeenCalled();
  });
});

describe('live odds in a friend room (AC-1, SS21-AC1 / US20 AC2)', () => {
  const metrics = () => vi.fn<ComputeMetrics>(() => new Promise(() => undefined));

  it('off by default: no LiveOdds and no computation on my turn', () => {
    const compute = metrics();
    show(createFakeClient('my-turn'), 'host', { compute });
    expect(view('my-turn').room.settings.liveEquity).toBe(false);
    expect(compute).not.toHaveBeenCalled();
    expect(screen.queryByTestId('T-01.liveOdds')).toBeNull();
  });

  it('turned on: my own view is computed once on my turn (each device only its own)', () => {
    const compute = metrics();
    show(withViewOf('my-turn', (v) => patchView(v, { room: { settings: { ...v.room.settings, liveEquity: true } } })), 'host', { compute });
    expect(compute).toHaveBeenCalledTimes(1);
    expect(compute.mock.calls[0]![0]).toMatchObject({ me: { seat: 0 } });
  });
});

describe('seat popover: Mute chat (mine only) and the host\'s Remove from room… (AC-7 US12 AC2, AC-9 US25 AC3)', () => {
  const chatFrom = (seat: number): ClientSnapshot['chat'] => [{ id: 'c1', seat, name: 'Rex', kind: 'human', text: 'nice hand', sys: null, handId: null, atMs: 5 }];

  it('guest: Mute folds that seat\'s lines to "Muted message"; no Remove item', async () => {
    const v = view('waiting-next');
    const other = v.seats.find((s) => s.occupant !== null && !s.occupant.isMe && s.occupant.kind === 'human')!.seat;
    show(editedClient('waiting-next', (s) => ({ ...s, chat: chatFrom(other) })), 'guest');
    const log = screen.getAllByTestId('T-03.log')[0]!;
    expect(within(log).getByText('nice hand')).toBeTruthy();
    fireEvent.click(screen.getByTestId(`T-01.seatButton${other}`));
    expect(screen.queryByTestId(`T-01.kick${other}`)).toBeNull();
    fireEvent.click(await screen.findByTestId(`T-01.mute${other}`));
    expect(within(log).queryByText('nice hand')).toBeNull();
    expect(within(log).getByText('Muted message')).toBeTruthy();
  });

  it('host: Remove from room… -> the alertdialog (Cancel focused) -> kick(seat)', async () => {
    const v = view('my-turn');
    const other = v.seats.find((s) => s.occupant !== null && !s.occupant.isMe && s.occupant.kind === 'human')!;
    const { count, client } = show(createFakeClient('my-turn'), 'host');
    fireEvent.click(screen.getByTestId(`T-01.seatButton${other.seat}`));
    fireEvent.click(await screen.findByTestId(`T-01.kick${other.seat}`));
    const dialog = await screen.findByTestId('T-01.kickDialog');
    expect(within(dialog).getByRole('heading').textContent).toBe(`Remove ${other.occupant!.name} from the room?`);
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cancel'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(count('kick')).toBe(1);
    expect(client.calls.find((c) => c.method === 'kick')!.args).toEqual([other.seat]);
  });

  it('bots have Mute but no Remove item even for the host (the bot items are 3-3\'s)', async () => {
    const v = view('my-turn');
    const bot = v.seats.find((s) => s.occupant?.kind === 'bot');
    if (bot === undefined) return;
    show(createFakeClient('my-turn'), 'host');
    fireEvent.click(screen.getByTestId(`T-01.seatButton${bot.seat}`));
    expect(await screen.findByTestId(`T-01.mute${bot.seat}`)).toBeTruthy();
    expect(screen.queryByTestId(`T-01.kick${bot.seat}`)).toBeNull();
  });
});
