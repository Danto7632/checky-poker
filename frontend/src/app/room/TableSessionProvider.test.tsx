// The tab's friend-room session (AC-14: leaving a friend room gives the shared dealer Worker back): end() disposes
// exactly once, begin() replaces (old client disposed; a live guest leaves first — R2-L6), unmount disposes; nothing is
// disposed twice.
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

  // Lead R2-L6 (3-3 review O-1): a seated guest who opens a room from H-01 used to be disposed without leave(), so the
  // host kept a "disconnected" seat and the stored reconnect pointed at the old room.
  it('begin() over a live guest: leave() then dispose(), once each (failed: dispose only)', () => {
    const { session } = mount();
    const guest = createFakeClient('my-turn');
    act(() => session().begin({ role: 'guest', client: guest, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'host', client: createFakeClient('waiting'), settings: SETTINGS }));
    expect(guest.calls.map((c) => c.method).filter((m) => m === 'leave' || m === 'dispose')).toEqual(['leave', 'dispose']);
  });

  it('begin() over a guest queued for the next hand: leave() then dispose() (ux37: cancelWait is gone)', () => {
    const { session } = mount();
    const queued = createFakeClient('waiting-next');
    expect(queued.getSnapshot().view?.me.status).toBe('WAITING_NEXT');
    act(() => session().begin({ role: 'guest', client: queued, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'host', client: createFakeClient('waiting'), settings: SETTINGS }));
    expect(queued.calls.map((c) => c.method).filter((m) => m === 'leave' || m === 'cancelWait' || m === 'dispose')).toEqual(['leave', 'dispose']);
  });

  it('begin() over a guest still joining (no view): dispose() only — nothing to give up (design-pre 4.2)', () => {
    const { session } = mount();
    const joining = createFakeClient('stage:finding_room');
    expect(joining.getSnapshot().view).toBeNull();
    act(() => session().begin({ role: 'guest', client: joining, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'guest', client: createFakeClient('guest-waiting'), code: 'MU9YTB22JY' }));
    expect(joining.calls.map((c) => c.method).filter((m) => m === 'leave' || m === 'cancelWait' || m === 'dispose')).toEqual(['dispose']);
  });

  it('begin() over a guest whose room already ended or failed, or over a host: dispose() only, no leave()', () => {
    const { session } = mount();
    const closed = createFakeClient('closed');
    const failed = createFakeClient('join-failed:E-NET-RELAY-UNREACHABLE');
    const host = createFakeClient('waiting');
    act(() => session().begin({ role: 'guest', client: closed, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'guest', client: failed, code: 'K7M2Q9XRT4' }));
    act(() => session().begin({ role: 'host', client: host, settings: SETTINGS }));
    act(() => session().begin({ role: 'guest', client: createFakeClient('guest-waiting'), code: 'K7M2Q9XRT4' }));
    for (const c of [closed, failed, host]) expect(c.calls.map((x) => x.method).filter((m) => m === 'leave' || m === 'dispose')).toEqual(['dispose']);
  });

  it('the app going away disposes the live client once', () => {
    const { session, unmount } = mount();
    const c = createFakeClient('waiting');
    act(() => session().begin({ role: 'host', client: c, settings: SETTINGS }));
    unmount();
    expect(disposed(c)).toBe(1);
  });

  it('handoff() (host handover): the old guest is disposed without leave(), the new host client stays live', () => {
    const { session } = mount();
    const guest = createFakeClient('my-turn');
    const host = createFakeClient('waiting');
    act(() => session().begin({ role: 'guest', client: guest, code: 'ABC' }));
    act(() => session().handoff({ role: 'host', client: host, settings: SETTINGS }));
    expect(guest.calls.filter((x) => x.method === 'leave')).toHaveLength(0);
    expect(disposed(guest)).toBe(1);
    expect(disposed(host)).toBe(0);
    expect(session().room?.client).toBe(host);
    act(() => session().handoff(null));
    expect(disposed(host)).toBe(1);
    expect(session().room).toBeNull();
  });
});
