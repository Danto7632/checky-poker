// Lead R4-L13 (Thomas 5-3 L-4): S-03 Rules and reports shows the lead's OPERATOR_CONTACT itself, read from @/config —
// no build-time copy. The value is mocked here to a set address (the shipped one is null until the user supplies it),
// so a screen that read anything else — the old `define` stand-in, which is undefined in tests — would draw no line.
// Its own file: the mock replaces @/config for every test in it.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import { renderI18n } from '../testing/render';
import { RulesAndReports } from './HelpSection';

vi.mock('@/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config')>()),
  OPERATOR_CONTACT: Object.freeze({ handle: 'checky-op', email: 'op@example.org' }),
}));

afterEach(cleanup);

describe('RulesAndReports reads OPERATOR_CONTACT from @/config (R4-L13)', () => {
  it('with no contact passed, the line is the configured email as a mailto link', () => {
    renderI18n(<RulesAndReports />);
    const line = screen.getByTestId('S-03.contactEmail');
    expect(line.textContent).toBe(en['legal.contact.email'].replace('{email}', 'op@example.org'));
    expect(line.querySelector('a')?.getAttribute('href')).toBe('mailto:op@example.org');
  });
});
