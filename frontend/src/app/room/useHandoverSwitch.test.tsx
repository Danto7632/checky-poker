// ux37 item 18: snapshot.handover moves this tab's session — become_host begins the new host client on /host
// (the old guest is disposed without leave()), become_guest joins the same code again on /join, left goes home.
import { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomSettings } from '@checky/engine/protocol';
import { createFakeClient } from '@/session';
import type { ClientSnapshot, HostTableClient } from '@/session';
import { I18nProvider } from '../i18n/useT';
import { TableSessionProvider, useTableSession, type TableSession } from './TableSessionProvider';
import { useHandoverSwitch } from './useHandoverSwitch';

vi.mock('../ui/Toast', () => ({ showToast: vi.fn() }));

afterEach(cleanup);

const SETTINGS: RoomSettings = { seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: false, botChatter: true };

function mount(handover: ClientSnapshot['handover']) {
  const ref: { s: TableSession | null } = { s: null };
  let setHandover: (h: ClientSnapshot['handover']) => void = () => undefined;
  function Probe() {
    ref.s = useTableSession();
    return null;
  }
  function Switch({ initial }: { initial: ClientSnapshot['handover'] }) {
    const [h, setH] = useStateBox(initial);
    setHandover = setH;
    useHandoverSwitch(h);
    return <Probe />;
  }
  const router = createMemoryRouter([{ path: '*', element: <Switch initial={null} /> }], { initialEntries: ['/join'] });
  render(
    <I18nProvider lang="en">
      <TableSessionProvider>
        <RouterProvider router={router} />
      </TableSessionProvider>
    </I18nProvider>,
  );
  return { session: () => ref.s!, router, fire: () => act(() => setHandover(handover)) };
}

function useStateBox<T>(v: T): [T, (n: T) => void] {
  const [s, set] = useState(v);
  return [s, set];
}

describe('useHandoverSwitch', () => {
  it('become_host: the guest client is disposed (no leave), the host client begins, /host', async () => {
    const guest = createFakeClient('my-turn');
    const host = createFakeClient('waiting') as unknown as HostTableClient;
    const m = mount({ kind: 'become_host', client: host, settings: SETTINGS });
    act(() => m.session().begin({ role: 'guest', client: guest, code: 'ABC' }));
    m.fire();
    expect(m.session().room?.client).toBe(host);
    expect(guest.calls.some((c) => c.method === 'leave')).toBe(false);
    expect(guest.calls.filter((c) => c.method === 'dispose')).toHaveLength(1);
    await vi.waitFor(() => expect(m.router.state.location.pathname).toBe('/host'));
  });

  it('become_guest: same code again on /join; left: home', async () => {
    const old = createFakeClient('waiting') as unknown as HostTableClient;
    const m = mount({ kind: 'become_guest', code: 'ABC' });
    act(() => m.session().begin({ role: 'host', client: old, settings: SETTINGS }));
    m.fire();
    await vi.waitFor(() => expect(m.router.state.location.pathname).toBe('/join'));
    await vi.waitFor(() => expect(m.session().room).toBeNull());
    expect(m.router.state.location.state).toEqual({ code: 'ABC' });
    // The next screen may already hold its own client by then: that one stays.
    const next = createFakeClient('my-turn');
    act(() => m.session().begin({ role: 'guest', client: next, code: 'ABC' }));
    act(() => m.session().handoff(null, old));
    expect(m.session().room?.client).toBe(next);
    cleanup();
    const m2 = mount({ kind: 'left' });
    m2.fire();
    await vi.waitFor(() => expect(m2.router.state.location.pathname).toBe('/app'));
  });
});
