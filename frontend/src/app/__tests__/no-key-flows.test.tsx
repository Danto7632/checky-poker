// No key at all (3-3 AC-16; US22 AC5, C-AC3, SC3): every screen works; only the AI entry points turn into the key guide,
// and none of them errors — the host's "+" -> AI bot (K-01 sheet), PR-01 "AI bots" (disabled + "Add an AI key"), A-01
// (house bots start, "Add an AI key to seat…"), and S-01's AI keys all "Not set".
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import { ArenaSetup } from '../arena/ArenaSetup';
import type { GameServices } from '../game-services';
import { AppHome } from '../home/AppHome';
import { defaultChoice, PracticeSetup, practiceAi } from '../practice/PracticeSetup';
import { SettingsScreen } from '../settings/SettingsScreen';
import { AppShell } from '../shell/AppShell';
import { TableScreen } from '../table/TableScreen';
import { fakeAi, fakeDecider } from '../testing/fake-ai';
import { renderI18n, renderRoutes } from '../testing/render';

const ai = fakeAi();
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  return { ...real, loadGameServices: () => Promise.resolve({ ai } as unknown as GameServices) };
});

afterEach(cleanup);

const noErrorScreen = () => expect(document.querySelector('[data-testid="X-01.boot"], [data-testid="X-01.loadFail"], [data-testid="PR-01.crash"]')).toBeNull();

describe('no key saved (keys.list() = [])', () => {
  it('H-01 and S-01 work; S-01 lists every provider as "Not set" with the intro', async () => {
    expect(ai.keys.list()).toEqual([]);
    renderRoutes([{ path: '/app', element: <AppShell><AppHome /></AppShell> }], '/app');
    await screen.findByTestId('H-01.practice');
    noErrorScreen();
    cleanup();
    renderRoutes([{ path: '/settings', element: <AppShell><SettingsScreen /></AppShell> }], '/settings');
    await screen.findByTestId('K-01.cardOpenai');
    for (const p of ['Openai', 'Anthropic', 'Gemini']) expect(screen.getByTestId(`K-01.status${p}`).textContent).toBe('Not set');
    expect(screen.getByTestId('K-01.cards').textContent).toContain('Everything works without a key.');
    noErrorScreen();
  });

  it('PR-01: house practice works, "AI bots" is the only thing that asks for a key', () => {
    const onStart = vi.fn();
    const onAddKey = vi.fn();
    renderI18n(<PracticeSetup initial={defaultChoice(true, null)} busy={false} offlineReady onStart={onStart} ai={practiceAi(ai)} onAddKey={onAddKey} />);
    expect(screen.getByTestId('PR-01.kindAi').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('PR-01.addKey'));
    expect(onAddKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('PR-01.dealIn'));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('friend host table: House bot seats; "AI bot" opens the key sheet; the table keeps running', async () => {
    const client = createFakeClient('waiting');
    renderI18n(
      <TableScreen client={client} room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }} computeMetrics={undefined} liveOdds={false} onLiveOdds={vi.fn()} onLeave={vi.fn()} onRestart={vi.fn()} bots={{ decider: fakeDecider(), ai }} />,
    );
    fireEvent.click(screen.getByTestId('T-01.addSeat1'));
    fireEvent.click(screen.getByTestId('T-04.house'));
    expect(client.calls.filter((c) => c.method === 'addBot')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('T-01.addSeat2'));
    await act(async () => fireEvent.click(screen.getByTestId('T-04.ai')));
    expect(await screen.findByTestId('K-01.sheet')).toBeTruthy();
    expect(screen.getByTestId('T-01.felt')).toBeTruthy();
  });

  it('A-01: house bots only, "Add an AI key to seat…" with the key sheet link; Start watching is available', () => {
    const onStart = vi.fn();
    const onOpenKeys = vi.fn();
    renderI18n(<ArenaSetup ai={ai} busy={false} error={null} onStart={onStart} onOpenKeys={onOpenKeys} />);
    const select = screen.getByTestId('A-01.seat0') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['House bot']);
    fireEvent.click(screen.getByTestId('A-01.addKey'));
    expect(onOpenKeys).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('A-01.start'));
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});
