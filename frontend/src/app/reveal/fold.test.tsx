// Folding the bots' thoughts: the choice is kept for the next hands and stored, on every placement (>= 1024 side
// panel, < 1024 sheet, the arena's feed), and a folded panel still says what arrived.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientSnapshot } from '@/session';
import type { AppSettings } from '@/storage';
import { ArenaTable } from '../arena/ArenaTable';
import { noteTyping } from '../chat/typing';
import { TableScreen } from '../table/TableScreen';
import { renderRoutes, servicesWith } from '../testing/render';
import { liveClient, type LiveClient } from '../testing/table-fixtures';

let wide = true;
beforeEach(() => {
  wide = true;
  window.matchMedia = ((q: string) => ({ matches: q.includes('1024') ? wide : !q.includes('orientation'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  noteTyping(Number.NEGATIVE_INFINITY);
});
afterEach(cleanup);

async function mount(element: JSX.Element, settings: Partial<AppSettings> = {}) {
  const made = servicesWith();
  await made.storage.settings.patch(settings);
  const h = renderRoutes([{ path: '/', element }], '/', made);
  await act(async () => undefined); // the stored choice is read after the first render
  return h;
}
/** A table in the middle of a hand; reveal(id) ends one with the bots' reveal, next() starts another. */
async function table(friend: boolean, settings: Partial<AppSettings> = {}) {
  const client = liveClient('bot-reveal');
  const ended = client.getSnapshot();
  const view = ended.view!;
  const playing: ClientSnapshot = { ...ended, view: { ...view, result: null, hand: { ...view.hand!, handId: 'live', street: 'PREFLOP' }, room: { ...view.room, phase: 'IN_HAND' } } };
  client.push(playing);
  const common = { computeMetrics: undefined, liveOdds: false, onLiveOdds: vi.fn(), onLeave: vi.fn(), onRestart: vi.fn() };
  const h = await mount(
    friend ? <TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} {...common} /> : <TableScreen client={client} {...common} />,
    settings,
  );
  return {
    ...h,
    client,
    reveal: (id: string) => act(() => client.push((s) => ({ ...s, view: { ...view, result: { ...view.result!, handId: id }, hand: { ...view.hand!, handId: id } } }))),
    next: () => act(() => client.push((s) => ({ ...playing, chat: s.chat }))),
  };
}
const says = (client: LiveClient, id: string) => act(() => client.push((s) => ({ ...s, chat: [...s.chat, { ...s.chat[0]!, id, kind: 'human', seat: 1, text: id }] as ClientSnapshot['chat'] })));
const T = () => fireEvent.keyDown(window, { key: 't' });
const stored = async (h: { storage: { settings: { get(): Promise<AppSettings> } } }) => (await h.storage.settings.get()).thoughtsOpen;

describe('>= 1024, practice', () => {
  it('the button folds the panel to a rail and keeps the focus; the next reveal only marks it; unfolding shows it', async () => {
    const h = await table(false);
    const fold = screen.getByRole('button', { name: 'Hide bot thoughts' });
    expect(fold.getAttribute('aria-keyshortcuts')).toBe('T');
    const aside = screen.getByTestId('T-01.side');
    expect(aside.className).toContain('w-(--side-panel-w)');
    fold.focus();
    fireEvent.click(fold);
    expect(aside.className).toContain('w-14');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show bot thoughts' }));
    expect(screen.queryByTestId('T-02.thoughtsEmpty')).toBeNull();
    await waitFor(async () => expect(await stored(h)).toBe(false));
    h.reveal('h1');
    expect(screen.queryByTestId('T-02.revealPanel')).toBeNull();
    expect(screen.getByTestId('T-02.result')).toBeTruthy(); // who won stays in my area
    fireEvent.click(screen.getByRole('button', { name: 'Bot thoughts, 2 new' }));
    expect(screen.getByTestId('T-02.revealPanel')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('T-02.fold'));
    h.next();
    h.reveal('h2');
    expect(screen.getByTestId('T-02.revealPanel')).toBeTruthy(); // open again for the hands after
  });

  it('the T key does the same, and a stored choice shows on the first table', async () => {
    const h = await table(false, { thoughtsOpen: false });
    expect(screen.getByTestId('T-02.rail')).toBeTruthy();
    T();
    expect(screen.getByTestId('T-02.thoughtsEmpty')).toBeTruthy();
    await waitFor(async () => expect(await stored(h)).toBe(true));
    T();
    expect(screen.queryByTestId('T-02.thoughtsEmpty')).toBeNull();
  });
});

describe('>= 1024, friend room', () => {
  it('folded: chat lines are counted and Table talk opens on them; unfolded they count as read', async () => {
    const { client } = await table(true);
    says(client, 'one');
    fireEvent.click(screen.getByRole('button', { name: 'Hide side panel' }));
    expect(screen.queryByTestId('T-03.railBadge')).toBeNull(); // read while the panel was open
    says(client, 'two');
    says(client, 'three');
    expect(screen.getByTestId('T-03.railBadge').textContent).toBe('2');
    fireEvent.click(within(screen.getByTestId('T-02.side')).getByRole('button', { name: 'Chat, 2 new' })); // the HUD's own button is < 1024 only (CSS)
    expect(screen.getByTestId('T-03.tab').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('T-02.side').textContent).toContain('three');
    fireEvent.click(screen.getByTestId('T-02.fold'));
    expect(screen.queryByTestId('T-03.railBadge')).toBeNull();
  });

  it('Bot thoughts on the rail opens that tab in the middle of a hand', async () => {
    await table(true, { thoughtsOpen: false });
    fireEvent.click(screen.getByTestId('T-02.rail'));
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
  });
});

describe('< 1024', () => {
  beforeEach(() => {
    wide = false;
  });

  it('closing the sheet keeps it closed on the next hand, with the button marked; opening it brings it back for good', async () => {
    const h = await table(false);
    h.reveal('h1');
    fireEvent.click(within(screen.getByTestId('T-02.sheet')).getByRole('button', { name: 'Hide bot thoughts' }));
    expect(screen.queryByTestId('T-02.reopenBadge')).toBeNull(); // seen
    h.next();
    h.reveal('h2');
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    expect(screen.getByTestId('T-01.slot').dataset.mode).toBe('next'); // the next step stays in its slot
    fireEvent.click(screen.getByRole('button', { name: 'Bot thoughts, 2 new' }));
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
    h.next();
    h.reveal('h3');
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
  });

  it('T closes and opens this hand\'s sheet, and does nothing while there is none', async () => {
    const h = await table(false);
    T();
    h.reveal('h1');
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
    T();
    expect(screen.queryByTestId('T-02.sheet')).toBeNull();
    T();
    expect(screen.getByTestId('T-02.sheet')).toBeTruthy();
  });
});

describe('arena', () => {
  const arena = (settings: Partial<AppSettings> = {}) => mount(<ArenaTable client={liveClient('arena')} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} />, settings);

  it.each([true, false])('the live feed folds and unfolds by button and T, side panel %s', async (side) => {
    wide = side;
    await arena();
    const list = () => screen.getByTestId('A-02.thoughtFeed').querySelector('ol')!;
    expect(list().hidden).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Hide bot thoughts' }));
    expect(list().hidden).toBe(true);
    if (side) expect(screen.getByTestId('T-01.side').className).toContain('w-14');
    T();
    expect(list().hidden).toBe(false);
  });
});
