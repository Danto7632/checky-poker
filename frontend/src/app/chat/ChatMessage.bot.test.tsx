// Bot chat lines (3-3 AC-9; US26, components 4.2, C-AC2, D31 P7): avatar 20 + name + BotBadge + the text in a bubble
// with lang = the room language; model output is plain text (no element, no script, no link); "Mute all bots" hides
// bot lines on my screen only; a bot's line keeps its name and avatar after the bot left (pinned).
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotInfo, ChatLine, PlayerView } from '@checky/engine/protocol';
import { createFakeClient } from '@/session';
import { renderI18n } from '../testing/render';
import { fakeView } from '../testing/table-fixtures';
import { createDraftStore, NO_PINS, pinChat, type ChatPins } from './chat-memory';
import { ChatMessage } from './ChatMessage';
import { ChatPanel } from './ChatPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const XSS = '<img src=x onerror=alert(1)>';
const botLine = (text: string, id = 'b1', seat = 5): ChatLine => ({ id, seat, name: 'Lena', kind: 'bot', text, sys: null, handId: null, atMs: 5 });
const LENA: BotInfo = { engine: 'llm', provider: 'openai', model: 'gpt-5-mini', label: 'Lena', style: 'tight' };

describe('ChatMessage bot line', () => {
  it('a hostile model line is characters only (no img, no script, no link); lang = the room language', () => {
    const alert = vi.fn();
    vi.stubGlobal('alert', alert);
    renderI18n(<div><ChatMessage line={botLine(`${XSS} see https://example.com`)} muted={false} roomLang="ja" bot={LENA} /></div>);
    const bubble = screen.getByText(`${XSS} see https://example.com`);
    expect(bubble.getAttribute('lang')).toBe('ja');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('a')).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  it('BotAvatar 20 (a square with a face, no letters) + name + BotBadge "AI · GPT"', () => {
    renderI18n(<div><ChatMessage line={botLine('Calling.')} muted={false} roomLang="en" bot={LENA} /></div>);
    const row = document.querySelector('[data-chat-kind="bot"]')!;
    const avatar = row.querySelector('.rounded-xs[aria-hidden="true"]')!;
    expect(avatar.querySelector('[data-face]')).not.toBeNull();
    expect(avatar.textContent).toBe('');
    expect(row.textContent).toContain('Lena');
    expect(row.textContent).toContain('AI · GPT');
  });
});

describe('ChatPanel with bots', () => {
  const view = fakeView('my-turn'); // seat 5 Lena = openai LLM bot
  const pinned = (v: PlayerView, lines: ChatLine[], prev: ChatPins = NO_PINS) => pinChat(prev, { ...createFakeClient('my-turn').getSnapshot(), view: v, chat: lines, notices: [] });
  const panel = (lines: ChatLine[], pins: ChatPins, botsMuted = false) => (
    <ChatPanel lines={lines} notices={[]} pins={pins} draft={createDraftStore()} roomLang="en" muted={new Set()} onSend={vi.fn()} paused={false} botsMuted={botsMuted} />
  );
  it('"Mute all bots" leaves bot lines out (people\'s lines stay)', () => {
    const human: ChatLine = { id: 'h1', seat: 1, name: 'Kenji', kind: 'human', text: 'nice', sys: null, handId: null, atMs: 6 };
    const lines = [botLine('Calling.'), human];
    const { rerender } = renderI18n(panel(lines, pinned(view, lines)));
    expect(within(screen.getByTestId('T-03.log')).getByText('Calling.')).toBeTruthy();
    rerender(panel(lines, pinned(view, lines), true));
    expect(within(screen.getByTestId('T-03.log')).queryByText('Calling.')).toBeNull();
    expect(within(screen.getByTestId('T-03.log')).getByText('nice')).toBeTruthy();
  });

  it('the bot left: its line keeps the avatar and badge it had (pinned when it arrived)', () => {
    const lines = [botLine('Calling.')];
    const first = pinned(view, lines);
    const { rerender } = renderI18n(panel(lines, first));
    const gone = { ...view, seats: view.seats.map((s) => (s.seat === 5 ? { seat: 5, occupant: null } : s)) };
    rerender(panel(lines, pinned(gone, lines, first)));
    expect(screen.getByTestId('T-03.log').textContent).toContain('AI · GPT');
  });
});
