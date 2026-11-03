// T-03 (AC-9, US25 AC1-AC4, SS17-AC1): plain text only, the Ack decides the input, no optimistic line, muted lines
// folded, the host-lost pause, no storage writes, and the follow / "New messages" rule once session's windows are full
// (last 100 lines, last 20 notices — review M-1).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatLine } from '@checky/engine/protocol';
import type { Ack, ClientNotice } from '@/session';
import { renderI18n } from '../testing/render';
import { ChatPanel } from './ChatPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const XSS = '<img src=x onerror=alert(1)>';
const line = (id: string, seat: number, text: string): ChatLine => ({ id, seat, name: `P${seat}`, kind: 'human', text, sys: null, handId: null, atMs: Number(id.replace(/\D/g, '')) || 1 });

function show(opts: { lines?: ChatLine[]; onSend?: (t: string) => Promise<Ack>; paused?: boolean; muted?: number[] } = {}) {
  const onSend = vi.fn(opts.onSend ?? (() => Promise.resolve({ ok: true } as Ack)));
  const r = renderI18n(<ChatPanel lines={opts.lines ?? []} notices={[]} view={null} muted={new Set(opts.muted ?? [])} onSend={onSend} paused={opts.paused ?? false} />);
  const input = () => screen.getByTestId('T-03.input') as HTMLInputElement;
  const send = async (text: string) => {
    fireEvent.change(input(), { target: { value: text } });
    await act(async () => fireEvent.submit(screen.getByTestId('T-03.composer')));
  };
  return { onSend, input, send, rerender: r.rerender };
}

describe('ChatPanel', () => {
  it('a hostile string is shown as characters: no element made, no script run, no links', () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert); // happy-dom has none; an executed onerror would call it
    show({ lines: [line('c1', 1, XSS), line('c2', 2, 'see https://example.com')] });
    const log = screen.getByTestId('T-03.log');
    expect(within(log).getByText(XSS)).toBeTruthy();
    expect(log.querySelector('img')).toBeNull();
    expect(log.querySelector('a')).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  it('{ok:true} clears the input; nothing is added before the H.CHAT line comes back (no optimistic line)', async () => {
    const { send, input, onSend } = show();
    await send('hello');
    expect(onSend).toHaveBeenCalledWith('hello');
    expect(input().value).toBe('');
    expect(screen.getByTestId('T-03.log').children).toHaveLength(0);
  });

  it('E-ACT-STALE (no answer in 2 s): silent, the text stays for the user to send again — no automatic resend', async () => {
    const { send, input, onSend } = show({ onSend: () => Promise.resolve({ ok: false, code: 'E-ACT-STALE' }) });
    await send('are you there');
    expect(input().value).toBe('are you there');
    expect(screen.getByTestId('T-03.error').textContent).toBe('');
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('E-CHAT-RATE: "Wait a moment…" for 1.5 s, text kept · E-CHAT-TOO-LONG: the length line · E-CHAT-BLOCKED: no input', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const answers: Ack[] = [{ ok: false, code: 'E-CHAT-RATE' }, { ok: false, code: 'E-CHAT-TOO-LONG' }, { ok: false, code: 'E-CHAT-BLOCKED' }];
    const { send, input } = show({ onSend: () => Promise.resolve(answers.shift()!) });
    await send('one');
    expect(screen.getByTestId('T-03.error').textContent).toBe('Wait a moment before sending again.');
    expect(input().value).toBe('one');
    await act(async () => vi.advanceTimersByTime(1500));
    expect(screen.getByTestId('T-03.error').textContent).toBe('');
    await send('two');
    expect(screen.getByTestId('T-03.error').textContent).toBe('Messages can be up to 200 characters.');
    await send('three');
    expect(screen.queryByTestId('T-03.input')).toBeNull();
    expect(screen.getByTestId('T-03.blocked').textContent).toBe("You can't send messages in this room.");
  });

  it('200 code points max (checked before sending), counter from 180; Enter while an IME composes does not send', async () => {
    const { send, input, onSend } = show();
    fireEvent.change(input(), { target: { value: 'a'.repeat(180) } });
    expect(screen.getByTestId('T-03.counter').textContent).toBe('180/200');
    await send('😀'.repeat(201));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId('T-03.error').textContent).toBe('Messages can be up to 200 characters.');
    fireEvent.change(input(), { target: { value: 'こんにちは' } });
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    Object.defineProperty(enter, 'isComposing', { value: true });
    input().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
  });

  it('a muted seat\'s lines fold to "Muted message"; the host-lost pause disables the input with its sentence', () => {
    show({ lines: [line('c1', 1, 'hidden words'), line('c2', 2, 'visible words')], muted: [1], paused: true });
    expect(screen.queryByText('hidden words')).toBeNull();
    expect(screen.getByText('Muted message')).toBeTruthy();
    expect(screen.getByText('visible words')).toBeTruthy();
    expect(screen.getByTestId('T-03.input').getAttribute('placeholder')).toBe('Chat is paused while the host reconnects.');
    expect((screen.getByTestId('T-03.input') as HTMLInputElement).disabled).toBe(true);
  });

  it('the list is a polite log of additions; empty shows the invitation to say hi', () => {
    show();
    const log = screen.getByTestId('T-03.log');
    expect([log.getAttribute('role'), log.getAttribute('aria-live'), log.getAttribute('aria-relevant')]).toEqual(['log', 'polite', 'additions']);
    expect(screen.getByTestId('T-03.empty').textContent).toBe('Say hi — or wait for the bots to start talking.');
  });

  it('chat writes nothing to storage (people\'s chat is memory only, US25 AC4)', async () => {
    const ls = vi.spyOn(Storage.prototype, 'setItem');
    const idb = { open: vi.fn() };
    vi.stubGlobal('indexedDB', idb); // happy-dom has none
    const { send } = show({ lines: [line('c1', 1, 'hi')] });
    await send('hello there');
    expect(ls).not.toHaveBeenCalled();
    expect(idb.open).not.toHaveBeenCalled();
  });
});

describe('ChatPanel at the session windows (100 lines, 20 notices — review M-1)', () => {
  const at = (n: number): ChatLine => ({ ...line(`c${n}`, 1, `line ${n}`), atMs: n });
  /** The last 100 lines ending at `last` (what ClientSnapshot.chat holds once full). */
  const window100 = (last: number) => Array.from({ length: 100 }, (_, i) => at(last - 99 + i));
  const blinds = (n: number): ClientNotice => ({ code: 'N-BLINDS-NEXT', p: { sb: n, bb: n * 2 }, atMs: n });

  /** Mounts the panel and gives the log a measurable scroll box (happy-dom has no layout). */
  function mount(lines: ChatLine[], notices: ClientNotice[] = []) {
    const onSend = vi.fn(() => Promise.resolve({ ok: true } as Ack));
    const ui = (ls: ChatLine[], ns: ClientNotice[]) => <ChatPanel lines={ls} notices={ns} view={null} muted={new Set()} onSend={onSend} paused={false} />;
    const r = renderI18n(ui(lines, notices));
    const log = screen.getByTestId('T-03.log');
    let height = 5000;
    let top = 0;
    const writes: number[] = [];
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => height });
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => {
        top = v;
        writes.push(v);
      },
    });
    const scrollTo = (v: number) => {
      top = v;
      fireEvent.scroll(log);
    };
    return { log, writes, scrollTo, grow: (h: number) => (height = h), rerender: (ls: ChatLine[], ns: ClientNotice[] = notices) => r.rerender(ui(ls, ns)) };
  }

  it('scrolled up at the cap: a new line (the oldest dropped, still 100) shows the New messages chip', () => {
    const m = mount(window100(100));
    m.scrollTo(0);
    m.rerender(window100(101));
    expect(screen.getByText('line 101')).toBeTruthy();
    expect(screen.queryByText('line 1')).toBeNull();
    expect(screen.getByTestId('T-03.newMessages').textContent).toBe('New messages');
  });

  it('at the bottom at the cap: a new line scrolls the log to the new bottom, no chip', () => {
    const m = mount(window100(100));
    m.scrollTo(4700); // 5000 - 4700 - 300 = 0 -> at the bottom
    m.grow(5040);
    m.rerender(window100(101));
    expect(m.writes.at(-1)).toBe(5040);
    expect(screen.queryByTestId('T-03.newMessages')).toBeNull();
  });

  it('the notice window moving keeps the notices already drawn (no remount = not read again) and still shows the chip', () => {
    const notices = Array.from({ length: 20 }, (_, i) => blinds(i + 1));
    const m = mount([], notices);
    const before = screen.getByText('Blinds 20/40 from the next hand');
    m.scrollTo(0);
    m.rerender([], [...notices.slice(1), blinds(21)]);
    expect(screen.getByText('Blinds 20/40 from the next hand')).toBe(before);
    expect(screen.getByText('Blinds 21/42 from the next hand')).toBeTruthy();
    expect(screen.getByTestId('T-03.newMessages')).toBeTruthy();
  });
});
