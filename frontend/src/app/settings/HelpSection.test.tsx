// S-03 (AC-10): five sections, ui-spec copy (en / ja); the fairness text says the three honest things; the host and
// connection sections end with their residual-risk sentences; Settings #help and /help/connect.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../shell/AppShell';
import { renderI18n, renderRoutes } from '../testing/render';
import HelpConnectPage from './HelpConnectPage';
import { HelpSection } from './HelpSection';
import { SettingsScreen } from './SettingsScreen';

afterEach(cleanup);

describe('HelpSection', () => {
  it.each([
    ['en', ['Is this fair?', 'What happens if the host leaves?', 'Got disconnected?', 'Is this gambling?', 'Connection tips']],
    ['ja', ['公平ですか？', 'ホストが抜けたらどうなりますか？', '接続が切れたら', 'これはギャンブルですか？', '接続のヒント']],
  ] as const)('%s: five sections in order', (lang, titles) => {
    renderI18n(<HelpSection />, lang);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(titles);
  });

  it('fairness: other players never get your cards · a determined host could · AI bots\' cards can show to the host', () => {
    renderI18n(<HelpSection />);
    const fair = screen.getByTestId('S-03.fair').textContent ?? '';
    expect(fair).toContain('Other players never receive your cards');
    expect(fair).toContain('a host who really wanted to could still find them');
    expect(fair).toContain("AI bots' cards can show up in the host's developer tools");
    expect(screen.getByTestId('S-03.host').textContent).toMatch(/On phones, closing the tab may not ask for confirmation first\.$/);
    expect(screen.getByTestId('S-03.connect').textContent).toMatch(/so it can't connect on those networks\.$/);
  });

  it('Settings has the #help section; /help/connect is the tips page with its own h1', () => {
    renderRoutes([{ path: '/settings', element: <AppShell><SettingsScreen /></AppShell> }], '/settings#help');
    expect(within(document.getElementById('help')!).getByRole('heading', { level: 2 }).textContent).toBe('Help');
    cleanup();
    renderRoutes([{ path: '/help/connect', element: <HelpConnectPage /> }], '/help/connect');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Connection tips');
  });
});
