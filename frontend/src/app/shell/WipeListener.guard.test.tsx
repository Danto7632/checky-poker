// Contract wipe_broadcast ③ + A-APP-UNLOAD-GUARD wipe_rule (lead R4 kickoff L2 check 3, p8 §3 → @Andrew): when "Delete
// everything" (any tab) sends a host's tab to /app, the room's unload guard does not ask "Leave site?" first. Before
// the message the guard still asks (beforeunload prevented); after it, the same event goes through, and the reload to
// /app is asked for. Its own file: the "leaving" flag is page-wide and is never cleared (the page is going away).
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WIPE_CHANNEL } from '@/storage';
import { useHostUnloadGuard } from '../room/useHostUnloadGuard';
import { renderRoutes } from '../testing/render';
import { liveClient } from '../testing/table-fixtures';
import { WipeListener } from './WipeListener';

afterEach(cleanup);

/** A BroadcastChannel stand-in: posting on one instance reaches every other instance with the same name. */
class Channel {
  static all: Channel[] = [];
  onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
  constructor(readonly name: string) {
    Channel.all.push(this);
  }
  postMessage(data: unknown) {
    for (const c of Channel.all) if (c !== this && c.name === this.name) c.onmessage?.(new MessageEvent('message', { data }));
  }
  close() {
    Channel.all = Channel.all.filter((c) => c !== this);
  }
}

function asks(): boolean {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

describe('a host tab hears "Delete everything"', () => {
  it('the guard stands down before the reload: no "Leave site?" question', async () => {
    const client = liveClient('my-turn');
    const reload = vi.fn();
    function HostTab() {
      useHostUnloadGuard(client);
      return (
        <>
          <p data-testid="guarded">on</p>
          <WipeListener reload={reload} Channel={Channel as unknown as typeof BroadcastChannel} />
        </>
      );
    }
    renderRoutes([{ path: '/host', element: <HostTab /> }], '/host');
    await screen.findByTestId('guarded');
    expect(asks()).toBe(true); // the room is open: the guard asks
    await act(async () => {
      new Channel(WIPE_CHANNEL).postMessage({ type: 'storage.wiped' });
      await Promise.resolve();
    });
    expect(reload).toHaveBeenCalledWith('/app');
    expect(asks()).toBe(false); // leaving for the welcome notice: no question
  });
});
