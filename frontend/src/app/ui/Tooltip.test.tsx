// Tooltip opening rules (components.md 1.11, D-R4-1 / MS-R0-3 run 4): hover or :focus-visible focus, both after
// 400 ms; focus a sheet gives back after a pointer close does not open it. happy-dom counts every focus as
// :focus-visible, so each test injects the browser's judgement (setFocusVisibleForTest) — real Chrome is measured in
// frontend.md (R1 t-tip).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Menu } from 'lucide-react';
import { createFakeClient } from '@/session';
import { renderI18n } from '../testing/render';
import { TableScreen } from '../table/TableScreen';
import { IconButton } from './IconButton';
import { setFocusVisibleForTest } from './Tooltip';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  setFocusVisibleForTest(null);
  vi.useRealTimers();
});

const tooltip = () => screen.queryByRole('tooltip');
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function table() {
  const client = createFakeClient('practice-my-turn');
  renderI18n(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />);
  const menu = screen.getByTestId('T-01.menu');
  menu.focus();
  fireEvent.click(menu);
  return { menu, sheet: screen.getByTestId('T-05.sheet') };
}

describe('Tooltip: what opens it (D-R4-1)', () => {
  it('a sheet closed with the pointer gives focus back to the menu button, and no tooltip opens', () => {
    const { menu, sheet } = table();
    setFocusVisibleForTest(() => false); // focus after a pointer press is not :focus-visible
    fireEvent.click(within(sheet).getByTestId('T-05.pause'));
    wait(50);
    expect(document.activeElement).toBe(menu);
    wait(8000);
    expect(tooltip()).toBeNull();
  });

  it('a sheet closed with Esc gives focus back and the tooltip opens 400 ms later', () => {
    const { menu, sheet } = table();
    setFocusVisibleForTest(() => true); // after a key press the returned focus is :focus-visible
    fireEvent.keyDown(sheet, { key: 'Escape' });
    wait(50);
    expect(document.activeElement).toBe(menu);
    expect(tooltip()).toBeNull();
    wait(400);
    expect(tooltip()?.textContent).toBe('Open table menu');
  });

  it('keyboard focus opens after 400 ms, not at once; blur first cancels it', () => {
    setFocusVisibleForTest(() => true);
    renderI18n(<IconButton label="Chat" icon={<Menu />} />);
    const button = screen.getByRole('button', { name: 'Chat' });
    act(() => button.focus());
    wait(399);
    expect(tooltip()).toBeNull();
    wait(1);
    expect(tooltip()?.textContent).toBe('Chat');
    act(() => button.blur());
    expect(tooltip()).toBeNull();
    act(() => button.focus());
    wait(200);
    act(() => button.blur());
    wait(1000);
    expect(tooltip()).toBeNull();
  });

  it('focus that is not :focus-visible never opens it; pointer hover still does after 400 ms', () => {
    setFocusVisibleForTest(() => false);
    renderI18n(<IconButton label="Chat" icon={<Menu />} />);
    const button = screen.getByRole('button', { name: 'Chat' });
    act(() => button.focus());
    wait(2000);
    expect(tooltip()).toBeNull();
    fireEvent.pointerMove(button, { pointerType: 'mouse' });
    wait(399);
    expect(tooltip()).toBeNull();
    wait(1);
    expect(tooltip()?.textContent).toBe('Chat');
  });
});
