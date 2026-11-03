// Automated accessibility check with axe-core on the main screens (G-01, P-01, H-01, PR-01, T-01 my turn + the rest
// of this story's screens). happy-dom has no layout, so rules that need rendering geometry (color-contrast) are off;
// contrast is computed from tokens in fonts-contrast.test.ts and re-checked in a real browser in W6.
// The dialog sweep (MS-R1 D-MS1-1): on every catalogue screen each open alertdialog has a description that exists,
// and nothing warns on the console (Radix AlertDialog warns in every build when the description is missing). No element
// inside any dialog's description carries aria-label (review N-1): Chrome reads a descendant's aria-label instead of
// its content when it builds the description, so R-08's radio group made the description repeat the title.
import axe from 'axe-core';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderScreen, SCREENS } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';

installDomShims();
afterEach(cleanup);

describe.each(['en', 'ja'] as const)('axe (%s)', (lang) => {
  it.each(SCREENS.map((s) => [s.id, s] as const))('%s has no violations', async (_, c) => {
    await renderScreen(c, lang);
    const root = c.modal ? document.querySelector('[role="dialog"], [role="alertdialog"]')! : document.body;
    const result = await axe.run(root, { rules: { 'color-contrast': { enabled: false } }, resultTypes: ['violations'] });
    const summary = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    expect(summary).toEqual([]);
  });
});

describe('dialog sweep: every alertdialog is described, no console warnings (D-MS1-1)', () => {
  it('the catalogue has alertdialogs to check', () => {
    expect(SCREENS.filter((s) => s.modal).length).toBeGreaterThanOrEqual(4);
  });

  it.each(SCREENS.map((s) => [s.id, s] as const))('%s', async (_, c) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await renderScreen(c, 'en');
      await act(async () => undefined); // Radix checks the description in an effect after mount
      for (const dialog of document.querySelectorAll('[role="alertdialog"]')) {
        const id = dialog.getAttribute('aria-describedby');
        expect(id, dialog.getAttribute('data-testid') ?? 'alertdialog').toBeTruthy();
        expect(document.getElementById(id!)?.textContent?.trim(), dialog.getAttribute('data-testid') ?? 'alertdialog').toBeTruthy();
      }
      for (const dialog of document.querySelectorAll('[role="alertdialog"][aria-describedby], [role="dialog"][aria-describedby]')) {
        const description = document.getElementById(dialog.getAttribute('aria-describedby')!);
        const labelled = description === null ? [] : [description, ...description.querySelectorAll('*')].filter((el) => el.hasAttribute('aria-label'));
        expect(labelled.map((el) => `${el.tagName} aria-label=${el.getAttribute('aria-label')}`), dialog.getAttribute('data-testid') ?? 'dialog').toEqual([]);
      }
      expect(warn.mock.calls.map((a) => String(a[0]).slice(0, 80))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});
