// 4-3 AC-1 entry point (M3A-09): the TopBar has exactly one History link (-> /history), next to Settings; its word
// shows from 768 and is the link's name at every width (icon + sr-only text below 768).
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderRoutes } from '../testing/render';
import { TopBar } from './TopBar';

afterEach(cleanup);

describe('TopBar', () => {
  it.each([
    ['en', 'History', 'Settings'],
    ['ja', '履歴', '設定'],
  ] as const)('%s: one History link to /history before Settings', (lang, history, settings) => {
    renderRoutes([{ path: '/x', element: <TopBar /> }], '/x', { lang });
    const links = screen.getAllByRole('link', { name: history });
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('/history');
    const nav = screen.getByRole('navigation');
    const names = [...nav.querySelectorAll('a')].map((a) => a.textContent);
    expect(names.indexOf(history)).toBeLessThan(names.indexOf(settings));
  });
});
