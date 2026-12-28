// The table chat on the real TableScreen (3-3 AC-21, AC-9; R2 review M-1). The ChatPanel unit tests keep one panel
// mounted the whole time; on the table it is not: >= 1024 a reveal switches the side panel to "Bot thoughts" after
// every hand with bots, < 1024 the chat is a sheet mounted only while open, and H-01 "Back to the table" unmounts the
// whole table while the client lives on. These tests drive those paths with a live fake client:
//   A  >= 1024: notice -> reveal (tab switch) -> next hand without the bot -> back to Table talk: the line, the same
//      log node and the draft are all still there
//   B  < 1024: the notice arrives while the sheet is closed, the bot leaves, then the sheet opens: the line is there
//   C  < 1024: a departed LLM bot's line still says "AI · GPT", never "House" (D31 P8)
//   D  < 1024: the draft and E-CHAT-BLOCKED survive closing the sheet
//   E  >= 1024: a bot line and the view emptying its seat applied before React renders once: still "AI · GPT"
//   F  room begun in TableSessionProvider, no table mounted (before the first one, or H-01 "Back to the table"):
//      entries that arrive meanwhile keep their bot; the draft survives the table unmounting
//   §11.4  >= 1024: the next hand puts the side panel back on Table talk (design-pre §11.4)
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatLine, PlayerView } from '@checky/engine/protocol';
import { createFakeClient, type Ack, type ClientNotice } from '@/session';
import { noteTyping } from '../chat/typing';
import { TableSessionProvider, useTableSession } from '../room/TableSessionProvider';
import { renderI18n } from '../testing/render';
import { liveClient, type LiveClient } from '../testing/table-fixtures';
import { TableScreen } from './TableScreen';

let wide = true;
beforeEach(() => {
  wide = true;
  window.matchMedia = ((q: string) => ({
    matches: q.includes('1024') ? wide : !q.includes('orientation'),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  noteTyping(Number.NEGATIVE_INFINITY);
});
afterEach(() => cleanup());

// my-turn: 3 = Ada (rule bot), 5 = Lena (LLM bot, openai) whose line "I will stick around…" is already in the chat.
const ADA = 3;
const LENA = 5;
const ROOM = { role: 'guest' as const, host: null, onCloseRoom: () => undefined, onCancelWait: () => undefined };

function table(client: LiveClient) {
  return <TableScreen client={client} room={ROOM} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;
}
const leaves = (seat: number, atMs = Date.now()): ClientNotice => ({ code: 'N-BOT-NEXT-HAND', p: { seat, change: 'remove' }, atMs });
const reveal = (): PlayerView => createFakeClient('bot-reveal').getSnapshot().view!;
/** The next hand's view with `seat` empty (the bot has left). */
const without = (v: PlayerView, seat: number): PlayerView => ({
  ...v,
  seats: v.seats.map((s) => (s.seat === seat ? { seat: s.seat, occupant: null } : s)),
  hand: v.hand === null ? null : { ...v.hand, handId: 'next-hand', no: v.hand.no + 1, actions: [] },
  result: null,
});
const lenaSays = (id: string, text: string): ChatLine => ({ id, seat: LENA, name: 'Lena', kind: 'bot', text, sys: null, handId: null, atMs: Date.now() });
const botRow = (text: string) => [...screen.getByTestId('T-03.log').querySelectorAll('[data-chat-kind="bot"]')].find((el) => el.textContent?.includes(text));
const input = () => screen.getByTestId('T-03.input') as HTMLInputElement;
const openChat = () => fireEvent.click(screen.getByTestId('T-01.chat'));
const closeChat = () => fireEvent.click(within(screen.getByTestId('T-03.sheet')).getByRole('button', { name: 'Close' }));

describe('A (>= 1024): the hand-end switch to Bot thoughts keeps Table talk mounted', () => {
  it('the notice line, the same log node and the draft are there after the reveal and the next hand without Ada', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    fireEvent.change(input(), { target: { value: 'nice hand' } });
    noteTyping(Number.NEGATIVE_INFINITY); // typed long ago: no input protection, the reveal does switch
    const log = screen.getByTestId('T-03.log');
    act(() => client.push((s) => ({ ...s, notices: [...s.notices, leaves(ADA)] })));
    expect(log.textContent).toContain('Ada leaves after this hand.');

    act(() => client.push((s) => ({ ...s, view: reveal() })));
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('T-03.log')).toBe(log); // still mounted, only hidden
    const hidden = log.closest('[role="tabpanel"]')!;
    expect(hidden.getAttribute('data-state')).toBe('inactive');
    // Re-review m-10 T01/T17: happy-dom computes no CSS, so the hiding is pinned by its utilities — visibility: hidden
    // (out of the accessibility tree, focus and clicks) and laid over the thoughts box, not beside it.
    for (const c of ['data-[state=inactive]:invisible', 'data-[state=inactive]:absolute', 'data-[state=inactive]:inset-0']) expect(hidden.className.split(' ')).toContain(c);

    act(() => client.push((s) => ({ ...s, view: without(client.getSnapshot().view!, ADA) })));
    fireEvent.mouseDown(screen.getByTestId('T-03.tab'), { button: 0 });
    expect(screen.getByTestId('T-03.tab').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('T-03.log')).toBe(log);
    expect(log.closest('[role="tabpanel"]')?.getAttribute('data-state')).toBe('active');
    expect(log.textContent).toContain('Ada leaves after this hand.');
    expect(input().value).toBe('nice hand');
  });
});

// design-pre §11.4 (lead R2-L17, re-review m-11, MS-R2 O-4): when the next hand starts, a side panel the reveal left on
// "Bot thoughts" goes back to "Table talk" — unconditionally, with no focus move; a tab picked by hand mid-hand and a
// PAUSED table after the reveal keep Bot thoughts.
describe('>= 1024: back to Table talk when the next hand starts', () => {
  it('reveal -> Bot thoughts -> next hand: Table talk selected, the same log node, the draft kept (failed: Bot thoughts)', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    fireEvent.change(input(), { target: { value: 'nice hand' } });
    noteTyping(Number.NEGATIVE_INFINITY);
    const log = screen.getByTestId('T-03.log');
    act(() => client.push((s) => ({ ...s, view: reveal() })));
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
    act(() => client.push((s) => ({ ...s, view: without(client.getSnapshot().view!, ADA) })));
    expect(screen.getByTestId('T-03.tab').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('T-03.log')).toBe(log);
    expect(log.closest('[role="tabpanel"]')?.getAttribute('data-state')).toBe('active');
    expect(input().value).toBe('nice hand');
  });

  it('focus on the Bot thoughts tab stays on that tab when the selection goes back (no focus move)', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    noteTyping(Number.NEGATIVE_INFINITY);
    act(() => client.push((s) => ({ ...s, view: reveal() })));
    screen.getByTestId('T-02.tab').focus();
    act(() => client.push((s) => ({ ...s, view: without(client.getSnapshot().view!, ADA) })));
    expect(screen.getByTestId('T-03.tab').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(screen.getByTestId('T-02.tab'));
  });

  it('Bot thoughts picked by hand during a hand stays through the hand\'s snapshots', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    fireEvent.mouseDown(screen.getByTestId('T-02.tab'), { button: 0 });
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
    for (let i = 0; i < 3; i += 1) act(() => client.push((s) => ({ ...s, notices: [...s.notices, { code: 'N-RESUMED', p: {}, atMs: i }] })));
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
  });

  it('PAUSED after the reveal keeps the result, so Bot thoughts stays', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    noteTyping(Number.NEGATIVE_INFINITY);
    act(() => client.push((s) => ({ ...s, view: reveal() })));
    act(() => client.push((s) => ({ ...s, view: { ...s.view!, room: { ...s.view!.room, phase: 'PAUSED', paused: true } } })));
    expect(screen.getByTestId('T-02.tab').getAttribute('aria-selected')).toBe('true');
  });
});

describe('< 1024: the chat sheet mounts the panel only while open', () => {
  beforeEach(() => {
    wide = false;
  });

  it('B: a notice that came while the sheet was closed is there after the bot left', async () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    act(() => client.push((s) => ({ ...s, notices: [...s.notices, leaves(ADA)] })));
    act(() => client.push((s) => ({ ...s, view: without(s.view!, ADA) })));
    openChat();
    expect((await screen.findByTestId('T-03.log')).textContent).toContain('Ada leaves after this hand.');
  });

  it('C: a departed LLM bot\'s line keeps "AI · GPT" — not "House"', async () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    act(() => client.push((s) => ({ ...s, view: without(s.view!, LENA) })));
    openChat();
    await screen.findByTestId('T-03.log');
    const row = botRow('I will stick around for one more card.')!;
    expect(row.textContent).toContain('AI · GPT');
    expect(row.textContent).not.toContain('House');
  });

  it('D: the draft survives closing the sheet; so does E-CHAT-BLOCKED', async () => {
    const base = liveClient('my-turn');
    let answer: Ack = { ok: false, code: 'E-ACT-STALE' };
    const client: LiveClient = { ...base, chat: () => Promise.resolve(answer) };
    renderI18n(table(client));
    openChat();
    fireEvent.change(await screen.findByTestId('T-03.input'), { target: { value: 'half a thought' } });
    closeChat();
    await waitFor(() => expect(screen.queryByTestId('T-03.sheet')).toBeNull());
    openChat();
    expect(((await screen.findByTestId('T-03.input')) as HTMLInputElement).value).toBe('half a thought');

    answer = { ok: false, code: 'E-CHAT-BLOCKED' };
    await act(async () => fireEvent.submit(screen.getByTestId('T-03.composer')));
    expect(screen.getByTestId('T-03.blocked')).toBeTruthy();
    closeChat();
    await waitFor(() => expect(screen.queryByTestId('T-03.sheet')).toBeNull());
    openChat();
    expect(await screen.findByTestId('T-03.blocked')).toBeTruthy();
    expect(screen.queryByTestId('T-03.input')).toBeNull();
  });
});

describe('E (>= 1024): two snapshots applied before one render', () => {
  it('Lena\'s line, then the view with her seat empty, in one batch: the line still says "AI · GPT"', () => {
    const client = liveClient('my-turn');
    renderI18n(table(client));
    act(() => {
      client.push((s) => ({ ...s, chat: [...s.chat, lenaSays('b9', 'Last word from me.')] }));
      client.push((s) => ({ ...s, view: without(s.view!, LENA) }));
    });
    expect(botRow('Last word from me.')!.textContent).toContain('AI · GPT');
  });
});

describe('F: the table unmounted while the room goes on (H-01 "Back to the table")', () => {
  function Begin({ client }: { client: LiveClient }) {
    const { begin } = useTableSession();
    useEffect(() => begin({ role: 'guest', client, code: 'K7M2Q9XRT4' }), [begin, client]);
    return null;
  }

  it('begun, no table drawn yet: entries that arrive before the first table keep their bot (begin starts the pins)', () => {
    const client = liveClient('my-turn');
    const ui = (seated: boolean) => (
      <TableSessionProvider>
        <Begin client={client} />
        {seated ? table(client) : null}
      </TableSessionProvider>
    );
    const r = renderI18n(ui(false));
    act(() => {
      client.push((s) => ({ ...s, notices: [...s.notices, leaves(LENA)] }));
      client.push((s) => ({ ...s, chat: [...s.chat, lenaSays('b11', 'Hello, table.')] }));
    });
    act(() => client.push((s) => ({ ...s, view: without(s.view!, LENA) })));
    r.rerender(ui(true));
    expect(screen.getByTestId('T-03.log').textContent).toContain('Lena leaves after this hand.');
    expect(botRow('Hello, table.')!.textContent).toContain('AI · GPT');
  });

  it('entries that arrive while no table is mounted keep their bot; the draft is still in the input', () => {
    const client = liveClient('my-turn');
    const ui = (seated: boolean) => (
      <TableSessionProvider>
        <Begin client={client} />
        {seated ? table(client) : null}
      </TableSessionProvider>
    );
    const r = renderI18n(ui(true));
    fireEvent.change(input(), { target: { value: 'brb' } });
    r.rerender(ui(false)); // to H-01: the client and the room live on in the provider
    expect(screen.queryByTestId('T-03.log')).toBeNull();
    act(() => {
      client.push((s) => ({ ...s, notices: [...s.notices, leaves(LENA)] }));
      client.push((s) => ({ ...s, chat: [...s.chat, lenaSays('b10', 'Good luck, all.')] }));
    });
    act(() => client.push((s) => ({ ...s, view: without(s.view!, LENA) })));
    r.rerender(ui(true)); // Back to the table
    expect(screen.getByTestId('T-03.log').textContent).toContain('Lena leaves after this hand.');
    expect(botRow('Good luck, all.')!.textContent).toContain('AI · GPT');
    expect(input().value).toBe('brb');
  });

  // Lead R2-L19 (3-3 notes §24.5 ③ · re-review O-9): the table's own state was reset by the remount — the seats I muted,
  // "Mute all bots" and the < 1024 chat button's unread count. They now live in the client's chat memory.
  it('< 1024: a muted seat, Mute all bots and the unread count survive H-01; lines that came meanwhile count (failed: reset)', async () => {
    wide = false;
    const client = liveClient('my-turn');
    const kenji = 1;
    const ui = (seated: boolean) => (
      <TableSessionProvider>
        <Begin client={client} />
        {seated ? table(client) : null}
      </TableSessionProvider>
    );
    const said = (id: string, text: string): ChatLine => ({ id, seat: kenji, name: 'Kenji', kind: 'human', text, sys: null, handId: null, atMs: Date.now() });
    const r = renderI18n(ui(true));
    fireEvent.click(screen.getByTestId(`T-01.seatButton${kenji}`));
    fireEvent.click(await screen.findByTestId(`T-01.mute${kenji}`));
    fireEvent.click(screen.getByTestId('T-01.menu'));
    fireEvent.click(await screen.findByTestId('T-05.muteBots'));
    expect(screen.getByTestId('T-05.muteBots').getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    act(() => client.push((s) => ({ ...s, chat: [...s.chat, said('k1', 'one')] })));
    expect(screen.getByTestId('T-01.chatBadge').textContent).toBe('1');

    r.rerender(ui(false)); // H-01
    act(() => client.push((s) => ({ ...s, chat: [...s.chat, said('k2', 'two'), said('k3', 'three')] })));
    r.rerender(ui(true)); // Back to the table

    expect(screen.getByTestId('T-01.chatBadge').textContent).toBe('3');
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect((await screen.findByTestId('T-05.muteBots')).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    openChat();
    const log = await screen.findByTestId('T-03.log');
    expect(log.textContent).not.toContain('three');
    expect(within(log).getAllByText('Muted message').length).toBeGreaterThanOrEqual(3);
    expect(botRow('I will stick around for one more card.')).toBeUndefined(); // bot lines hidden while bots are muted
  });
});

// Re-review m-10 T02/T03/T04 (design-pre §4.2, review m-5): while /join's dialog for another room's link covers the
// table (`covered`), the table's own layers close so that the dialog is the only one — the menu sheet, the Leave
// confirmation and Help too, not only the chat sheet and a seat Popover (JoinScreen.hash.test).
describe('covered closes every table layer', () => {
  const ui = (client: LiveClient, covered: boolean) => (
    <TableScreen client={client} room={ROOM} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} covered={covered} />
  );
  const layers = () => document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length;

  it('the menu sheet', async () => {
    const client = liveClient('my-turn');
    const r = renderI18n(ui(client, false));
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect(layers()).toBe(1);
    r.rerender(ui(client, true));
    await waitFor(() => expect(layers()).toBe(0));
  });

  it('the table Leave confirmation', async () => {
    const client = liveClient('my-turn');
    const r = renderI18n(ui(client, false));
    fireEvent.click(screen.getByTestId('T-01.leave'));
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    r.rerender(ui(client, true));
    await waitFor(() => expect(layers()).toBe(0));
  });

  it('Help (opened from the menu)', async () => {
    const client = liveClient('my-turn');
    const r = renderI18n(ui(client, false));
    fireEvent.click(screen.getByTestId('T-01.menu'));
    fireEvent.click(await screen.findByTestId('T-05.fair'));
    expect(await screen.findByTestId('S-03.sheet')).toBeTruthy();
    r.rerender(ui(client, true));
    await waitFor(() => expect(screen.queryByTestId('S-03.sheet')).toBeNull());
    expect(layers()).toBe(0);
  });
});
