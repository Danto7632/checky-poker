// third-party-licenses.mjs — writes dist/THIRD-PARTY-LICENSES.txt: name, version, copyright notices and full license text
// of everything third-party in a release build, then the credits of the sounds. vite.config.ts uses it as a build-only plugin.
//
// The list comes from the bundle itself, not from package.json, so it stays right when dependencies change:
//   JS     modules Rollup kept in a chunk — the page's and the Workers' (a Worker is a separate Rollup build, so it has
//          a small collector plugin of its own)
//   CSS    the node_modules .css files the build read (Tailwind and Vite register every @import as a watched file)
//   files  the source paths of emitted assets (the woff2 files)
//   tools  Vite, Rollup, @rollup/plugin-commonjs and esbuild, whose small runtime helpers end up in the output
// Workspace packages (packages/*) and frontend/src are this project's own code and are not listed.
//
// The build FAILS, rather than leaving something out, when a shipped package has no license text, or when a version in
// licenses/sources.json is not the installed one. That file and the texts beside it cover what node_modules cannot:
// packages published without a license file, and packages another package ships pre-bundled inside its own file (mqtt).
// Its `sounds` are the files in public/sound whose license requires a credit: the bundle does not know public/ files.
// ponytail: pre-bundled code is recognized only by esbuild's "Bundled license information" comment; a package that
// vendors code without it is not noticed — look for vendored code when adding a runtime dependency.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LICENSE_FILE = 'THIRD-PARTY-LICENSES.txt';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const TEXTS = path.join(HERE, 'licenses');

const LICENSE_NAME = /^(?:licen[cs]e|copying)(?:[-.][\w-]+)*$/i;
const NOTICE_NAME = /^(?:notice|copyright(?:notice)?)(?:[-.][\w-]+)*$/i;
const CODE = /\.(?:[cm]?[jt]s|json)$/i;
// Shorter than any real license (0BSD is about 600): a stub such as "MIT" is not a license text.
const MIN_TEXT = 200;

// Virtual modules (ids starting with \0): helpers of the tools listed above, or this project's own switches. A CommonJS
// wrapper id (\0/path/x.js?commonjs-module) belongs to a package whose real module is in the chunk as well.
const KNOWN_VIRTUAL = /^\0(?:vite\/|commonjsHelpers\.js$|checky-|.*\?commonjs-)/;

/** The package a bundled file belongs to, `null` for this project's own code. Throws for a file it cannot place. */
export function packageOf(id, repo = REPO) {
  if (id.startsWith('\0')) {
    if (KNOWN_VIRTUAL.test(id)) return null;
    throw new Error(`unknown virtual module ${JSON.stringify(id)}: add its origin to third-party-licenses.mjs`);
  }
  const file = id.replace(/[?#].*$/, '').split(path.sep).join('/');
  const at = file.lastIndexOf('/node_modules/');
  if (at === -1) {
    if (file.startsWith(`${repo.split(path.sep).join('/')}/`)) return null;
    throw new Error(`bundled file outside the repository and node_modules: ${file}`);
  }
  const root = at + '/node_modules/'.length;
  const name = file.slice(root).split('/').slice(0, file[root] === '@' ? 2 : 1).join('/');
  return { name, dir: file.slice(0, root) + name };
}

/** License and notice files of an installed package, '' when it has none. Pretendard keeps its license in dist/. */
function installedText(dir) {
  for (const sub of [dir, path.join(dir, 'dist')]) {
    if (!existsSync(sub)) continue;
    const names = readdirSync(sub).filter((n) => !CODE.test(n)).sort();
    const read = (re) => names.filter((n) => re.test(n)).map((n) => readFileSync(path.join(sub, n), 'utf8').trim());
    const license = read(LICENSE_NAME).join('\n\n');
    if (license.length >= MIN_TEXT) return [license, ...read(NOTICE_NAME)].join('\n\n');
  }
  return '';
}

/** The part of a build tool's license file from `start` up to `end`; throws when the file is laid out differently. */
function part(file, start, end) {
  const text = readFileSync(file, 'utf8');
  const from = text.search(start);
  const to = from === -1 ? -1 : text.slice(from).search(end);
  if (to === -1) throw new Error(`${file}: the expected license section is not there`);
  return text.slice(from, from + to).trim();
}

const versionOf = (dir) => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));

function toolEntries(modules) {
  const vite = path.join(modules, 'vite');
  const rollup = path.join(modules, 'rollup');
  const esbuild = path.join(modules, 'esbuild');
  const bundled = /^# Licenses of bundled dependencies/m;
  return [
    { name: 'vite', version: versionOf(vite).version, license: 'MIT', text: part(path.join(vite, 'LICENSE.md'), /^/, bundled) },
    // Vite carries this plugin inside its own file and does not say which version.
    { name: '@rollup/plugin-commonjs', version: `in vite ${versionOf(vite).version}`, license: 'MIT', text: part(path.join(vite, 'LICENSE.md'), /^## .*@rollup\/plugin-commonjs/m, /^-{5,}$/m) },
    { name: 'rollup', version: versionOf(rollup).version, license: 'MIT', text: part(path.join(rollup, 'LICENSE.md'), /^/, bundled) },
    { name: 'esbuild', version: versionOf(esbuild).version, license: 'MIT', text: installedText(esbuild) },
  ];
}

/**
 * Entries `{ name, version, license, text }` for the packages in `found` (dir -> name) plus what they carry pre-bundled.
 * Every problem is collected first, so one failed build names all of them.
 */
export function licenseEntries(found, sources, readText = (f) => readFileSync(path.join(TEXTS, f), 'utf8').trim()) {
  const entries = [];
  const problems = [];
  for (const [dir, name] of found) {
    const { version, license } = versionOf(dir);
    let text = installedText(dir);
    if (text === '') {
      const stored = sources.missing.find((m) => m.packages[name] !== undefined);
      if (stored === undefined) problems.push(`${name}@${version} ships no license text`);
      else if (stored.packages[name] !== version) problems.push(`${name}@${version}: the stored license text was checked for ${stored.packages[name]}`);
      else text = readText(stored.file);
    }
    entries.push({ name, version, license, text });
    const embedded = sources.embedded[name];
    if (embedded === undefined) continue;
    if (embedded.version !== version) problems.push(`${name}@${version}: its pre-bundled packages were listed for ${embedded.version}`);
    else for (const p of embedded.packages) entries.push({ name: p.name, version: p.version, license: p.license, inside: name, text: readText(p.file) });
  }
  if (problems.length > 0) throw new Error(`${LICENSE_FILE}: ${problems.join('; ')}. See frontend/scripts/licenses/sources.json.`);
  return entries;
}

/** The document: packages sorted by name; packages with the same text (Radix UI) share one copy of it. Sounds come last. */
export function renderLicenses(entries, sounds = []) {
  const groups = new Map();
  for (const e of [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const text = e.text.replace(/\r\n/g, '\n');
    const line = `${e.name} ${e.version} (${e.license ?? 'see below'})${e.inside === undefined ? '' : `, inside ${e.inside}`}`;
    groups.set(text, [...(groups.get(text) ?? []), line]);
  }
  const rule = '='.repeat(80);
  const head = 'Third-party software, fonts and sounds in Checky Poker\n\nChecky Poker includes the packages below. Each keeps its own license, reproduced in full.\n';
  const credits = sounds.map((s) => `"${s.title}" by ${s.author}\nFile: ${s.file}\nSource: ${s.source}\nLicense: ${s.license}, ${s.licenseUrl}\nChanges: ${s.changes}\n`);
  const sound = credits.length === 0 ? '' : `\n${rule}\nSound\n${rule}\n\n${credits.join('\n')}`;
  // The leading byte order mark makes a browser read UTF-8 (names, ©) even from a server that sends no charset.
  return `\uFEFF${head}${[...groups].map(([text, lines]) => `\n${rule}\n${lines.join('\n')}\n${rule}\n\n${text}\n`).join('')}${sound}`;
}

/** The two plugins: `main` for the page build (writes the file), `worker` for each Worker build (collects only). */
export function thirdPartyLicenses() {
  const sources = JSON.parse(readFileSync(path.join(TEXTS, 'sources.json'), 'utf8'));
  const found = new Map();
  const add = (id) => {
    const pkg = packageOf(id);
    if (pkg !== null) found.set(pkg.dir, pkg.name);
    return pkg;
  };
  const collect = (ctx, bundle) => {
    for (const out of Object.values(bundle)) {
      if (out.type !== 'chunk') continue;
      for (const [id, { renderedLength }] of Object.entries(out.modules)) {
        if (renderedLength === 0) continue; // tree-shaken away
        const pkg = add(id);
        if (pkg !== null && sources.embedded[pkg.name] === undefined && ctx.getModuleInfo(id)?.code?.includes('Bundled license information')) {
          throw new Error(`${LICENSE_FILE}: ${pkg.name} ships other packages pre-bundled; list them in frontend/scripts/licenses/sources.json`);
        }
      }
    }
  };
  return {
    worker: {
      name: 'checky-licenses-worker',
      generateBundle(_, bundle) {
        collect(this, bundle);
      },
    },
    main: {
      name: 'checky-licenses',
      apply: 'build',
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          collect(this, bundle);
          for (const file of this.getWatchFiles()) if (/\/node_modules\/.*\.css$/.test(file)) add(file);
          for (const out of Object.values(bundle)) {
            // Vite records an asset's source path relative to its root, frontend/.
            if (out.type === 'asset') for (const f of out.originalFileNames) if (f.includes('node_modules/')) add(path.resolve(HERE, '..', f));
          }
          const entries = [...licenseEntries(found, sources), ...toolEntries(path.join(REPO, 'node_modules'))];
          this.emitFile({ type: 'asset', fileName: LICENSE_FILE, source: renderLicenses(entries, sources.sounds) });
        },
      },
    },
  };
}
