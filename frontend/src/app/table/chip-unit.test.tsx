// Chips / BB across the screens: one press (HUD button, U, Settings) changes every amount in the same render and is
// stored; the bet sizer reads decimals in BB and still sends whole chips.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Lang, LegalActions } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import type { HandListItem as Item } from '@/storage';
import { HandListItem } from '../history/HandListItem';
import { PreferencesProvider, usePreferences } from '../shell/preferences';
import { SettingsScreen } from '../settings/SettingsScreen';
import { createMemoryStorage, type MemoryStorage } from '../testing/memory-storage';
import { renderRoutes, servicesWith } from '../testing/render';
import { installDomShims } from '../testing/setup-dom';
import { BetSizer } from './BetSizer';
import { BigBlindProvider } from './chips';
import { potTotal, sizerRange } from './format';
import { TableScreen } from './TableScreen';

installDomShims();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NB = '\u00a0';
const text = (id: string) => screen.getByTestId(id).textContent ?? '';

async function mount(element: JSX.Element, unit: 'chips' | 'bb' = 'chips', lang: Lang = 'en') {
  const made = servicesWith({ lang });
  await made.storage.settings.patch({ chipUnit: unit });
  const h = renderRoutes([{ path: '/', element }], '/', made);
  await act(async () => undefined); // the stored unit is read after the first render
  return h;
}
const table = (client: FakeClient) => <TableScreen client={client} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} />;

describe('TableScreen', () => {
  it('the HUD button changes stack, pot and call at once; again changes them back; the choice is stored', async () => {
    const client = createFakeClient('practice-my-turn');
    const view = client.getSnapshot().view!;
    const bb = view.room.settings.bb;
    const stack = view.seats[0]!.occupant!.stack;
    const { storage } = await mount(table(client));
    const before = ['T-01.seatStack0', 'T-01.pot', 'T-01.call'].map(text);
    expect(before[2]).toContain('Call 100');
    const button = screen.getByRole('button', { name: 'Show amounts in BB' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    const inBb = (n: number) => `${Math.round((n * 10) / bb) / 10}${NB}BB`;
    expect(text('T-01.seatStack0')).toBe(inBb(stack));
    expect(text('T-01.pot')).toContain(inBb(potTotal(view.hand, view.seats)));
    expect(text('T-01.call')).toContain(`Call 1${NB}BB`);
    expect(screen.getByTestId('T-01.seat0').getAttribute('aria-label')).toContain(`, ${inBb(stack)}, to act`);
    expect(text('T-01.roomChip')).toBe('Practice · 50/100'); // the blinds are what BB is measured in: always chips
    await waitFor(async () => expect((await storage.settings.get()).chipUnit).toBe('bb'));
    fireEvent.click(button);
    expect(['T-01.seatStack0', 'T-01.pot', 'T-01.call'].map(text)).toEqual(before);
  });

  it('U does the same, and the result rows follow; the shortcut help names it', async () => {
    await mount(table(createFakeClient('showdown')));
    const chips = text('T-02.pot0');
    expect(chips).not.toContain('BB');
    fireEvent.keyDown(window, { key: 'u' });
    expect(text('T-02.pot0')).toMatch(new RegExp(`Main pot [\\d.,]+${NB}BB →`));
    fireEvent.keyDown(window, { key: 'U' });
    expect(text('T-02.pot0')).toBe(chips);
    fireEvent.click(screen.getByTestId('T-01.menu'));
    expect((await screen.findByTestId('T-05.sheet')).textContent).toContain('U chips or BB');
  });

  it('B still opens the bet sizer', async () => {
    await mount(table(createFakeClient('practice-my-turn')));
    fireEvent.keyDown(window, { key: 'b' });
    expect(screen.getByTestId('T-01.betSizer')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show amounts in BB' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('a stored BB choice shows on the first table', async () => {
    await mount(table(createFakeClient('practice-my-turn')), 'bb', 'ja');
    expect(text('T-01.call')).toContain(`コール 1${NB}BB`);
  });
});

describe('BetSizer in BB (big blind 100)', () => {
  // Limits that are not whole tenths of a BB: 12.34 reads as "12.3 BB", 97.12 as "97.1 BB".
  const LEGAL: LegalActions = { fold: true, check: false, call: { amount: 600, to: 600 }, bet: null, raise: { minTo: 1234, maxTo: 9712 }, allIn: { to: 9712 }, reopened: true };
  const open = async (unit: 'chips' | 'bb' = 'bb') => {
    const onAct = vi.fn();
    await mount(
      <BigBlindProvider bigBlind={100}>
        <BetSizer legal={LEGAL} range={sizerRange(LEGAL)!} seat={2} pot={1300} myBet={0} bb={100} busy={false} onAct={onAct} onBack={vi.fn()} head="Your turn" facts="Pot 2,000" />
      </BigBlindProvider>,
      unit,
    );
    const input = screen.getByTestId('T-01.sizerInput') as HTMLInputElement;
    return { onAct, input, confirm: screen.getByTestId('T-01.sizerConfirm'), type: (value: string) => fireEvent.change(input, { target: { value } }) };
  };

  it('opens at the minimum: "12.3" in the field, "12.3 BB" and the exact 1,234 on the button, 1234 sent', async () => {
    const { onAct, input, confirm } = await open();
    expect(input.value).toBe('12.3');
    expect(input.inputMode).toBe('decimal');
    expect(input.getAttribute('aria-label')).toBe('Amount in BB');
    expect(confirm.textContent).toBe(`Raise to 12.3${NB}BB1,234 chips`);
    fireEvent.click(confirm);
    expect(onAct).toHaveBeenCalledWith({ seat: 2, type: 'raise', to: 1234 });
  });

  it.each([
    ['25.5', { type: 'raise', to: 2550 }],
    ['２５．５', { type: 'raise', to: 2550 }],
    ['12.3', { type: 'raise', to: 1234 }],
    ['97.1', { type: 'allin', to: 9712 }],
    ['500', { type: 'allin', to: 9712 }],
  ] as const)('typed %s sends %o', async (typed, action) => {
    const { onAct, confirm, type } = await open();
    type(typed);
    fireEvent.click(confirm);
    expect(onAct).toHaveBeenCalledWith({ seat: 2, ...action });
  });

  it.each([
    ['5', `Minimum raise is 12.3${NB}BB.`],
    ['1.2.3', 'Enter numbers only.'],
  ])('typed %s is refused: %s', async (typed, message) => {
    const { onAct, confirm, type } = await open();
    type(typed);
    expect(screen.getByRole('alert').textContent).toBe(message);
    fireEvent.click(confirm);
    expect(onAct).not.toHaveBeenCalled();
    expect(screen.queryByTestId('T-01.sizerExact')).toBe(typed === '5' ? screen.getByTestId('T-01.sizerExact') : null);
  });

  it('presets and slider: shown in BB, exact chips kept', async () => {
    const { onAct, input, confirm } = await open();
    expect(text('T-01.presetMin')).toBe(`Min 12.3${NB}BB`);
    expect(text('T-01.presetAllIn')).toBe(`All-in 97.1${NB}BB`);
    fireEvent.click(screen.getByTestId('T-01.presetPot')); // 600 + 1 x (1300 + 600) = 2500
    expect(input.value).toBe('25');
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe(`25${NB}BB`);
    fireEvent.click(confirm);
    expect(onAct).toHaveBeenCalledWith({ seat: 2, type: 'raise', to: 2500 });
  });

  it('in chips nothing is added to the button and a decimal is refused as before', async () => {
    const { confirm, type } = await open('chips');
    type('2500');
    expect(confirm.textContent).toBe('Raise to 2,500');
    type('2.5');
    expect(screen.getByRole('alert').textContent).toBe('Enter numbers only.');
  });

  it('switching the unit with the sizer open keeps the amount', async () => {
    await mount(table(createFakeClient('practice-my-turn')));
    fireEvent.keyDown(window, { key: 'r' });
    const input = screen.getByTestId('T-01.sizerInput') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '2550' } });
    fireEvent.click(screen.getByTestId('T-01.unit'));
    expect(input.value).toBe('25.5');
    expect(text('T-01.sizerConfirm')).toContain(`Raise to 25.5${NB}BB`);
    fireEvent.click(screen.getByTestId('T-01.unit'));
    expect(input.value).toBe('2550');
  });
});

describe('history rows', () => {
  const item = (over: Partial<Item>): Item => ({ id: 'h1', playedAt: '2026-12-01T10:00:00.000Z', mode: 'practice', myPosition: 'BTN', myCards: null, myNet: -1250, bigBlind: 100, favorite: false, botCount: 0, ...over });
  it('each net uses its own hand\'s big blind', async () => {
    const now = new Date('2026-12-02T10:00:00.000Z');
    await mount(
      <>
        <HandListItem item={item({})} now={now} testId="V-01.row0" />
        <HandListItem item={item({ id: 'h2', bigBlind: 50, myNet: 1250 })} now={now} testId="V-01.row1" />
      </>,
      'bb',
    );
    expect(text('V-01.row0')).toContain(`\u221212.5${NB}BB`);
    expect(text('V-01.row1')).toContain(`+25${NB}BB`);
  });
});

describe('Settings', () => {
  it('unit, mute and both volumes show the stored values, change at once and are stored', async () => {
    const { storage } = await mount(<SettingsScreen />);
    const music = screen.getByRole('slider', { name: 'Music volume' }) as HTMLInputElement;
    expect([music.value, music.getAttribute('aria-valuetext'), text('S-01.musicVolumeValue')]).toEqual(['40', '40%', '40%']);
    expect((screen.getByRole('slider', { name: 'Effects volume' }) as HTMLInputElement).value).toBe('100');
    fireEvent.change(music, { target: { value: '15' } });
    expect(text('S-01.musicVolumeValue')).toBe('15%');
    fireEvent.click(screen.getByTestId('S-01.unitBb'));
    fireEvent.click(within(document.getElementById('sound')!).getByRole('switch', { name: 'Mute sound' }));
    await waitFor(async () => expect(await storage.settings.get()).toMatchObject({ musicVolume: 15, effectsVolume: 100, muted: true, chipUnit: 'bb' }));
  });
});

describe('writes while dragging', () => {
  it('are merged while one is running, and the last value wins', async () => {
    const storage: MemoryStorage = createMemoryStorage();
    const patch = vi.spyOn(storage.settings, 'patch');
    function Drag() {
      const { update } = usePreferences();
      return <button type="button" onClick={() => [10, 20, 30, 40, 50].forEach((musicVolume) => update({ musicVolume }))}>drag</button>;
    }
    render(<PreferencesProvider store={storage.settings}><Drag /></PreferencesProvider>);
    await act(async () => undefined);
    await act(async () => fireEvent.click(screen.getByText('drag')));
    expect((await storage.settings.get()).musicVolume).toBe(50);
    expect(patch.mock.calls.map(([p]) => p.musicVolume)).toEqual([10, 50]);
  });
});
