// Screen guardrails (accessibility.md section 9, C12, SS3 G-1..G-8, US45): every screen of this story, in en and ja,
// renders no currency next to a number, no banned word (scan-dist's own S5/S6 matcher, scanWords, with the rules in
// frontend/scripts/scan-allow.json — one matcher, so the inflected forms and the contextual disclosure rule of lead
// R4-L11 apply here too), no remote image, and every win-chance number follows the SC4 rule — an estimate always
// carries "≈" and "Estimate", an exact value never carries "≈".
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderScreen, SCREENS } from '../testing/screens';
import { installDomShims } from '../testing/setup-dom';

installDomShims();
afterEach(cleanup);

interface ScanDist {
  loadRules(): Record<string, unknown>;
  scanWords(text: string, rules: Record<string, unknown>, where: string, allowed?: string[]): { rule: string; snippet: string }[];
  disclosureSentences(dicts: Record<string, string>[], rules: Record<string, unknown>): string[];
}
const scan = await vi.importActual<ScanDist>('../../../scripts/scan-dist.mjs');
const rules = scan.loadRules();
const disclosureSentences = scan.disclosureSentences([en, ja], rules);

const violations = (text: string): string[] => scan.scanWords(text, rules, 'screen', disclosureSentences).map((f) => `${f.rule}: ${f.snippet}`);

describe.each(['en', 'ja'] as const)('guardrails (%s)', (lang) => {
  it.each(SCREENS.map((s) => [s.id, s] as const))('%s', async (_, c) => {
    const { container } = await renderScreen(c, lang);
    const text = document.body.textContent ?? '';
    expect(violations(text)).toEqual([]);
    expect(container.querySelectorAll('img[src^="http"], img[src^="//"]')).toHaveLength(0);
    // C12: the win-chance panel, when present, must match its method.
    const odds = document.querySelector('[data-testid="T-01.liveOdds"]');
    if (odds) {
      const value = odds.querySelector('[data-testid="T-01.oddsValue"]')?.textContent ?? '';
      const estimate = odds.querySelector('[data-testid="T-01.oddsBadge"]') !== null;
      if (estimate) {
        expect(value.startsWith('≈')).toBe(true);
        expect(odds.textContent).toMatch(lang === 'en' ? /Estimate/ : /推定/);
      } else {
        expect(value).not.toContain('≈');
      }
    }
  });
});

describe('C12 sanity: the check sees both methods', () => {
  it('renders one estimate and one exact case', async () => {
    const mc = SCREENS.find((s) => s.id === 'T-01 my turn (mc odds)')!;
    await renderScreen(mc, 'en');
    expect(document.querySelector('[data-testid="T-01.oddsBadge"]')?.textContent).toBe('Estimate ±2.4%');
    cleanup();
    const exact = SCREENS.find((s) => s.id === 'T-01 my turn (exact odds)')!;
    await renderScreen(exact, 'en');
    expect(document.querySelector('[data-testid="T-01.oddsBadge"]')).toBeNull();
  });
});
