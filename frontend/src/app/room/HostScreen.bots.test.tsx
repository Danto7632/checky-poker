// /host with the BYOK API and the R-02 waiting card, as the host really meets them (story 3-3 AC-7):
//   R2-L3  (re-review N-1, MS-R2 D-2) a host with a saved key sees the AI item's provider line on "+", not "Add an AI
//          key first" — /host draws the table before the game services resolve (useGameServices starts 'loading', so
//          the table's first render has no BYOK API).
//   R2-L4  (MS-R2 D-1) while the room waits, the empty seats' "+" around the R-02 card take a mouse click and the
//          keyboard; the card itself stays clickable.
//   R2-L5  (MS-R2 D-3) R-07 after the room closed badges an AI bot from the client's last view, not as "House".
// The game services are a mock whose `ai` is a fake BYOK API (obviously fake keys only).
import { useEffect } from 'react';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSettings } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { renderRoutes } from '../testing/render';
import { editedClient, liveClient } from '../testing/table-fixtures';
import { fakeAi, fakeDecider, type FakeAi } from '../testing/fake-ai';
import HostScreen from './HostScreen';
import { useTableSession } from './TableSessionProvider';

// The mock reads the current fake through this holder, so each test chooses its saved keys.
const holder: { ai: FakeAi } = { ai: fakeAi() };

vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  const game = {
    diagnose: () => Promise.resolve({ relaysOpen: 0, relaysTotal: 8, natHint: 'unknown', turn: 'off', online: true }),
    devTap: () => null,
    computeMetrics: () => new Promise(() => undefined),
    parseRoomCode: (s: string) => s,
    get ai() {
      return holder.ai;
    },
  } as unknown as GameServices;
  return { ...real, loadGameServices: () => Promise.resolve(game) };
});

afterEach(cleanup);

const SETTINGS: RoomSettings = { seatCount: 4, sb: 100, bb: 200, startStack: 20000, turnSeconds: 60, liveEquity: false, botChatter: true };

/** Starts the room the way R-01 does (session.begin with the room's decider, then /host). */
function Seed({ client }: { client: FakeClient }) {
  const session = useTableSession();
  const navigate = useNavigate();
  useEffect(() => {
    session.begin({ role: 'host', client, settings: SETTINGS, decider: fakeDecider() });
    void navigate('/host');
    // once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function hostWith(client: FakeClient) {
  renderRoutes([{ path: '/seed', element: <Seed client={client} /> }, { path: '/host', element: <HostScreen /> }], '/seed');
}

async function waitingHost() {
  hostWith(createFakeClient('waiting'));
  await screen.findByTestId('R-02.card');
  // Let the game services' promise settle: the first table render had no BYOK API.
  await act(() => new Promise((r) => setTimeout(r, 0)));
}

/** The second line of the "+" menu's AI item for empty seat 1. */
async function aiItemLine(): Promise<string> {
  fireEvent.click(screen.getByTestId('T-01.addSeat1'));
  const text = (await screen.findByTestId('T-04.ai')).textContent ?? '';
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  return text;
}

describe('R2-L3: the "+" AI item follows the saved keys once the BYOK API arrives', () => {
  beforeEach(() => {
    holder.ai = fakeAi();
  });

  it('a key already saved: the providers line, not "Add an AI key first" (failed on the mount-time read)', async () => {
    holder.ai = fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' });
    await waitingHost();
    const line = await aiItemLine();
    expect(line).toContain('GPT, Claude, Gemini or a local model');
    expect(line).not.toContain('Add an AI key first');
  });

  it('no key saved: "Add an AI key first"', async () => {
    await waitingHost();
    expect(await aiItemLine()).toContain('Add an AI key first');
  });

  it('keys.list() is read when the API arrives, not on every snapshot render (m-8 kept)', async () => {
    // 4-3 AC-17 ⑤ (Thomas re-review 3 O-16): the "+" menu opening and closing is Popover state and does not re-render
    // the table, so it proved nothing; snapshot pushes do re-render TableScreen (useBotTable) — the reads must not grow.
    holder.ai = fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' });
    const client = liveClient('waiting');
    hostWith(client);
    await screen.findByTestId('R-02.card');
    await act(() => new Promise((r) => setTimeout(r, 0)));
    const reads = vi.mocked(holder.ai.keys.list).mock.calls.length;
    expect(reads).toBeGreaterThanOrEqual(1);
    // A new snapshot object each time: TableScreen (and useBotTable in it) renders again for every push.
    for (let k = 0; k < 4; k += 1) act(() => client.push((s) => ({ ...s })));
    expect(screen.getByTestId('R-02.card')).toBeTruthy();
    expect(vi.mocked(holder.ai.keys.list).mock.calls.length).toBe(reads);
  });
});

/**
 * The browser's hit test at an empty seat's "+" while R-02 waits. The overlay wrapper is `absolute inset-0` over the
 * felt row, above the seats, and the card in it does not cover most "+" (MS-R2 run 1: 4 of 5 at 1280 x 900). So the
 * point lands on the wrapper unless the wrapper is pointer-events-none, and on the "+" under it otherwise. happy-dom
 * has no layout and no dependable pointer-events cascade (it applies the `*:` child rule to the wrapper itself and does
 * not inherit the property), so this reads the utilities the browser would; the real-browser elementFromPoint check is
 * in the impl notes (frontend.md section 25).
 */
function hitAt(plus: HTMLElement): HTMLElement {
  const overlay = screen.getByTestId('T-01.overlay');
  expect(overlay.contains(plus)).toBe(false); // the "+" is a felt seat, under the overlay
  return overlay.classList.contains('pointer-events-none') ? plus : overlay;
}

/** Whether an element inside the overlay takes the pointer back (directly, or as a child of the `*:` wrapper). */
function takesPointer(el: HTMLElement): boolean {
  const overlay = screen.getByTestId('T-01.overlay');
  if (el.closest('.pointer-events-auto') !== null) return true;
  const child = [...overlay.children].find((c) => c.contains(el));
  return child !== undefined && overlay.classList.contains('*:pointer-events-auto');
}

describe('R2-L4: the R-02 overlay does not block the empty seats around the card', () => {
  beforeEach(() => {
    holder.ai = fakeAi({ openai: 'sk-TEST-aaaaaaaaaaaaaaaa' });
  });

  it('mouse: a click at a "+" reaches it and opens the add-seat menu (failed: the wrapper took it)', async () => {
    await waitingHost();
    const user = userEvent.setup();
    for (const seat of [1, 2, 3]) {
      await user.click(hitAt(screen.getByTestId(`T-01.addSeat${seat}`)));
      expect(await screen.findByTestId('T-04.menu')).toBeTruthy();
      await user.keyboard('{Escape}');
      expect(screen.queryByTestId('T-04.menu')).toBeNull();
    }
  });

  it('mouse: the card itself still takes the pointer (Copy link, Add a bot)', async () => {
    await waitingHost();
    const card = screen.getByTestId('R-02.card');
    expect(takesPointer(card)).toBe(true);
    expect(takesPointer(within(card).getByTestId('R-02.copyLink'))).toBe(true);
  });

  it('keyboard: Tab reaches the "+" with R-02 open, Enter opens the menu, Escape closes it with focus back on "+"', async () => {
    await waitingHost();
    const user = userEvent.setup();
    const plus = screen.getByTestId('T-01.addSeat2');
    for (let i = 0; i < 40 && document.activeElement !== plus; i += 1) await user.tab();
    expect(document.activeElement).toBe(plus);
    await user.keyboard('{Enter}');
    const menu = await screen.findByTestId('T-04.menu');
    expect(within(menu).getByTestId('T-04.ai').textContent).toContain('GPT, Claude, Gemini or a local model');
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('T-04.menu')).toBeNull();
    expect(document.activeElement).toBe(plus);
  });
});

describe('R2-L5: R-07 on /host badges bots from the last view', () => {
  it('Close room with an AI bot seated: "AI · GPT" on its row, "House" on the rule bots (failed: all "House")', async () => {
    const summary = createFakeClient('closed').getSnapshot().closed!;
    hostWith(editedClient('my-turn', (s) => ({ ...s, conn: { ...s.conn, stage: 'closed' }, closed: summary })));
    const table = await screen.findByTestId('R-07.table');
    const row = (name: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(name))!;
    expect(row('Lena').textContent).toContain('AI · GPT');
    expect(row('Ada').textContent).toContain('House');
  });
});
