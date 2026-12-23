// Lead R3-L8 (SEC-R3-08) + w5-r3-design-pre §12.5: another open tab deleted everything -> this tab reloads /app (G-01
// then H-01), with nothing in between, after forgetting what only this tab's sessionStorage still holds:
//   heard        storage's own announcement (a REAL wipeAll of another storage instance, real BroadcastChannel) and a
//                bare {type: 'storage.wiped'} post; anything else on the channel is ignored
//   per tab      every cp.* entry of this tab's sessionStorage removed when the message is handled, before any await —
//                also in a tab that never loaded the key store or the game services (SEC-R3C-04: the invite confirm
//                step, a chunk in flight or failed); entries of other names stay. A page that did load the game
//                services also clears the friend-room entry through session, right before the reload (the listener
//                never starts that load itself)
//   once         however many announcements arrive, one reload
//   no channel   a browser without BroadcastChannel (or whose constructor throws) renders and does nothing
import 'fake-indexeddb/auto';
import { act, cleanup, render } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearActiveGuestRoom, getActiveGuestRoom } from '@/session';
import { createStorage, WIPE_CHANNEL } from '@/storage';
import type { GameServices } from '../game-services';
import { memoryArea } from '../testing/review-fixtures';
import appSource from '../App.tsx?raw';
import { BOOT_KEY, REPLAY_KEY } from './boot';
import { WipeListener } from './WipeListener';

const game = vi.hoisted(() => ({ started: null as Promise<unknown> | null, loads: 0 }));
vi.mock('../composition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../composition')>()),
  startedGameServices: () => game.started,
  loadGameServices: () => {
    game.loads += 1;
    return Promise.reject(new Error('the listener must not load the game services'));
  },
}));

// This file models a tab whose key store has NOT loaded (its own wipe listener lives in @/ai): if anything here ever
// imported @/ai, the key store would clear the planted key itself and the SEC-R3C-04 test below would pass vacuously.
vi.mock('@/ai', () => {
  throw new Error('WipeListener tests model a tab that has not loaded @/ai (the key store)');
});

const others: BroadcastChannel[] = [];
const otherTab = () => {
  const c = new BroadcastChannel(WIPE_CHANNEL);
  others.push(c);
  return c;
};
/** BroadcastChannel delivers in a later task: wait until `ok` holds (or give up after ~1 s). */
const settle = async (ok: () => boolean) => {
  for (let k = 0; k < 100 && !ok(); k += 1) await act(async () => new Promise((r) => setTimeout(r, 10)));
};
/** Names of this tab's sessionStorage entries under the app prefix (storage.webstorage.v1 `cp.`). */
const cpEntries = (): string[] =>
  Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i) ?? '').filter((k) => k.startsWith('cp.'));
/** What a tab on the invite confirm step holds (MS-R3 run 2 S2): a remember-off key, an invite, a room entry. */
const plantPreWarmUpTab = () => {
  sessionStorage.setItem('cp.byok.v1.openai', JSON.stringify({ key: 'fake-openai-key-for-tests' })); // fake value
  sessionStorage.setItem(BOOT_KEY, JSON.stringify({ route: '/join', secret: 'ABCDE12345' }));
  sessionStorage.setItem('cp.session.v1', JSON.stringify({ role: 'guest', code: 'K7M2Q9XRT4' }));
  sessionStorage.setItem('other.app.key', 'not ours');
};

beforeEach(() => {
  game.started = null;
  game.loads = 0;
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  for (const c of others.splice(0)) c.close();
});

describe('another tab deleted everything (R3-L8)', () => {
  it('a real wipeAll in another storage instance: this tab reloads /app once, and its per-tab entries are gone', async () => {
    const reload = vi.fn();
    sessionStorage.setItem(BOOT_KEY, JSON.stringify({ route: '/join', secret: 'K7M2Q9XRT4' }));
    sessionStorage.setItem(REPLAY_KEY, '1.AAAA');
    render(<WipeListener reload={reload} />);
    const tabA = createStorage({ indexedDB: new IDBFactory(), localStorage: memoryArea(), sessionStorage: memoryArea() });
    await tabA.hands.count();
    await tabA.wipeAll();
    await settle(() => reload.mock.calls.length > 0);
    expect(reload.mock.calls).toEqual([['/app']]);
    expect(sessionStorage.getItem(BOOT_KEY)).toBeNull();
    expect(sessionStorage.getItem(REPLAY_KEY)).toBeNull();
    expect(game.loads).toBe(0);
  });

  it('a seated guest tab: the friend-room entry is cleared through session BEFORE the reload', async () => {
    const order: string[] = [];
    sessionStorage.setItem('cp.session.v1', JSON.stringify({ role: 'guest', code: 'K7M2Q9XRT4' })); // what session writes
    expect(getActiveGuestRoom()).toEqual({ code: 'K7M2Q9XRT4' });
    game.started = Promise.resolve({
      clearActiveGuestRoom: () => {
        order.push('clear');
        clearActiveGuestRoom();
      },
    } as unknown as GameServices);
    const reload = vi.fn(() => void order.push('reload'));
    render(<WipeListener reload={reload} />);
    otherTab().postMessage({ type: 'storage.wiped' });
    await settle(() => reload.mock.calls.length > 0);
    expect(order).toEqual(['clear', 'reload']);
    expect(getActiveGuestRoom()).toBeNull(); // H-01 will not offer "Back to the table"
  });

  it('game services that failed to load: still one reload', async () => {
    game.started = Promise.reject(new Error('chunk'));
    game.started.catch(() => undefined);
    const reload = vi.fn();
    render(<WipeListener reload={reload} />);
    otherTab().postMessage({ type: 'storage.wiped' });
    await settle(() => reload.mock.calls.length > 0);
    expect(reload).toHaveBeenCalledWith('/app');
  });

  // SEC-R3C-04 / MS-R3 run 2 S2: before the fix the remember-off key and the room entry survived here, and K-01 said
  // "Saved · This tab only" after the gate.
  it('a tab before any warm-up (invite confirm step): every cp.* entry is gone BEFORE the reload, others stay', async () => {
    plantPreWarmUpTab();
    let leftAtReload: string[] | null = null;
    const reload = vi.fn(() => void (leftAtReload = cpEntries()));
    render(<WipeListener reload={reload} />);
    otherTab().postMessage({ type: 'storage.wiped' });
    await settle(() => reload.mock.calls.length > 0);
    expect(reload.mock.calls).toEqual([['/app']]);
    expect(leftAtReload).toEqual([]);
    expect(cpEntries()).toEqual([]);
    expect(sessionStorage.getItem('other.app.key')).toBe('not ours');
    expect(game.loads).toBe(0); // nothing was loaded to get there
  });

  it.each([
    ['still loading (chunk in flight)', () => new Promise<never>(() => undefined)],
    ['failed to load (offline)', () => Promise.reject(new Error('chunk'))],
  ])('game services %s: the cp.* entries go when the message is handled, without waiting for the chunk', async (_, started) => {
    plantPreWarmUpTab();
    game.started = started();
    game.started.catch(() => undefined);
    render(<WipeListener reload={vi.fn()} />);
    otherTab().postMessage({ type: 'storage.wiped' });
    await settle(() => cpEntries().length === 0);
    expect(cpEntries()).toEqual([]);
    expect(sessionStorage.getItem('other.app.key')).toBe('not ours');
  });

  it('two announcements (two tabs, or this tab\'s own): one reload', async () => {
    const reload = vi.fn();
    render(<WipeListener reload={reload} />);
    otherTab().postMessage({ type: 'storage.wiped' });
    otherTab().postMessage({ type: 'storage.wiped' });
    await settle(() => reload.mock.calls.length > 0);
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('anything else on the channel is ignored', async () => {
    const reload = vi.fn();
    sessionStorage.setItem(REPLAY_KEY, '1.AAAA');
    render(<WipeListener reload={reload} />);
    const tab = otherTab();
    for (const data of [null, 'storage.wiped', { type: 'storage.wipe' }, { kind: 'storage.wiped' }, ['storage.wiped']]) tab.postMessage(data);
    await act(async () => new Promise((r) => setTimeout(r, 80)));
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(REPLAY_KEY)).toBe('1.AAAA');
  });

  it('unmounted: the channel is closed and hears nothing', async () => {
    const reload = vi.fn();
    const { unmount } = render(<WipeListener reload={reload} />);
    unmount();
    otherTab().postMessage({ type: 'storage.wiped' });
    await act(async () => new Promise((r) => setTimeout(r, 80)));
    expect(reload).not.toHaveBeenCalled();
  });

  it('no BroadcastChannel, or a constructor that throws: renders, does nothing', () => {
    const reload = vi.fn();
    // Thomas 4-3 r2 N-4: `Channel={undefined}` would fall back to the default parameter (the real constructor); the
    // browser without one is a page whose global is missing.
    vi.stubGlobal('BroadcastChannel', undefined);
    try {
      expect(() => render(<WipeListener reload={reload} />)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    const Throwing = function () {
      throw new Error('blocked');
    } as unknown as typeof BroadcastChannel;
    expect(() => render(<WipeListener reload={reload} Channel={Throwing} />)).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('mounted once for the whole page', () => {
  it('App renders <WipeListener /> outside the router (every route, the gate included)', () => {
    expect(appSource).toMatch(/<\/TooltipProvider>\s*<WipeListener \/>/);
  });
});
