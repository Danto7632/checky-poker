// ui/useFullscreen: supported only where <html> has requestFullscreen (not iPhone Safari — happy-dom has none either,
// which is the unsupported case here); `on` follows fullscreenchange; refusals are swallowed.
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFullscreen } from './useFullscreen';

let element: Element | null = null;

/**
 * Gives the document a Fullscreen API whose requests resolve (or reject); fullscreenElement is what change() set.
 * The request is a plain function, not vi.fn: a spy attaches its own handler to a returned promise (settledResults),
 * which would hide exactly the unhandled rejection the refusal test looks for.
 */
function stubFullscreen(opts: { rejects?: boolean } = {}) {
  const calls: (FullscreenOptions | undefined)[] = [];
  const request = Object.assign(
    (options?: FullscreenOptions) => {
      calls.push(options);
      return opts.rejects ? Promise.reject(new TypeError('Permissions check failed')) : Promise.resolve();
    },
    { calls },
  );
  const exit = vi.fn(() => Promise.resolve());
  Object.defineProperty(document.documentElement, 'requestFullscreen', { value: request, configurable: true });
  Object.defineProperty(document, 'exitFullscreen', { value: exit, configurable: true });
  Object.defineProperty(document, 'fullscreenElement', { get: () => element, configurable: true });
  return { request, exit };
}

function change(to: Element | null) {
  element = to;
  document.dispatchEvent(new Event('fullscreenchange'));
}

afterEach(() => {
  element = null;
  for (const [target, key] of [[document.documentElement, 'requestFullscreen'], [document, 'exitFullscreen'], [document, 'fullscreenElement']] as const) {
    if (Object.prototype.hasOwnProperty.call(target, key)) Reflect.deleteProperty(target, key);
  }
});

describe('useFullscreen', () => {
  it('without requestFullscreen (iPhone Safari): not supported, toggle does nothing and does not throw', () => {
    const { result } = renderHook(() => useFullscreen());
    expect(result.current).toMatchObject({ supported: false, on: false });
    expect(() => result.current.toggle()).not.toThrow();
  });

  it('asks for <html> with the navigation bar hidden; `on` follows fullscreenchange, also when Esc leaves', () => {
    const { request, exit } = stubFullscreen();
    const { result } = renderHook(() => useFullscreen());
    expect(result.current).toMatchObject({ supported: true, on: false });
    act(() => result.current.toggle());
    expect(request.calls).toEqual([{ navigationUI: 'hide' }]);
    expect(result.current.on).toBe(false); // nothing changes until the browser says so
    act(() => change(document.documentElement));
    expect(result.current.on).toBe(true);
    act(() => result.current.toggle());
    expect(exit).toHaveBeenCalledTimes(1);
    act(() => change(null)); // Esc, the browser's own control or the exit above
    expect(result.current.on).toBe(false);
  });

  it('a refused request stays off and leaves no unhandled rejection', async () => {
    const { request } = stubFullscreen({ rejects: true });
    const { result } = renderHook(() => useFullscreen());
    act(() => result.current.toggle());
    // Wait one macrotask: Node reports an unhandled rejection after the microtasks, and Vitest fails the run on it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(request.calls).toHaveLength(1);
    expect(result.current.on).toBe(false);
  });
});
