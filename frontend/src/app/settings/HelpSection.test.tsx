// S-03 (AC-10): five sections, ui-spec copy (en / ja); the fairness text says the three honest things; the host and
// connection sections end with their residual-risk sentences; Settings #help and /help/connect. Story 5-3: AC-24 (the
// connection tips' last two sentences say what D32 does — relayed through Cloudflare when possible) and AC-23 (a sixth
// section, Rules and reports: chat rules, removing a player, the contact email only once it is set, the legal links).
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../shell/AppShell';
import { renderI18n, renderRoutes } from '../testing/render';
import HelpConnectPage from './HelpConnectPage';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { HelpSection, RulesAndReports } from './HelpSection';
import { SettingsScreen } from './SettingsScreen';

afterEach(cleanup);

describe('HelpSection', () => {
  it.each([
    ['en', ['Is this fair?', 'What happens if the host leaves?', 'Got disconnected?', 'Is this gambling?', 'Connection tips', 'Rules and reports']],
    ['ja', ['公平ですか？', 'ホストが抜けたらどうなりますか？', '接続が切れたら', 'これはギャンブルですか？', '接続のヒント', 'ルールと報告']],
  ] as const)('%s: five sections and Rules and reports, in order', (lang, titles) => {
    renderI18n(<HelpSection />, lang);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(titles);
  });

  it('fairness: other players never get your cards · a determined host could · AI bots\' cards can show to the host', () => {
    renderI18n(<HelpSection />);
    const fair = screen.getByTestId('S-03.fair').textContent ?? '';
    expect(fair).toContain('The people you play against never receive your cards');
    expect(fair).toContain('a host who really wanted to could still find them');
    expect(fair).toContain("AI bots' cards can show up in the host's developer tools");
    expect(screen.getByTestId('S-03.host').textContent).toMatch(/On phones, closing the tab may not ask for confirmation first\.$/);
    expect(screen.getByTestId('S-03.connect').textContent).toMatch(/If that relay isn't available either, it can't connect on those networks\.$/);
  });

  it.each([
    ['en', en],
    ['ja', ja],
  ] as const)('AC-24 (%s): the connection tips are the new help.connect.body, here and on /help/connect; the old claim is gone', (lang, dict) => {
    renderI18n(<HelpSection />, lang);
    expect(screen.getByTestId('S-03.connect').querySelector('p')?.textContent).toBe(dict['help.connect.body']);
    expect(en['help.connect.body']).not.toContain("doesn't relay games through servers of its own");
    expect(ja['help.connect.body']).not.toContain('自前のサーバーでゲームを中継しない');
    cleanup();
    renderRoutes([{ path: '/help/connect', element: <HelpConnectPage /> }], '/help/connect', { lang });
    expect(screen.getByTestId('S-03.connect').querySelector('p')?.textContent).toBe(dict['help.connect.body']);
  });

  it.each([
    ['en', en, '/legal'],
    ['ja', ja, '/ja/legal'],
  ] as const)('AC-23 (%s): Rules and reports — chat rules, removing a player, terms / privacy / licenses in a new tab; no email line while unset', (lang, dict, base) => {
    renderI18n(<RulesAndReports contact={{ email: null }} />, lang);
    const section = screen.getByTestId('S-03.contact');
    const lines = [...section.querySelectorAll('p')].map((p) => p.textContent);
    expect(lines.slice(0, 2)).toEqual([dict['legal.chatRules'], dict['help.contact.host']]);
    expect(within(section).queryByTestId('S-03.contactEmail')).toBeNull();
    expect(section.querySelectorAll('a[href^="mailto:"]')).toHaveLength(0);
    for (const [id, page] of [['S-03.terms', 'terms'], ['S-03.privacy', 'privacy']] as const) {
      const a = within(section).getByTestId(id);
      expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual([`${base}/${page}`, '_blank', 'noopener']);
    }
    const licenses = within(section).getByTestId('S-03.licenses');
    expect([licenses.getAttribute('href'), licenses.getAttribute('target'), licenses.getAttribute('rel')]).toEqual(['/THIRD-PARTY-LICENSES.txt', '_blank', 'noopener']);
    expect(licenses.textContent).toBe(`${dict['legal.link.licenses']} ${dict['legal.newTab']}`);
  });

  it('AC-23: with an operator email the line has it as a mailto link, inside the sentence', () => {
    renderI18n(<RulesAndReports contact={{ email: 'op@example.org' }} />);
    const line = screen.getByTestId('S-03.contactEmail');
    expect(line.textContent).toBe(en['legal.contact.email'].replace('{email}', 'op@example.org'));
    expect(line.querySelector('a')?.getAttribute('href')).toBe('mailto:op@example.org');
  });

  it('Settings has the #help section; /help/connect is the tips page with its own h1', () => {
    renderRoutes([{ path: '/settings', element: <AppShell><SettingsScreen /></AppShell> }], '/settings#help');
    expect(within(document.getElementById('help')!).getByRole('heading', { level: 2 }).textContent).toBe('Help');
    cleanup();
    renderRoutes([{ path: '/help/connect', element: <HelpConnectPage /> }], '/help/connect');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Connection tips');
  });
});
