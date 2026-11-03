// The tab's friend-room session (AC-14: leaving a friend room gives the shared dealer Worker back): end() disposes
// exactly once, begin() replaces (old client disposed), unmount disposes; nothing is disposed twice.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RoomSettings } from '@checky/engine/protocol';
import { createFakeClient, type FakeClient } from '@/session';
import { TableSessionProvider, useTableSession, type TableSession } from './TableSessionProvider';

afterEach(cleanup);

const SETTINGS: RoomSettings = { seatCount: 6, sb: 50, bb: 100, startStack: 10000, turnSeconds: 30, liveEquity: false, botChatter: true };
const disposed = (c: FakeClient) => c.calls.filter((x) => x.method === 'dispose').length;

function mount() {
  const ref: { s: TableSession | null } = { s: null };
  function Probe() {
    ref.s = useTableSession();
    return null;
  }
  const r = render(
    <TableSessionProvider>
      <Probe />
    </TableSessionProvider>,
  );
  return { session: () => ref.s!, unmount: r.unmount };
}

describe('TableSessionProvider', () => {
  it('end() disposes the client exactly once (a second end() is a no-op)', () => {
    const { session } = mount();
    const c = createFakeClient('waiting');
    act(() => session().begin({ role: 'host', client: c, settings: SETTINGS }));
    expect(session().room?.client).toBe(c);
    act(() => session().end());
    act(() => session().end());
    expect(disposed(c)).toBe(1);
    expect(session().room).toBeNull();
  });

  it('begin() with a new client disposes the old one; the same client again is not disposed', () => {
    const { session } = mount();
    const a = createFakeClient('guest-waiting');
    const b = createFakeClient('guest-waiting');
    act(() => session().begin({ role: 'guest', client: a, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'guest', client: a, code: 'K7M2Q9XRT4' }));
    expect(disposed(a)).toBe(0);
    act(() => session().begin({ role: 'guest', client: b, code: 'K7M2Q9XRT4' }));
    expect([disposed(a), disposed(b)]).toEqual([1, 0]);
  });

  it('the app going away disposes the live client once', () => {
    const { session, unmount } = mount();
    const c = createFakeClient('waiting');
    act(() => session().begin({ role: 'host', client: c, settings: SETTINGS }));
    unmount();
    expect(disposed(c)).toBe(1);
  });
});
