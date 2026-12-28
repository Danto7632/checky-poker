// shell/install.ts: the install way per browser. A fake environment per test (its own EventTarget, user agent, touch
// points, display mode), so the module's real window store is not involved here (InstallRow.test.tsx covers that).
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createInstallStore, isAppleMobile, useInstall, type BeforeInstallPromptEvent, type InstallEnv } from './install';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  ipadOld: 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1',
  // iPadOS 13+ asks for desktop sites: the user agent is a Mac's, only the touch points tell.
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
} as const;

function fakeEnv(over: { ua?: string; touch?: number; installed?: boolean; standalone?: boolean; noMatchMedia?: boolean } = {}) {
  const target = new EventTarget();
  const media = new EventTarget() as EventTarget & { matches: boolean };
  media.matches = over.installed ?? false;
  const queries: string[] = [];
  const env: InstallEnv = {
    target,
    userAgent: () => over.ua ?? UA.android,
    maxTouchPoints: () => over.touch ?? 0,
    matchMedia: over.noMatchMedia
      ? () => null
      : (q) => {
          queries.push(q);
          return media as unknown as MediaQueryList;
        },
    standalone: () => over.standalone,
  };
  return { env, target, media, queries };
}

function promptEvent(opts: { outcome?: 'accepted' | 'dismissed'; rejects?: boolean } = {}) {
  const e = new Event('beforeinstallprompt', { cancelable: true }) as BeforeInstallPromptEvent & { prompt: ReturnType<typeof vi.fn> };
  Object.assign(e, {
    prompt: vi.fn(() => (opts.rejects ? Promise.reject(new DOMException('no activation', 'NotAllowedError')) : Promise.resolve())),
    userChoice: Promise.resolve({ outcome: opts.outcome ?? 'accepted', platform: 'web' }),
  });
  return e;
}

describe('install store', () => {
  it('captures beforeinstallprompt: default prevented (no mini-infobar), kind "prompt", subscribers told', () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    const seen = vi.fn();
    store.subscribe(seen);
    expect(store.getSnapshot()).toBe('none');
    const e = promptEvent();
    target.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(store.getSnapshot()).toBe('prompt');
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('prompt() calls the event once, before telling anyone, and the event is spent', async () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    const e = promptEvent({ outcome: 'accepted' });
    target.dispatchEvent(e);
    const order: string[] = [];
    e.prompt.mockImplementation(() => (order.push('prompt'), Promise.resolve()));
    store.subscribe(() => order.push('emit'));
    const first = store.prompt(); // not awaited: the call to the browser must already have happened (user activation)
    expect(e.prompt).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['prompt', 'emit']);
    expect(store.getSnapshot()).toBe('none');
    await expect(store.prompt()).resolves.toBe('unavailable'); // a double click
    await expect(first).resolves.toBe('accepted');
    expect(e.prompt).toHaveBeenCalledTimes(1);
  });

  it('the user says no: "dismissed"; a fresh event from the browser brings the row back', async () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    target.dispatchEvent(promptEvent({ outcome: 'dismissed' }));
    await expect(store.prompt()).resolves.toBe('dismissed');
    expect(store.getSnapshot()).toBe('none');
    target.dispatchEvent(promptEvent());
    expect(store.getSnapshot()).toBe('prompt');
  });

  it('a refused prompt() (no user activation) is "unavailable", never an unhandled rejection', async () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    target.dispatchEvent(promptEvent({ rejects: true }));
    await expect(store.prompt()).resolves.toBe('unavailable');
  });

  it('appinstalled (installed from the browser menu) drops the saved event', () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    target.dispatchEvent(promptEvent());
    target.dispatchEvent(new Event('appinstalled'));
    expect(store.getSnapshot()).toBe('none');
  });

  it.each([
    ['display-mode standalone / fullscreen', { installed: true }],
    ['iOS navigator.standalone', { standalone: true }],
  ] as const)('running installed (%s): "none" even with a saved event and an iPhone', (_, over) => {
    const { env, target, queries } = fakeEnv({ ...over, ua: UA.iphone });
    const store = createInstallStore(env);
    target.dispatchEvent(promptEvent());
    expect(store.getSnapshot()).toBe('none');
    if ('installed' in over) expect(queries).toContain('(display-mode: standalone), (display-mode: fullscreen)');
  });

  it('follows a display-mode change ("Open in app" moves this document into an app window)', () => {
    const { env, media } = fakeEnv({ ua: UA.iphone });
    const store = createInstallStore(env);
    const seen = vi.fn();
    const off = store.subscribe(seen);
    expect(store.getSnapshot()).toBe('ios');
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe('none');
    off();
    media.dispatchEvent(new Event('change'));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['iPhone', UA.iphone, 0, 'ios'],
    ['iPad (old user agent)', UA.ipadOld, 5, 'ios'],
    ['iPad asking for desktop sites (Mac user agent + touch points)', UA.ipadDesktop, 5, 'ios'],
    ['a Mac (no touch points)', UA.ipadDesktop, 0, 'none'],
    ['Android Chrome before its event', UA.android, 5, 'none'],
  ] as const)('%s -> %s', (_, ua, touch, kind) => {
    const { env } = fakeEnv({ ua, touch });
    expect(isAppleMobile(env)).toBe(kind === 'ios');
    expect(createInstallStore(env).getSnapshot()).toBe(kind);
  });

  it('a browser without matchMedia counts as not installed', () => {
    const { env } = fakeEnv({ ua: UA.iphone, noMatchMedia: true });
    expect(createInstallStore(env).getSnapshot()).toBe('ios');
  });
});

describe('useInstall', () => {
  it('re-renders when the event arrives and when it is used', async () => {
    const { env, target } = fakeEnv();
    const store = createInstallStore(env);
    const { result } = renderHook(() => useInstall(store));
    expect(result.current.kind).toBe('none');
    act(() => void target.dispatchEvent(promptEvent()));
    expect(result.current.kind).toBe('prompt');
    await act(async () => void (await result.current.prompt()));
    expect(result.current.kind).toBe('none');
  });
});
