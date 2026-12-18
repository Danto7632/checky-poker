// O-6 / AC-16 (w5-r1-design-pre section 1.4): a gated screen whose chunk does not load shows "This screen didn't load"
// — never the boot text — with Try again (imports it again, once), Reload (only online) and Go home; offline it says
// so without Reload; any other render error reaches the routes' errorElement, the boot screen. Real routes.tsx, fresh
// module graph per test (React.lazy and the lazy registry are module state).
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_VERSION } from '../gate/notice';
import { PROFILE } from '../testing/render';

let attempts = 0;
let failFirst = 1;
let throwInRender = false;

beforeEach(() => {
  attempts = 0;
  failFirst = 1;
  throwInRender = false;
  vi.resetModules();
  vi.doMock('../settings/HelpConnectPage', async (importOriginal) => {
    attempts += 1;
    if (attempts <= failFirst) throw new TypeError('Failed to fetch dynamically imported module');
    const real = await importOriginal<typeof import('../settings/HelpConnectPage')>();
    return {
      default: () => {
        if (throwInRender) throw new Error('a bug in the screen');
        return createElement(real.default);
      },
    };
  });
});
afterEach(() => {
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

async function open(path: string, lang: 'en' | 'ja' = 'en') {
  const rtl = await vi.importActual<typeof import('@testing-library/react')>('@testing-library/react');
  const React = await vi.importActual<typeof import('react')>('react');
  const router = await vi.importActual<typeof import('react-router')>('react-router');
  const { routes } = await vi.importActual<typeof import('../routes')>('../routes');
  const { ServicesProvider } = await vi.importActual<typeof import('./ServicesProvider')>('./ServicesProvider');
  const { TooltipProvider } = await vi.importActual<typeof import('../ui/Tooltip')>('../ui/Tooltip');
  const { TableSessionProvider } = await vi.importActual<typeof import('../room/TableSessionProvider')>('../room/TableSessionProvider');
  const composition = await vi.importActual<typeof import('../composition')>('../composition');
  const memory = await vi.importActual<typeof import('../testing/memory-storage')>('../testing/memory-storage');
  const services = composition.createAppServices(memory.createMemoryStorage({ profile: PROFILE, consentVersion: NOTICE_VERSION, lang }));
  const mem = router.createMemoryRouter(routes, { initialEntries: [path] });
  rtl.render(
    React.createElement(ServicesProvider, {
      services,
      children: React.createElement(TooltipProvider, { children: React.createElement(TableSessionProvider, { children: React.createElement(router.RouterProvider, { router: mem }) }) }),
    }),
  );
  return { rtl, router: mem };
}

describe('a screen chunk that does not load (O-6)', () => {
  it('online: the load-failure screen, not the boot text; Try again imports it once more and shows the screen', async () => {
    const { rtl } = await open('/help/connect');
    const card = await rtl.screen.findByTestId('X-01.loadFail');
    expect(card.textContent).toContain("This screen didn't load");
    expect(card.textContent).toContain('Checky Poker was updated after you opened this tab');
    expect(rtl.screen.queryByTestId('X-01.boot')).toBeNull();
    expect(document.body.textContent).not.toMatch(/out of date|offline|chunk|module|script/i);
    expect(rtl.screen.getByTestId('X-01.loadReload')).toBeTruthy();
    expect(attempts).toBe(1);
    rtl.fireEvent.click(rtl.screen.getByTestId('X-01.loadRetry'));
    expect(await rtl.screen.findByRole('heading', { level: 1, name: 'Connection tips' })).toBeTruthy();
    expect(attempts).toBe(2);
    rtl.cleanup();
  });

  it('offline: the offline sentence and no Reload (it would land on the browser\'s error page); en and ja', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const { rtl } = await open('/help/connect', 'ja');
    const card = await rtl.screen.findByTestId('X-01.loadFail');
    expect(card.textContent).toContain('この画面を読み込めませんでした');
    expect(card.textContent).toContain('インターネットに接続されておらず');
    expect(rtl.screen.queryByTestId('X-01.loadReload')).toBeNull();
    expect(document.body.textContent).not.toContain('オフライン');
    rtl.cleanup();
  });

  it('Try again that fails again keeps the screen (button usable again); Go home -> /app', async () => {
    failFirst = 2;
    const { rtl, router } = await open('/help/connect');
    await rtl.screen.findByTestId('X-01.loadFail');
    await rtl.act(async () => rtl.fireEvent.click(rtl.screen.getByTestId('X-01.loadRetry')));
    expect(rtl.screen.getByTestId('X-01.loadFail')).toBeTruthy();
    expect(rtl.screen.getByTestId('X-01.loadRetry').getAttribute('aria-busy')).toBeNull();
    rtl.fireEvent.click(rtl.screen.getByTestId('X-01.loadHome'));
    await rtl.waitFor(() => expect(router.state.location.pathname).toBe('/app'));
    rtl.cleanup();
  });

  it('a render error that is not a failed import keeps the boot screen (the branch is the import, not the text)', async () => {
    failFirst = 0;
    throwInRender = true;
    const { rtl } = await open('/help/connect');
    expect(await rtl.screen.findByTestId('X-01.boot')).toBeTruthy();
    expect(rtl.screen.queryByTestId('X-01.loadFail')).toBeNull();
    rtl.cleanup();
  });

  // 3-3 AC-22 ① (MS run 2 (5)): a chunk that did not load is an expected state with its own screen — it must not print
  // React's "caught error" and React Router's RenderErrorBoundary lines (two console.error per failure in release
  // builds). The chunk failure no longer throws into React at all; a real render bug still logs.
  it('AC-22 ①: a failed chunk logs nothing (console.error 0); a real render error still logs', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { rtl } = await open('/help/connect');
      await rtl.screen.findByTestId('X-01.loadFail');
      expect(spy).toHaveBeenCalledTimes(0);
      rtl.cleanup();
      failFirst = 0;
      throwInRender = true;
      vi.resetModules();
      const second = await open('/help/connect');
      await second.rtl.screen.findByTestId('X-01.boot');
      expect(spy.mock.calls.length).toBeGreaterThan(0); // other errors keep their log lines
      second.rtl.cleanup();
    } finally {
      spy.mockRestore();
    }
  });

  it('axe: no violations on the load-failure screen', async () => {
    const { default: axe } = await vi.importActual<{ default: typeof import('axe-core') }>('axe-core');
    const { rtl } = await open('/help/connect');
    await rtl.screen.findByTestId('X-01.loadFail');
    const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
    rtl.cleanup();
  });
});
