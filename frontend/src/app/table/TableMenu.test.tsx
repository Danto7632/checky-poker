// T-05 by role (AC-7 US12 AC4, AC-15 3, w5-r1-design-pre 4 c/d): practice / host / guest sections, the host's pause
// row through the pause table, Change blinds, CLOSING_AFTER_HAND, Sit back in hidden at stack 0, Copy invite link.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import { renderI18n } from '../testing/render';
import { editedClient, fakeView, liveClient, patchView, renderWithActions, stubActions, withView } from '../testing/table-fixtures';
import { Toaster } from '../ui/Toast';
import { TableMenu } from './TableMenu';
import { TableScreen } from './TableScreen';

afterEach(cleanup);

type Role = 'practice' | 'host' | 'guest';

function show(client: FakeClient, role: Role, lang: 'en' | 'ja' = 'en') {
  const onCloseRoom = vi.fn();
  const common = { computeMetrics: undefined, liveOdds: false, onLiveOdds: vi.fn(), onLeave: vi.fn(), onRestart: vi.fn() };
  renderI18n(
    <>
      <Toaster />
      {role === 'practice' ? (
        <TableScreen client={client} {...common} />
      ) : (
        <TableScreen client={client} room={{ role, host: role === 'host' ? client : null, onCloseRoom, onCancelWait: vi.fn() }} {...common} />
      )}
    </>,
    lang,
  );
  return { onCloseRoom, count: (m: string) => client.calls.filter((c) => c.method === m).length, client };
}

async function openMenu() {
  const menu = screen.getByTestId('T-01.menu');
  menu.focus();
  fireEvent.click(menu);
  return { menu, sheet: await screen.findByTestId('T-05.sheet') };
}

const edit = (scenario: string, f: (v: PlayerView) => PlayerView) => editedClient(scenario, (s) => withView(s, f(s.view!)));
const titles = (sheet: HTMLElement) => within(sheet).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

describe('sections by role', () => {
  it.each([
    ['practice', 'practice-my-turn', ['Room', 'Game', 'You', 'Help']],
    ['host', 'my-turn', ['Room', 'Host tools', 'You', 'Help']],
    ['guest', 'waiting-next', ['Room', 'You', 'Help']],
  ] as const)('%s: %j', async (role, scenario, expected) => {
    show(createFakeClient(scenario), role);
    const { sheet } = await openMenu();
    expect(titles(sheet)).toEqual(expected);
    expect(within(sheet).queryByTestId('T-05.host') === null).toBe(role !== 'host');
    // Friend rooms: Copy invite link for host AND guest (D28 / D-7), the live-odds status line, Is this fair?
    expect(within(sheet).queryByTestId('T-05.copyInvite') === null).toBe(role === 'practice');
    expect(within(sheet).queryByTestId('T-05.fair') === null).toBe(role === 'practice');
  });

  // R1 close (w5-r1-design-pre 9.7 1): two fixed sentences. The old "{state}" slot read "Live odds: off — everyone
  // sees only their own" with odds off, a sentence that is only true while they are on.
  it.each([
    ['en', false, 'Live odds: off'],
    ['en', true, 'Live odds: on — everyone sees only their own'],
    ['ja', false, 'リアルタイム勝率：オフ'],
    ['ja', true, 'リアルタイム勝率：オン（各自、自分の分だけ）'],
  ] as const)('guest (%s), live odds %s: the status line reads %j; no toggle for a guest', async (lang, on, text) => {
    show(edit('waiting-next', (v) => ({ ...v, room: { ...v.room, settings: { ...v.room.settings, liveEquity: on } } })), 'guest', lang);
    const { sheet } = await openMenu();
    expect(within(sheet).getByTestId('T-05.liveOddsStatus').textContent).toBe(text);
    expect(within(sheet).queryByTestId('T-05.liveOdds')).toBeNull();
  });

  it('practice Help is Hand ranks + Keyboard shortcuts (no Is this fair?, no Connection tips — 9.7 8, play comfort 9)', async () => {
    show(createFakeClient('practice-my-turn'), 'practice');
    const { sheet } = await openMenu();
    const heading = within(sheet).getByRole('heading', { level: 3, name: 'Help' });
    const after: Element[] = [];
    for (let n = heading.nextElementSibling; n !== null && n.tagName !== 'H3'; n = n.nextElementSibling) after.push(n);
    const rows = after.filter((n) => n.querySelector('[role="switch"], button') !== null || n.matches('button'));
    expect(rows).toHaveLength(2);
    expect((rows[0] as HTMLElement).dataset.testid).toBe('T-05.handRanks');
    const description = 'F Fold · C Check or call · R Bet or raise · U Chips or BB · P Pause or resume · M Mute sound · T Show or hide bot thoughts';
    expect(within(rows[1] as HTMLElement).getByRole('switch', { name: 'Keyboard shortcuts', description })).toBeTruthy();
    expect(within(sheet).queryByTestId('T-05.connectTips')).toBeNull();
    expect(within(sheet).queryByTestId('T-05.liveOddsStatus')).toBeNull();
  });
});

describe('host tools', () => {
  it('Lock room, Change blinds (the four presets, from the next hand), Bot chatter, Live odds, Close room…', async () => {
    const { count, client, onCloseRoom } = show(createFakeClient('my-turn'), 'host');
    const { sheet } = await openMenu();
    const host = within(sheet).getByTestId('T-05.host');
    expect(within(host).getByText('Players already seated can still reconnect.')).toBeTruthy();
    fireEvent.click(within(host).getByTestId('T-05.lock'));
    expect(client.calls.find((c) => c.method === 'lock')!.args).toEqual([true]);
    expect(within(host).getByText('Change blinds')).toBeTruthy();
    expect(within(host).getByText('From the next hand')).toBeTruthy();
    fireEvent.click(within(host).getByTestId('T-05.blinds500')); // the fixture's pending 100/200 is the current choice
    expect(client.calls.find((c) => c.method === 'setBlinds')!.args).toEqual([250, 500]);
    fireEvent.click(within(host).getByTestId('T-05.liveOdds'));
    expect(client.calls.find((c) => c.method === 'setOption')!.args).toEqual([{ liveEquity: true }]);
    fireEvent.click(within(host).getByTestId('T-05.close'));
    expect(onCloseRoom).toHaveBeenCalledTimes(1);
    expect(count('close')).toBe(0); // R-08 asks first
  });

  it('pending blinds show next to the Blinds line ("→ 100/200 next hand")', async () => {
    show(edit('my-turn', (v) => patchView(v, { room: { pendingSettings: { sb: 100, bb: 200 } } })), 'host');
    const { sheet } = await openMenu();
    expect(within(sheet).getByTestId('T-05.blindsPending').textContent).toBe('→ 100/200 next hand');
  });

  it.each([
    ['running, in a hand', (v: PlayerView) => patchView(v, { room: { phase: 'IN_HAND', paused: false } }), 'T-05.pause', 'Pause after this hand', 'pause'],
    ['running, between hands', (v: PlayerView) => patchView(v, { room: { phase: 'BETWEEN_HANDS', paused: false }, me: { legal: null } }), 'T-05.pause', 'Pause', 'pause'],
    ['pending', (v: PlayerView) => patchView(v, { room: { phase: 'IN_HAND', paused: true } }), 'T-05.keepPlaying', 'Keep playing', 'resume'],
    ['paused', (v: PlayerView) => patchView(v, { room: { phase: 'PAUSED', paused: true }, me: { legal: null } }), 'T-05.resume', 'Resume', 'resume'],
  ] as const)('pause row %s: "%s" -> %s', async (_, f, testId, label, method) => {
    const { count, client } = show(edit('my-turn', f), 'host');
    const { menu, sheet } = await openMenu();
    const row = within(sheet).getByTestId(testId);
    expect(row.textContent).toBe(label);
    await act(async () => fireEvent.click(row));
    expect(count(method)).toBe(1);
    expect(screen.queryByTestId('T-05.sheet')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(client.calls.filter((c) => c.method === 'pause' || c.method === 'resume')).toHaveLength(1);
  });

  it('Keep playing (host): "Pause cancelled" is read, and the menu\'s "Pausing" toast closes with the pending state', async () => {
    const client = liveClient('my-turn');
    show(client, 'host');
    const { sheet } = await openMenu();
    await act(async () => fireEvent.click(within(sheet).getByTestId('T-05.pause')));
    const live = () => [...document.querySelectorAll('[data-sonner-toast]')].filter((el) => el.getAttribute('data-removed') !== 'true');
    await waitFor(() => expect(live()).toHaveLength(1));
    const running = client.getSnapshot();
    act(() => client.push((s) => withView(s, patchView(s.view!, { room: { paused: true } }))));
    act(() => client.push(running));
    await waitFor(() => expect(live()).toHaveLength(0));
    expect(screen.getByTestId('T-01.announcePolite').textContent).toBe('Pause cancelled');
  });

  it('CLOSING_AFTER_HAND: no pause row and no Change blinds; Lock, Bot chatter, Live odds and Close room… stay', async () => {
    show(edit('my-turn', (v) => patchView(v, { room: { phase: 'CLOSING_AFTER_HAND', closingAfterHand: true } })), 'host');
    const { sheet } = await openMenu();
    const host = within(sheet).getByTestId('T-05.host');
    for (const gone of ['T-05.pause', 'T-05.keepPlaying', 'T-05.resume', 'T-05.changeBlinds']) expect(within(host).queryByTestId(gone)).toBeNull();
    for (const kept of ['T-05.lock', 'T-05.chatter', 'T-05.liveOdds', 'T-05.close']) expect(within(host).getByTestId(kept)).toBeTruthy();
  });
});

describe('You: Sit out / Sit back in (US11 AC1; Sit back in hidden at stack 0 in every room — 4 d)', () => {
  const sittingOut = (stack: number) => (v: PlayerView) => {
    const seats = v.seats.map((s) => (s.occupant?.isMe ? { ...s, occupant: { ...s.occupant, status: 'SITTING_OUT' as const, stack, inHand: null } } : s));
    return patchView(v, { seats, me: { status: 'SITTING_OUT', legal: null, holeCards: null } });
  };

  it.each([
    ['practice', 'practice-my-turn'],
    ['host', 'my-turn'],
    ['guest', 'waiting-next'],
  ] as const)('%s: sitting out with chips -> Sit back in; with 0 chips -> no Sit back in', async (role, scenario) => {
    const { count } = show(edit(scenario, sittingOut(5000)), role);
    let { sheet } = await openMenu();
    fireEvent.click(within(sheet).getByTestId('T-05.sitIn'));
    expect(count('sit')).toBe(1);
    cleanup();
    show(edit(scenario, sittingOut(0)), role);
    ({ sheet } = await openMenu());
    expect(within(sheet).queryByTestId('T-05.sitIn')).toBeNull();
    expect(within(sheet).queryByText('Sit back in')).toBeNull();
  });

  it('playing: Sit out; the host\'s Leave table opens R-08 (a host closes the room, never leaves)', async () => {
    const { client } = show(createFakeClient('my-turn'), 'host');
    const { sheet } = await openMenu();
    fireEvent.click(within(sheet).getByTestId('T-05.sitOut'));
    expect(client.calls.find((c) => c.method === 'sit')!.args).toEqual(['out']);
    cleanup();
    const again = show(createFakeClient('my-turn'), 'host');
    const second = await openMenu();
    await act(async () => fireEvent.click(within(second.sheet).getByTestId('T-05.leave')));
    expect(again.onCloseRoom).toHaveBeenCalledTimes(1);
    expect(again.count('leave')).toBe(0);
  });
});

describe('Help in the table: a sheet, no navigation (AC-10)', () => {
  it('Is this fair? and Connection tips open the Help sheet over the table; the table stays', async () => {
    show(createFakeClient('waiting-next'), 'guest');
    const { sheet } = await openMenu();
    fireEvent.click(within(sheet).getByTestId('T-05.fair'));
    const help = await screen.findByTestId('S-03.sheet');
    expect(within(help).getByText('Is this fair?', { selector: 'h3' })).toBeTruthy();
    expect(within(help).getByTestId('S-03.connect')).toBeTruthy();
    expect(screen.getByTestId('T-01.felt')).toBeTruthy();
  });
});

// Full screen in You (home screen app task): a switch where the Fullscreen API exists; on an iPhone / iPad without it
// and not installed, the row that opens H-02's Add to Home Screen steps; nothing elsewhere. TableMenu is rendered on its
// own here: these rows do not depend on the table around it.
describe('You: Full screen', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
  const realMatchMedia = window.matchMedia;
  let fullscreen: Element | null = null;
  afterEach(() => {
    fullscreen = null;
    for (const [target, key] of [[document.documentElement, 'requestFullscreen'], [document, 'exitFullscreen'], [document, 'fullscreenElement'], [navigator, 'userAgent']] as const) {
      if (Object.prototype.hasOwnProperty.call(target, key)) Reflect.deleteProperty(target, key);
    }
    window.matchMedia = realMatchMedia;
  });
  const menu = () => renderWithActions(<TableMenu open onOpenChange={vi.fn()} view={fakeView('practice-my-turn')} liveOdds={false} onLiveOdds={vi.fn()} />, stubActions({ role: 'practice' }));
  const inYou = (sheet: HTMLElement, el: HTMLElement) => {
    const you = within(sheet).getByRole('heading', { level: 3, name: 'You' });
    const help = within(sheet).getByRole('heading', { level: 3, name: 'Help' });
    return Boolean(you.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && Boolean(help.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);
  };

  it('no Fullscreen API and not an iPhone (desktop Firefox-like, happy-dom): no full-screen row', async () => {
    menu();
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).queryByTestId('T-05.fullscreen')).toBeNull();
    expect(within(sheet).queryByTestId('T-05.fullscreenHowTo')).toBeNull();
  });

  it('Fullscreen API: a "Full screen" switch in You; on asks for <html>, follows fullscreenchange, off exits', async () => {
    const request = vi.fn(() => Promise.resolve());
    const exit = vi.fn(() => Promise.resolve());
    Object.defineProperty(document.documentElement, 'requestFullscreen', { value: request, configurable: true });
    Object.defineProperty(document, 'exitFullscreen', { value: exit, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => fullscreen, configurable: true });
    menu();
    const sheet = await screen.findByTestId('T-05.sheet');
    const toggle = within(sheet).getByRole('switch', { name: 'Full screen' });
    expect(toggle.getAttribute('data-testid')).toBe('T-05.fullscreen');
    expect(inYou(sheet, toggle)).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(request).toHaveBeenCalledTimes(1);
    act(() => {
      fullscreen = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('T-05.sheet')).toBeTruthy(); // the menu stays open
  });

  it('iPhone (no Fullscreen API): "Full screen (add to Home Screen)" opens the H-02 steps over the menu', async () => {
    Object.defineProperty(navigator, 'userAgent', { value: IPHONE, configurable: true });
    menu();
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).queryByRole('switch', { name: 'Full screen' })).toBeNull();
    const row = within(sheet).getByTestId('T-05.fullscreenHowTo');
    expect(row.textContent).toBe('Full screen (add to Home Screen)');
    expect(inYou(sheet, row)).toBe(true);
    fireEvent.click(row);
    const steps = await screen.findByTestId('H-02.sheet');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByTestId('T-05.sheet')).toBeTruthy();
  });

  it('iPhone already running as the Home Screen app: no row (it is full screen already)', async () => {
    Object.defineProperty(navigator, 'userAgent', { value: IPHONE, configurable: true });
    window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: query.includes('display-mode'), addEventListener() {}, removeEventListener() {} }) as MediaQueryList;
    menu();
    const sheet = await screen.findByTestId('T-05.sheet');
    expect(within(sheet).queryByTestId('T-05.fullscreenHowTo')).toBeNull();
  });
});
