// The player's own shortcut keys: what a key press stands for (input methods), the editor in Settings and in the table
// menu, and the table reading the new keys at once.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import type { AppSettings } from '@/storage';
import { SettingsScreen } from '../settings/SettingsScreen';
import { DEFAULT_PREFERENCES } from '../shell/preferences';
import { renderRoutes, servicesWith } from '../testing/render';
import { installDomShims } from '../testing/setup-dom';
import { TableScreen } from './TableScreen';
import { pressedKey } from './useShortcuts';

installDomShims();
afterEach(cleanup);

const KEYS = DEFAULT_PREFERENCES.shortcutKeys;

async function mount(element: JSX.Element, settings: Partial<AppSettings> = {}, lang: 'en' | 'ja' = 'en') {
  const made = servicesWith({ lang });
  await made.storage.settings.patch(settings);
  const h = renderRoutes([{ path: '/', element }], '/', made);
  await act(async () => undefined); // the stored keys are read after the first render
  return h;
}
async function table(settings: Partial<AppSettings> = {}, scenario = 'practice-my-turn') {
  const client = createFakeClient(scenario);
  const h = await mount(<TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />, settings);
  const sent = (method: string) => client.calls.filter((c) => c.method === method).length;
  return { ...h, sent };
}
const press = (key: string, code = '', target: Element | Window = window) => fireEvent.keyDown(target, { key, code });
const unitOn = () => screen.getByTestId('T-01.unit').getAttribute('aria-pressed') === 'true';

describe('pressedKey', () => {
  it.each([
    ['f', 'KeyF', 'f'],
    ['F', 'KeyF', 'f'],
    ['\u3139', 'KeyF', 'f'], // Korean input
    ['Process', 'KeyF', 'f'], // Windows, any input method
    ['\u0430', 'KeyF', 'f'], // Cyrillic layout
    ['a', 'KeyQ', 'a'], // French layout: the letter on the key, not its place
    ['Process', 'Digit3', '3'],
    ['?', 'Slash', '?'],
    [' ', 'Space', ' '],
    ['Escape', 'Escape', 'Escape'],
    ['ArrowUp', 'ArrowUp', 'ArrowUp'],
  ])('%j on %s is %j', (key, code, expected) => {
    expect(pressedKey({ key, code })).toBe(expected);
  });
});

describe('at the table', () => {
  it('the stored keys work, the old ones no longer do, and the buttons show the new ones', async () => {
    const { sent } = await table({ shortcutKeys: { ...KEYS, fold: 'x', call: 'f', unit: '/' } });
    expect(screen.getByTestId('T-01.fold').querySelector('kbd')?.textContent).toBe('X');
    expect(screen.getByTestId('T-01.call').querySelector('kbd')?.textContent).toBe('F');
    expect(screen.getByTestId('T-01.unit').getAttribute('aria-keyshortcuts')).toBe('/');
    press('u');
    expect(unitOn()).toBe(false);
    press('/');
    expect(unitOn()).toBe(true);
    press('c');
    expect(sent('act')).toBe(0);
    await act(async () => void press('f'));
    expect(sent('act')).toBe(1);
  });

  it('switched off: no key acts and no button shows one', async () => {
    const { sent } = await table({ shortcutsOn: false });
    for (const key of ['f', 'c', 'r', 'b', 'u', 'p', 'm', 't']) press(key);
    expect([sent('act'), sent('pause'), unitOn()]).toEqual([0, 0, false]);
    expect(screen.queryByTestId('T-01.betSizer')).toBeNull();
    expect(document.querySelector('kbd')).toBeNull();
    expect(screen.getByTestId('T-01.unit').getAttribute('aria-keyshortcuts')).toBeNull();
  });

  it('a held key counts once', async () => {
    await table();
    press('u');
    fireEvent.keyDown(window, { key: 'u', repeat: true });
    expect(unitOn()).toBe(true);
  });

  it('M mutes and unmutes', async () => {
    const { storage } = await table();
    press('m');
    expect(screen.getByTestId('T-01.sound').getAttribute('aria-label')).toBe('Sound, muted');
    await waitFor(async () => expect((await storage.settings.get()).muted).toBe(true));
    press('m');
    expect(screen.getByTestId('T-01.sound').getAttribute('aria-label')).toBe('Sound');
  });

  it('B also opens the bet sizer, until B or the bet gets another key', async () => {
    await table({ shortcutKeys: { ...KEYS, unit: 'b' } });
    press('b');
    expect(unitOn()).toBe(true);
    expect(screen.queryByTestId('T-01.betSizer')).toBeNull();
    cleanup();
    await table({ shortcutKeys: { ...KEYS, raise: 'x' } });
    press('b');
    expect(screen.queryByTestId('T-01.betSizer')).toBeNull();
    press('x');
    expect(screen.getByTestId('T-01.betSizer')).toBeTruthy();
  });

  it('changed in the table menu: the sheet stays open on Esc, nothing is sent, and the key works after closing', async () => {
    const { sent, storage } = await table();
    fireEvent.click(screen.getByTestId('T-01.menu'));
    const sheet = await screen.findByTestId('T-05.sheet');
    fireEvent.click(within(sheet).getByTestId('T-05.shortcutsEdit'));
    const row = within(sheet).getByTestId('T-05.keyFold');
    fireEvent.click(row);
    press('Escape', 'Escape', row); // keeps the old key; the sheet must not close
    expect(screen.queryByTestId('T-05.sheet')).toBeTruthy();
    expect(row.textContent).toBe('F');
    fireEvent.click(row);
    press('Q', 'KeyQ', row);
    expect(row.textContent).toBe('Q');
    expect(within(sheet).getByTestId('T-05.shortcuts').closest('div')?.textContent).toContain('Q Fold · C Check or call');
    await waitFor(async () => expect((await storage.settings.get()).shortcutKeys).toEqual({ ...KEYS, fold: 'q' }));
    fireEvent.keyDown(row, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('T-05.sheet')).toBeNull());
    expect(sent('act')).toBe(0);
    await act(async () => void press('q'));
    expect(sent('act')).toBe(1);
  });
});

describe('the editor (Settings)', () => {
  const row = (action: string) => screen.getByTestId(`S-01.key${action}`);
  const status = () => screen.getByTestId('S-01.keyStatus').textContent;
  const open = (settings: Partial<AppSettings> = {}, lang: 'en' | 'ja' = 'en') => mount(<SettingsScreen />, settings, lang);

  it('press the button, then a key; the button is named by the action and its key', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Check or call C' })).toBe(row('Call'));
    fireEvent.click(row('Call'));
    expect(row('Call').textContent).toBe('Press a key…');
    press('\u314b', 'KeyZ', row('Call')); // a Korean input method is on
    expect(row('Call').textContent).toBe('Z');
    expect(status()).toBe('Check or call: Z');
  });

  it('a key in use is swapped, so every action keeps one', async () => {
    const { storage } = await open();
    fireEvent.click(row('Fold'));
    press('c', 'KeyC', row('Fold'));
    expect([row('Fold').textContent, row('Call').textContent]).toEqual(['C', 'F']);
    expect(status()).toBe('Fold: C. That key was in use, so Check or call is now F.');
    await waitFor(async () => expect((await storage.settings.get()).shortcutKeys).toEqual({ ...KEYS, fold: 'c', call: 'f' }));
  });

  it.each(['Enter', ' ', 'ArrowUp', 'F5', 'Backspace'])('%j cannot be a shortcut: it says so and keeps waiting', async (key) => {
    await open();
    fireEvent.click(row('Fold'));
    expect(press(key, '', row('Fold'))).toBe(false); // the press does nothing else on the page
    expect(status()).toBe('Use a letter, number or symbol key.');
    expect(row('Fold').textContent).toBe('Press a key…');
    press('1', 'Digit1', row('Fold'));
    expect(row('Fold').textContent).toBe('1');
  });

  it('Esc, Tab, a second press and leaving the button keep the old key; Shift and Ctrl+key are not taken', async () => {
    await open();
    for (const cancel of [() => press('Escape', 'Escape', row('Fold')), () => press('Tab', 'Tab', row('Fold')), () => fireEvent.click(row('Fold')), () => fireEvent.blur(row('Fold'))]) {
      fireEvent.click(row('Fold'));
      press('Shift', 'ShiftLeft', row('Fold'));
      expect(fireEvent.keyDown(row('Fold'), { key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
      expect(row('Fold').textContent).toBe('Press a key…');
      cancel();
      expect(row('Fold').textContent).toBe('F');
      press('z', 'KeyZ');
      expect(row('Fold').textContent).toBe('F');
    }
  });

  it('Reset brings the default keys back, and is off while they are in use', async () => {
    const { storage } = await open({ shortcutKeys: { ...KEYS, mute: '0' } });
    expect(row('Mute').textContent).toBe('0');
    fireEvent.click(screen.getByTestId('S-01.keyReset'));
    expect(row('Mute').textContent).toBe('M');
    expect(status()).toBe('The default keys are back.');
    expect(screen.getByTestId('S-01.keyReset').getAttribute('aria-disabled')).toBe('true');
    await waitFor(async () => expect((await storage.settings.get()).shortcutKeys).toEqual(KEYS));
  });

  it('the switch turns the whole set off; ja wording', async () => {
    const { storage } = await open({}, 'ja');
    fireEvent.click(screen.getByRole('switch', { name: 'テーブルでショートカットを使う' }));
    await waitFor(async () => expect((await storage.settings.get()).shortcutsOn).toBe(false));
  });
});
