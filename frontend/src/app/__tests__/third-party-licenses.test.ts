// W6 G-01: scripts/third-party-licenses.mjs, which writes dist/THIRD-PARTY-LICENSES.txt. The point of these tests is the
// failure side: a shipped package without a license text, or a stored text for another version, stops the build. What a
// real build finds in the bundle is checked by the build itself and by scan-dist S14.
import { expect, it, vi } from 'vitest';
import sources from '../../../scripts/licenses/sources.json';
import { readRepoBytes, readRepoFile, repoFileExists } from '../testing/node-fs';

interface Entry {
  name: string;
  version: string;
  license: string;
  text: string;
  inside?: string;
}
interface Sound {
  file: string;
  sha256: string;
  title: string;
  author: string;
  source: string;
  license: string;
  licenseUrl: string;
  changes: string;
}
type Sources = { missing: { file: string; packages: Record<string, string> }[]; embedded: Record<string, { version: string; packages: { name: string; version: string; license: string; file: string }[] }> };
interface Module {
  packageOf(id: string, repo?: string): { name: string; dir: string } | null;
  licenseEntries(found: Map<string, string>, sources: Sources): Entry[];
  renderLicenses(entries: Entry[], sounds?: Sound[]): string;
}
const { packageOf, licenseEntries, renderLicenses } = await vi.importActual<Module>('../../../scripts/third-party-licenses.mjs');
const { cwd } = await vi.importActual<{ cwd(): string }>('node:process'); // the repository root (see node-fs.ts)
const installed = (name: string) => new Map([[`${cwd()}/node_modules/${name}`, name]]);
const NONE: Sources = { missing: [], embedded: {} };

it('places a bundled file: npm package (scoped, nested, with a query), own code, tool helper; anything else throws', () => {
  expect(packageOf('/r/node_modules/@a/b/dist/x.mjs?v=1', '/r')).toEqual({ name: '@a/b', dir: '/r/node_modules/@a/b' });
  expect(packageOf('/r/node_modules/a/node_modules/c/x.js', '/r')).toEqual({ name: 'c', dir: '/r/node_modules/a/node_modules/c' });
  expect(packageOf('/r/packages/engine/src/index.ts', '/r')).toBeNull();
  expect(packageOf('\0vite/preload-helper.js', '/r')).toBeNull();
  expect(() => packageOf('\0some-plugin/helper', '/r')).toThrow(/unknown virtual module/);
  expect(() => packageOf('/elsewhere/x.js', '/r')).toThrow(/outside the repository/);
});

it('a package with a license file needs nothing stored', () => {
  const [react] = licenseEntries(installed('react'), NONE);
  expect(react).toMatchObject({ name: 'react', license: 'MIT' });
  expect(react!.text).toContain('Permission is hereby granted');
});

it('a shipped package without a license text stops the build, and so does a text stored for another version', () => {
  const name = 'react-remove-scroll-bar'; // published without a license file
  expect(licenseEntries(installed(name), sources)[0]!.text).toContain('Anton Korzunov');
  expect(() => licenseEntries(installed(name), NONE)).toThrow(/react-remove-scroll-bar@\S+ ships no license text/);
  const other = { ...NONE, missing: [{ file: 'react-remove-scroll-bar.txt', packages: { [name]: '0.0.1' } }] };
  expect(() => licenseEntries(installed(name), other)).toThrow(/was checked for 0\.0\.1/);
});

it('mqtt brings the packages inside it; the list is for that exact version', () => {
  const names = licenseEntries(installed('mqtt'), sources).filter((e) => e.inside === 'mqtt').map((e) => e.name);
  expect(names).toEqual(expect.arrayContaining(['@jspm/core', 'ieee754', 'readable-stream', 'worker-timers', 'ws']));
  const other = { ...sources, embedded: { mqtt: { ...sources.embedded.mqtt, version: '0.0.1' } } };
  expect(() => licenseEntries(installed('mqtt'), other)).toThrow(/pre-bundled packages were listed for 0\.0\.1/);
});

it('every stored text is there and says it is a license', () => {
  const files = [...sources.missing.map((m) => m.file), ...sources.embedded.mqtt.packages.map((p) => p.file)];
  for (const f of new Set(files)) expect(readRepoFile(`frontend/scripts/licenses/${f}`), f).toMatch(/Copyright[\s\S]*(?:WITHOUT WARRANTY|AS IS|DISCLAIMS ALL WARRANTIES)/i);
});

it('the sound under CC BY is credited after the packages: title, author, source, license and changes', () => {
  const text = renderLicenses([{ name: 'a', version: '1', license: 'MIT', text: 'T' }], sources.sounds);
  const sound = text.slice(text.indexOf('\nSound\n'));
  expect(text.indexOf('\nSound\n')).toBeGreaterThan(text.indexOf('\nT\n'));
  for (const part of ['"Magic Wand Noise" by Mike Koenig', 'sound/victory.mp3', 'https://soundbible.com/474-Magic-Wand-Noise.html', 'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/', 'Changes: none']) {
    expect(sound).toContain(part);
  }
});

it('a credited sound is the very file the credit was checked for', async () => {
  for (const s of sources.sounds) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(readRepoBytes(`frontend/public/${s.file}`))));
    expect([...digest].map((b) => b.toString(16).padStart(2, '0')).join(''), s.file).toBe(s.sha256);
  }
});

it('packages with the same text share one copy of it', () => {
  const text = renderLicenses([{ name: 'b', version: '2', license: 'MIT', text: 'T' }, { name: 'a', version: '1', license: 'MIT', text: 'T', inside: 'z' }]);
  expect(text).toContain('a 1 (MIT), inside z\nb 2 (MIT)\n');
  expect(text.split('\nT\n')).toHaveLength(2);
});
