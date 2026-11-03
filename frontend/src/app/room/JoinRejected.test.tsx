// R-05 (AC-6): 6 variants x en/ja with their buttons; no host name; the host's own other tab has no "Use this tab".
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { renderI18n } from '../testing/render';
import { JoinRejected, type RejectActions } from './JoinRejected';
import type { RejectVariant } from './reject-variant';

afterEach(cleanup);

const actions = (): { [K in keyof RejectActions]: Mock<() => void> } => ({ retry: vi.fn(), useHere: vi.fn(), openRoom: vi.fn(), practice: vi.fn(), home: vi.fn(), reload: vi.fn(), close: vi.fn() });

const CASES: [RejectVariant, string, string, string[]][] = [
  ['full', 'This room is full', 'このルームは満席です', ['retry', 'practice']],
  ['locked', 'The host closed this room to new players', 'ホストがこのルームへの新しい参加を締め切りました', ['retry', 'practice']],
  ['kicked', 'The host removed you from this room', 'ホストによってこのルームから退出させられました', ['openRoom', 'practice']],
  ['version', 'You and the host are on different versions', 'ホストとアプリのバージョンが違います', ['reload', 'practice']],
  ['other_tab', 'This room is open in another tab', 'このルームは別のタブで開いています', ['useHere', 'close']],
  ['other_tab_host', "You're hosting this room in another tab", 'このルームは別のタブでホストしています', ['home', 'practice']],
];

describe('JoinRejected (R-05)', () => {
  it.each(CASES)('%s: title (en / ja), the two exits and nothing private', (variant, enTitle, jaTitle, buttons) => {
    const a = actions();
    renderI18n(<JoinRejected variant={variant} actions={a} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(enTitle);
    const ids = screen.getAllByRole('button').map((b) => b.dataset.testid);
    expect(ids).toEqual(buttons.map((b) => `R-05.${b}`));
    for (const b of buttons) fireEvent.click(screen.getByTestId(`R-05.${b}`));
    expect(buttons.map((b) => a[b as keyof RejectActions].mock.calls.length)).toEqual(buttons.map(() => 1));
    expect(document.body.textContent).not.toMatch(/Mina|Host 1|seat \d/i);
    cleanup();
    renderI18n(<JoinRejected variant={variant} actions={actions()} />, 'ja');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(jaTitle);
  });

  it('other_tab_host offers no "Use this tab" (it would be rejected again)', () => {
    renderI18n(<JoinRejected variant="other_tab_host" actions={actions()} />);
    expect(screen.queryByText('Use this tab')).toBeNull();
    expect(screen.queryByTestId('R-05.useHere')).toBeNull();
  });
});
