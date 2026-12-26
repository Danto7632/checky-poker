// Story 5-3 AC-13 / AC-14 (W2-R7, D31): frontend/README.md says how to run, build, test and scan, lists the same flags
// as .env.example, how the brand assets and landing images are made, how SEO is checked and how the noindex comes off,
// the supported regions with the Korea sentence, and the four honest limits — and none of the old prototype's text.
// ATTRIBUTIONS.md has no unsourced line (the Unsplash photos are gone) and lists the bundled fonts.
import { describe, expect, it } from 'vitest';
import { KO_NOTICE } from '../gate/ko-notice';
import { readRepoFile } from '../testing/node-fs';

const readme = readRepoFile('frontend/README.md');
const env = readRepoFile('frontend/.env.example');

describe('frontend/README.md', () => {
  it('commands: root workspace install, dev, the lead chain, build, scan, preview', () => {
    for (const cmd of ['npm ci', 'npm run dev -w frontend', 'npm run typecheck && npm run lint && npm test', 'npm run build', 'node frontend/scripts/scan-dist.mjs', 'npx vite preview']) expect(readme, cmd).toContain(cmd);
  });

  it('the same flags as .env.example, each in the table', () => {
    const flags = [...env.matchAll(/^(VITE_[A-Z0-9_]+)=/gm)].map((m) => m[1]!);
    expect(flags.length).toBeGreaterThanOrEqual(8);
    for (const f of flags) expect(readme, f).toContain(`\`${f}\``);
  });

  it('the E2E pair check is a command anyone can run (Thomas 5-3 L-2); _routes.json follows KR_BLOCK; the date is LEGAL_PUBLISHED', () => {
    expect(readme).toContain('VITE_E2E=true npm run build && node frontend/scripts/scan-dist.mjs --e2e && npm run build && node frontend/scripts/scan-dist.mjs');
    expect(readme).toMatch(/`public\/_routes\.json` follows the dormant Korea block/);
    expect(readme).toContain('`LEGAL_PUBLISHED`');
    expect(readme).not.toContain('LEGAL_UPDATED');
    expect(readme).toMatch(/`Yeti`[\s\S]*`Daumoa`/);
  });

  it('brand assets, landing images, SEO checks and the noindex removal procedure', () => {
    expect(readme).toContain('node frontend/scripts/brand-assets.mjs icons');
    expect(readme).toContain('node frontend/scripts/brand-assets.mjs captures');
    expect(readme).toContain('lighthouse');
    expect(readme).toMatch(/X-Robots-Tag: noindex[\s\S]*lead's approval|lead's approval[\s\S]*X-Robots-Tag: noindex/);
  });

  it('regions: Japan, the United States and Canada; the Korea sentence as in the root README; release builds have no ko', () => {
    expect(readme).toContain('Japan, the United States and Canada');
    expect(readme).toContain(`> ${KO_NOTICE}`);
    expect(readme).toMatch(/No Korean in a release build/);
  });

  it('the four honest limits (help copy facts): AI bot cards, a determined host, host leaves, blocked networks', () => {
    const limits = readme.slice(readme.indexOf('## Honest limits')).replace(/\s+/g, ' '); // lines wrap in the file
    expect(limits).toContain("AI bots' cards can show up in the host's developer tools");
    expect(limits).toContain('A determined host could find other players\' cards');
    expect(limits).toContain('If the host leaves without handing the room over, the room ends');
    expect(limits).toContain('relays the encrypted game data through Cloudflare when it can');
    expect(limits).toContain('diagnostics');
  });

  it('none of the old prototype: no AIPOT, no API base URL, no Figma link', () => {
    expect(readme).not.toMatch(/AIPOT|VITE_API_BASE_URL|figma\.com/i);
    expect(env).not.toContain('VITE_API_BASE_URL');
  });
});

describe('frontend/ATTRIBUTIONS.md (AC-13, D-53-3)', () => {
  const attributions = readRepoFile('frontend/ATTRIBUTIONS.md');
  it('lists the bundled fonts with their licence; no Unsplash or Figma Make line', () => {
    for (const font of ['Pretendard JP', 'Bricolage Grotesque', 'JetBrains Mono']) expect(attributions).toContain(font);
    expect(attributions).toContain('SIL Open Font License 1.1');
    expect(attributions).not.toMatch(/Unsplash|Figma Make/);
  });
});
