// SpectatorBar (3-3 AC-15, MS-R2-4 screen part; SS30 action 3, US47 AC5, Q-002, F-JN-02): the five states, pause() /
// resume() calls, no cancel while pausing, no automatic resume when the tab is shown again, and the app sends nothing
// on visibility (session's W.VISIBILITY job — the fake client records every method call, so "nothing" is checkable).
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import type { FakeClient } from '@/session';
import { renderI18n, renderRoutes } from '../testing/render';
import { editedClient, fakeView, liveClient, patchView } from '../testing/table-fixtures';
import { ArenaTable } from './ArenaTable';
import { SpectatorBar } from './SpectatorBar';

afterEach(() => {
  cleanup();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

const running = fakeView('arena');
const bar = (view = running, away = false) => {
  const cb = { onPause: vi.fn(), onResume: vi.fn(), onLeave: vi.fn() };
  renderI18n(<SpectatorBar view={view} away={away} {...cb} />);
  return cb;
};

describe('SpectatorBar states', () => {
  it('running: Pause -> pause(); "Hand #n" in the status line, no state text', () => {
    const cb = bar();
    expect(screen.getByTestId('A-02.spectatorBar').dataset.state).toBe('running');
    expect(screen.getByTestId('A-02.spectatorBar').textContent).toContain('Hand #');
    expect(screen.getByTestId('A-02.status').textContent).toBe('');
    fireEvent.click(screen.getByTestId('A-02.pause'));
    expect(cb.onPause).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('A-02.leave'));
    expect(cb.onLeave).toHaveBeenCalledTimes(1);
  });

  it('pausing (paused, phase not PAUSED): Pause aria-disabled, "Pausing…" read once (role status), no cancel button', () => {
    const cb = bar(patchView(running, { room: { paused: true } }));
    const pause = screen.getByTestId('A-02.pause');
    expect(pause.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(pause);
    expect(cb.onPause).not.toHaveBeenCalled();
    expect(screen.getByTestId('A-02.status').textContent).toBe('Pausing…');
    expect(screen.getByTestId('A-02.status').getAttribute('role')).toBe('status');
    expect(screen.queryByText('Keep playing')).toBeNull();
  });

  it('paused by me: Resume is primary, "Paused" in the status line (no pill on the felt)', () => {
    const cb = bar(fakeView('arena-paused-away'));
    const resume = screen.getByTestId('A-02.resume');
    expect(resume.className).toContain('bg-primary');
    expect(screen.getByTestId('A-02.status').textContent).toBe('Paused');
    fireEvent.click(resume);
    expect(cb.onResume).toHaveBeenCalledTimes(1);
  });

  it('paused while away: Resume secondary (the card on the felt has the primary one), no status text', () => {
    bar(fakeView('arena-paused-away'), true);
    expect(screen.getByTestId('A-02.spectatorBar').dataset.state).toBe('away');
    expect(screen.getByTestId('A-02.resume').className).not.toContain('bg-primary');
    expect(screen.getByTestId('A-02.status').textContent).toBe('');
  });

  it('table toasts float above it and are click-through (components 1.10 — arena included)', () => {
    bar();
    expect(document.documentElement.style.getPropertyValue('--toast-bottom')).toMatch(/^calc\(.*px \+ var\(--s-4\)\)$/);
    expect(document.documentElement.dataset.tableToasts).toBe('');
  });

  it('ja wording', () => {
    renderI18n(<SpectatorBar view={patchView(running, { room: { paused: true } })} away={false} onPause={vi.fn()} onResume={vi.fn()} onLeave={vi.fn()} />, 'ja');
    expect(screen.getByTestId('A-02.status').textContent).toBe('まもなく一時停止します…');
    expect(screen.getByTestId('A-02.leave').textContent).toBe('観戦をやめる');
  });
});

/** The commands the screen sent (subscribe is the screen reading, not a command). */
const sent = (c: FakeClient) => c.calls.map((x) => x.method).filter((m) => m !== 'subscribe');
const watch = (client: FakeClient) => renderRoutes([{ path: '/arena', element: <ArenaTable client={client} decider={null} onLeave={vi.fn()} onOpenKeys={vi.fn()} /> }], '/arena');

describe('the arena table and the hidden tab', () => {
  it('hidden while running -> (session pauses) -> shown: PausedAwayCard + its sentence once; no resume() and no call at all from the app', () => {
    const client = liveClient('arena');
    watch(client);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    act(() => client.push(createFakeClient('arena-paused-away').getSnapshot())); // what session does on hide
    expect(screen.getByTestId('A-02.pausedAway').textContent).toContain('Paused while you were away');
    expect(screen.getByTestId('A-02.pausedAway').querySelector('[role="status"]')?.textContent).toBe('');
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.getByTestId('A-02.pausedAway').querySelector('[role="status"]')?.textContent).toBe('Paused while you were away');
    expect(screen.getByTestId('A-02.pausedAway').textContent).toContain('No new AI calls are made while this tab is hidden.');
    expect(sent(client)).toEqual([]); // no resume(), no pause(): the app sends nothing on visibility
    fireEvent.click(screen.getByTestId('A-02.awayResume'));
    expect(sent(client)).toEqual(['resume']);
  });

  // Review m-3 M30: the tab hides AFTER my own pause took effect — still my pause, not "away" (the card and its
  // secondary Resume are only for play the hidden tab stopped).
  it('paused by me, then the tab hides and comes back: still "paused" — no PausedAwayCard', () => {
    const client = liveClient('arena');
    watch(client);
    act(() => client.push(createFakeClient('arena-paused-away').getSnapshot())); // my pause has taken effect
    for (const state of ['hidden', 'visible'] as const) {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
    expect(screen.queryByTestId('A-02.pausedAway')).toBeNull();
    expect(screen.getByTestId('A-02.spectatorBar').dataset.state).toBe('paused');
    expect(screen.getByTestId('A-02.status').textContent).toBe('Paused');
  });

  it('a pause I pressed is not "away": no card, "Paused" in the bar', () => {
    watch(editedClient('arena-paused-away', (s) => s));
    expect(screen.queryByTestId('A-02.pausedAway')).toBeNull();
    expect(screen.getByTestId('A-02.status').textContent).toBe('Paused');
  });

  it('P toggles: running -> pause(); paused -> resume()', () => {
    const client = createFakeClient('arena');
    watch(client);
    fireEvent.keyDown(window, { key: 'p' });
    expect(sent(client)).toEqual(['pause']);
    cleanup();
    const paused = createFakeClient('arena-paused-away');
    watch(paused);
    fireEvent.keyDown(window, { key: 'P' });
    expect(sent(paused)).toEqual(['resume']);
  });
});
