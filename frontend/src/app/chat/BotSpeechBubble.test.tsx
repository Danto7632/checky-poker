// BotSpeechBubble (3-3 AC-9; components 4.4, M-SPEECH): the bot's newest line of THIS hand next to its seat for 4 s or
// until the next action, plain text, lang = the room language; "Mute all bots" (TableMenu, my screen only) hides it.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatLine } from '@checky/engine/protocol';
import { TableScreen } from '../table/TableScreen';
import { renderI18n } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function table() {
  const client = liveClient('practice-my-turn');
  renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
  const handId = client.getSnapshot().view!.hand!.handId;
  const bot = client.getSnapshot().view!.seats.find((s) => s.occupant?.kind === 'bot')!;
  const say = (text: string, id: string, hand = handId) =>
    act(() => client.push((s) => ({ ...s, chat: [...s.chat, { id, seat: bot.seat, name: bot.occupant!.name, kind: 'bot', text, sys: null, handId: hand, atMs: Date.now() } satisfies ChatLine] })));
  return { client, seat: bot.seat, say };
}

describe('BotSpeechBubble', () => {
  it('shows the line as text for 4 s, then goes; an old hand\'s line never shows', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { seat, say } = table();
    say('<b>Too rich</b> for me.', 'x1');
    const bubble = screen.getByTestId(`T-01.speech${seat}`);
    expect(bubble.textContent).toBe('<b>Too rich</b> for me.');
    expect(bubble.querySelector('b')).toBeNull();
    expect(bubble.getAttribute('lang')).toBe('en');
    act(() => vi.advanceTimersByTime(3999));
    expect(screen.getByTestId(`T-01.speech${seat}`)).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByTestId(`T-01.speech${seat}`)).toBeNull();
    say('old hand', 'x2', 'another-hand-id-0000000');
    expect(screen.queryByTestId(`T-01.speech${seat}`)).toBeNull();
  });

  it('the next action ends it before 4 s', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client, seat, say } = table();
    say('Raising.', 'y1');
    expect(screen.getByTestId(`T-01.speech${seat}`)).toBeTruthy();
    act(() =>
      client.push((s) => {
        const v = s.view!;
        const hand = { ...v.hand!, actions: [...v.hand!.actions, { i: v.hand!.actions.length, street: v.hand!.street, seat, type: 'check' as const, to: 0, added: 0 }] };
        return { ...s, view: { ...v, hand } };
      }),
    );
    expect(screen.queryByTestId(`T-01.speech${seat}`)).toBeNull();
  });

  it('"Mute all bots" in the menu hides it (my screen only)', () => {
    const { seat, say } = table();
    say('Hello table.', 'z1');
    expect(screen.getByTestId(`T-01.speech${seat}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('T-01.menu'));
    fireEvent.click(screen.getByTestId('T-05.muteBots'));
    expect(screen.queryByTestId(`T-01.speech${seat}`)).toBeNull();
  });
});
