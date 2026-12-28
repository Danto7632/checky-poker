// H-01 install row with the app's real store (shell/install.ts listens on window from module load): Install calls the
// saved event's prompt() once and the row goes; an iPhone gets "How to add" and the H-02 steps; nothing is drawn when
// running installed or where neither way exists (happy-dom's own user agent, no event).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BeforeInstallPromptEvent } from '../shell/install';
import { renderI18n } from '../testing/render';
import { installDomShims } from '../testing/setup-dom';
import { InstallRow } from './InstallRow';

installDomShims();
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const realMatchMedia = window.matchMedia;

function asIphone() {
  Object.defineProperty(navigator, 'userAgent', { value: IPHONE, configurable: true });
}

/** display-mode standalone / fullscreen, as when opened from the home screen. */
function asInstalled() {
  window.matchMedia = (query: string) => ({ ...realMatchMedia(query), matches: query.includes('display-mode'), addEventListener() {}, removeEventListener() {} }) as MediaQueryList;
}

function firePrompt() {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  const prompt = vi.fn(() => Promise.resolve());
  Object.assign(e, { prompt, userChoice: Promise.resolve({ outcome: 'dismissed' as const }) });
  act(() => void window.dispatchEvent(e as BeforeInstallPromptEvent));
  return prompt;
}

afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event('appinstalled')); // drops an event a test left unused
  Reflect.deleteProperty(navigator, 'userAgent');
  window.matchMedia = realMatchMedia;
});

describe('H-01 install row', () => {
  it('neither way (no event, not an iPhone): nothing is drawn', () => {
    renderI18n(<InstallRow />);
    expect(screen.queryByTestId('H-01.install')).toBeNull();
  });

  it('Chrome / Edge: "Install" calls the saved prompt once, the row goes and H-01 gets the focus back', () => {
    const onGone = vi.fn();
    renderI18n(<InstallRow onGone={onGone} />);
    const prompt = firePrompt();
    const row = screen.getByTestId('H-01.install');
    expect(within(row).getByRole('heading', { level: 2 }).textContent).toBe('Install Checky Poker');
    expect(row.textContent).toContain('Opens full screen from your home screen, like an app.');
    fireEvent.click(within(row).getByRole('button', { name: 'Install' }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('H-01.install')).toBeNull();
  });

  it('iPhone: "How to add" opens the H-02 steps; closing gives focus back to the button', async () => {
    asIphone();
    renderI18n(<InstallRow />);
    const button = screen.getByTestId('H-01.installHowTo');
    expect(button.textContent).toBe('How to add');
    button.focus();
    fireEvent.click(button);
    const sheet = await screen.findByTestId('H-02.sheet');
    expect(within(sheet).getByRole('heading', { name: 'Add to Home Screen' })).toBeTruthy();
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      "1. Tap Share. If you don't see it, tap ⋯ (More) first.",
      '2. Choose “Add to Home Screen”, then tap Add.',
      '3. Open Checky Poker from your Home Screen.',
    ]);
    expect(within(sheet).getByTestId('H-02.safari').textContent).toContain('This works in Safari.');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByTestId('H-02.sheet')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(button)); // Radix restores focus a task after unmount
  });

  it('ja: the row and the steps in Japanese', async () => {
    asIphone();
    renderI18n(<InstallRow />, 'ja');
    expect(screen.getByTestId('H-01.install').textContent).toContain('チェッキーポーカーをインストール');
    fireEvent.click(screen.getByRole('button', { name: '追加の方法' }));
    const sheet = await screen.findByTestId('H-02.sheet');
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(3);
    expect(sheet.textContent).toContain('「ホーム画面に追加」');
  });

  it.each([
    ['an iPhone', asIphone],
    ['a saved install event', firePrompt],
  ] as const)('already running installed: nothing, even with %s', (_, setUp) => {
    asInstalled();
    renderI18n(<InstallRow />);
    setUp();
    expect(screen.queryByTestId('H-01.install')).toBeNull();
  });
});
