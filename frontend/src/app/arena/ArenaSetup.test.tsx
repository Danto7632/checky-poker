// A-01 (3-3 AC-14; FS-ARENA-1, US47 AC1·AC2, SC3): 4 bots by default (2–6), a Select per seat (House bot or a keyed
// provider's models), the AI note / the no-key line, and "Start watching" -> createArenaClient once with bots.length
// 2..6 and the house-only case working without any key.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import type { GameServices } from '../game-services';
import { fakeAi, fakeDecider, type FakeAi } from '../testing/fake-ai';
import { renderRoutes } from '../testing/render';
import ArenaScreen from './ArenaScreen';
import { arenaSettings } from './ArenaTable';

const game = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  return { ...real, loadGameServices: () => Promise.resolve(game.current) };
});

afterEach(cleanup);

function services(ai: FakeAi) {
  const g = {
    ai,
    createRoomDecider: vi.fn(() => fakeDecider()),
    createArena: vi.fn(() => createFakeClient('arena')),
  };
  game.current = g as unknown as GameServices;
  return g;
}
const open = async () => {
  const h = renderRoutes([{ path: '/arena', element: <ArenaScreen /> }, { path: '/app', element: <p>home</p> }], '/arena');
  // Game services are ready once "Start watching" is no longer busy.
  await waitFor(() => expect(screen.getByTestId('A-01.start').getAttribute('aria-busy')).toBeNull());
  return h;
};

describe('A-01 arena setup', () => {
  it('no key: 4 House bots by default, "Add an AI key to seat GPT, Claude or Gemini.", Start watching works (SC3)', async () => {
    const g = services(fakeAi());
    await open();
    expect(screen.getByTestId('A-01.count4').getAttribute('aria-checked')).toBe('true');
    expect(screen.getAllByTestId(/^A-01\.seat\d$/)).toHaveLength(4);
    expect(screen.getByTestId('A-01.noKey').textContent).toContain('Add an AI key to seat GPT, Claude or Gemini.');
    expect(screen.queryByTestId('A-01.aiNote')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('A-01.start')));
    expect(g.createArena).toHaveBeenCalledTimes(1);
    const [settings, bots, decider] = g.createArena.mock.calls[0] as unknown as [unknown, { engine: string; label: string }[], unknown];
    expect(settings).toEqual(arenaSettings(4));
    expect(bots.map((b) => [b.engine, b.label])).toEqual([['rule', 'House 1'], ['rule', 'House 2'], ['rule', 'House 3'], ['rule', 'House 4']]);
    expect(decider).toBe(g.createRoomDecider.mock.results[0]!.value); // a decider of its own
    expect(await screen.findByTestId('A-02.spectatorBar')).toBeTruthy();
  });

  // design-pre §11.3 (lead R2-L17): Local is left out of A-01 in every build — it has no model list to pick from. The
  // test runs with VITE_FEATURE_LOCAL_LLM at its code default (on), so a Local-only key is the no-key screen.
  it('flag on, a Local key only: House bot is the only choice and the add-a-key line shows (no Local row)', async () => {
    services(fakeAi({ local: '' }));
    await open();
    expect([...(screen.getByTestId('A-01.seat1') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['House bot']);
    expect(screen.getByTestId('A-01.noKey').textContent).toContain('Add an AI key to seat GPT, Claude or Gemini.');
    expect(document.body.textContent).not.toMatch(/Local/);
  });

  it('with a key: seat choices list the provider\'s models; an AI choice shows the billing/pause note; 2..6 bots', async () => {
    const g = services(fakeAi({ anthropic: 'sk-ant-TEST-cccccccccc' }));
    await open();
    const select = screen.getByTestId('A-01.seat1') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['House bot', 'Claude · Claude Haiku 5.5', 'Claude · Claude Sonnet 5.5']);
    fireEvent.change(select, { target: { value: 'anthropic|claude-haiku-5-5' } });
    fireEvent.change(screen.getByTestId('A-01.seat2'), { target: { value: 'anthropic|claude-haiku-5-5' } });
    expect(screen.getByTestId('A-01.aiNote').textContent).toBe("AI bots use your key. Play pauses when this tab is hidden, so you aren't billed for hands you don't watch.");
    expect(screen.queryByTestId('A-01.noKey')).toBeNull();
    fireEvent.click(screen.getByTestId('A-01.count2'));
    expect(screen.getAllByTestId(/^A-01\.seat\d$/)).toHaveLength(2);
    fireEvent.click(screen.getByTestId('A-01.count6'));
    expect(screen.getAllByTestId(/^A-01\.seat\d$/)).toHaveLength(6);
    await act(async () => fireEvent.click(screen.getByTestId('A-01.start')));
    const bots = (g.createArena.mock.calls[0] as unknown as [unknown, { engine: string; provider: string | null; label: string }[]])[1];
    expect(bots).toHaveLength(6);
    expect(bots.slice(0, 3).map((b) => [b.engine, b.provider, b.label])).toEqual([
      ['rule', null, 'House 1'],
      ['llm', 'anthropic', 'Claude Haiku 5.5'],
      ['llm', 'anthropic', 'Claude Haiku 5.5 2'],
    ]);
  });

  it('a refused start (E-ENG-INVALID-INIT / no Worker): the setup stays with one sentence', async () => {
    const g = services(fakeAi());
    g.createArena.mockImplementation(() => {
      throw Object.assign(new Error('E-ENG-INVALID-INIT'), { code: 'E-ENG-INVALID-INIT' });
    });
    await open();
    await act(async () => fireEvent.click(screen.getByTestId('A-01.start')));
    expect(screen.getByTestId('A-01.error').textContent).toBe('The room stopped because of an error');
    expect(screen.getByTestId('A-01.card')).toBeTruthy();
  });

  it('Stop watching: leave() then dispose once, home', async () => {
    const g = services(fakeAi());
    const h = await open();
    await act(async () => fireEvent.click(screen.getByTestId('A-01.start')));
    await act(async () => fireEvent.click(await screen.findByTestId('A-02.leave')));
    await waitFor(() => expect(h.router.state.location.pathname).toBe('/app'));
    const client = g.createArena.mock.results[0]!.value as ReturnType<typeof createFakeClient>;
    expect(client.calls.filter((c) => c.method === 'leave')).toHaveLength(1);
    expect(client.calls.filter((c) => c.method === 'dispose')).toHaveLength(1);
  });
});
