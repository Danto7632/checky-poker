// AC-10 (US39 AC4 first part, N16): app.html carries one shared Open Graph / Twitter card for every app URL — shared
// hands live in the fragment, so there is no per-hand preview — and stays noindex. The image file is 5-3's.
import { describe, expect, it } from 'vitest';
import { readRepoFile } from '../testing/node-fs';

const doc = new DOMParser().parseFromString(readRepoFile('frontend/app.html'), 'text/html');
const meta = (attr: 'property' | 'name', key: string) => doc.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content') ?? null;

describe('app.html link preview meta', () => {
  it('has the shared OG and Twitter card', () => {
    expect(meta('property', 'og:type')).toBe('website');
    expect(meta('property', 'og:title')).toBe('Checky Poker — Free poker with friends and AI bots');
    expect(meta('property', 'og:description')).toBe('They trash-talk, they bluff, and after every hand they show you what they were thinking. Free · No sign-up · Nothing to install');
    expect(meta('property', 'og:image')).toBe('https://checkypoker.pages.dev/og/og-en.png');
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
  });

  it('keeps noindex, and no meta names a hand or a fragment', () => {
    expect(meta('name', 'robots')).toBe('noindex');
    const preview = [...doc.querySelectorAll('meta[property^="og:"], meta[name^="twitter:"]')].map((m) => m.getAttribute('content') ?? '');
    expect(preview).toHaveLength(6);
    expect(preview.join('\n')).not.toMatch(/#|replay|Hand #/);
  });
});
