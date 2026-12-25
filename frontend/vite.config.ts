// Vite build for Checky Poker (Andrew).
//
// HTML entry points (ADR-0013 B, routes.v1 static_pages): `app.html` is the app shell that Cloudflare Pages serves for
// every app route via `_redirects` (added with 2-3) — the dev and preview servers do the same rewrite in-process, so
// `/practice` works locally exactly like it will on Pages. The static pages — the landing (`index.html`, `ja/index.html`),
// the legal pages (`legal/*.html`, `ja/legal/*.html`) and `404.html` — are stubs that checky-static-pages replaces
// with the documents app/landing/pages.ts generates from the copy tables (dev and build alike), and the build adds
// sitemap.xml. appType 'mpa': `/legal/terms` resolves to legal/terms.html in `vite` and `vite preview` the way Pages
// serves HTML files without the extension, and an unknown path is a 404 there too instead of the SPA fallback.
// The operator contact and the legal pages' publication date (lead, config/operator.ts OPERATOR_CONTACT and
// LEGAL_PUBLISHED — lead R4-L13) and the relay hosts (net/relays.ts) are read here at build time and handed to the
// generator, so a value change there changes the pages in the same build (kickoff L3, design-pre §1.2.1). The app
// screens read the same OPERATOR_CONTACT through @/config; nothing is injected with `define`.
//
// The build also stamps the git sha into `import.meta.env.VITE_APP_VERSION`; config/app-version.ts (lead) turns it
// into APP_VERSION for records, exports and diagnostics. Without git (tarball builds) nothing is set and the app
// reports 'dev'.
//
// The build writes THIRD-PARTY-LICENSES.txt (license texts of everything third-party in the bundle) and fails when one is
// missing: scripts/third-party-licenses.mjs.
//
// Release defaults (`vite build` only — every release, preview and E2E build; never the dev server or the tests):
// VITE_FEATURE_LOCAL_LLM is 'false' unless the environment or an .env file sets it (lead R2-L9 — the local model stays
// off until its manual Ollama check passes; flags.ts keeps its code default). It is set here and not in an
// .env.production because .gitignore keeps every .env.* but .env.example out of the repository, so such a file would
// never reach a clean checkout. public/_headers has no loopback connect-src to match, and scan-dist S10 fails a build
// whose Local card and CSP disagree. Turning it back on: VITE_FEATURE_LOCAL_LLM=true for the build (or flip
// RELEASE_DEFAULTS) plus the three loopback sources back in _headers and app/__tests__/csp.contract.test.ts.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Connect, type HtmlTagDescriptor, type Plugin } from 'vite';
import { NOT_FOUND_FILE, renderEntry, sitemapXml, STATIC_PAGES, type PageFacts } from './src/app/landing/pages';
import { LEGAL_PUBLISHED, OPERATOR_CONTACT } from './src/config/operator';
import { relayOrigins } from './src/net/relays';
import { thirdPartyLicenses } from './scripts/third-party-licenses.mjs';

// routes.v1 app_routes (api-contracts section 1). Keep in sync with app/routes.tsx when a story adds a route.
const APP_ROUTES = new Set([
  '/app',
  '/host',
  '/join',
  '/practice',
  '/arena',
  '/replay',
  '/history',
  '/settings',
  '/help/connect',
]);

function gitSha(): string | null {
  try {
    const sha = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return /^[0-9a-f]{7}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Serves app.html for app routes in `vite` and `vite preview` (Pages does this with _redirects). */
function appShellRewrite(): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    if (req.url !== undefined) {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
      if (APP_ROUTES.has(pathname)) req.url = `/app.html${url.search}`;
    }
    next();
  };
  return {
    name: 'checky-app-shell-rewrite',
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

/**
 * With ko off, useT.tsx's `import('./ko')` resolves to an empty dictionary, so a default build has no ko chunk and no
 * Hangul (ADR-0012, US44 AC1, scan-dist S4). The house bots' Korean sentence (packages/analysis reason-ko.ts) goes the
 * same way; bots think in Workers, so the Worker build needs this plugin too. Still needed although flags.ts now reads import.meta.env.VITE_* directly:
 * the minifier does fold `flags.FEATURE_KO` to false, but only after Rollup has already emitted a chunk for the
 * dynamic import (measured 2026-11-01, Vite 6.4: without this plugin a default build ships ko-*.js with Hangul).
 * ponytail: build-time resolve switch for one import; re-measure on a Vite/Rollup major upgrade and drop it if a
 * FEATURE_KO-off build shows no ko-*.js without it.
 */
function koSwitch(mode: string): Plugin {
  const enabled = loadEnv(mode, __dirname, 'VITE_').VITE_FEATURE_KO === 'true';
  const OFF = '\0checky-i18n-off';
  const BOTS_OFF = '\0checky-bot-reason-off';
  const from = (file: RegExp, importer: string | undefined) => importer !== undefined && file.test(importer);
  return {
    name: 'checky-ko-switch',
    enforce: 'pre',
    resolveId(source, importer) {
      if (enabled) return null;
      if (source === './ko' && from(/[\\/]app[\\/]i18n[\\/]useT\.tsx$/, importer)) return OFF;
      if (source === './reason-ko' && from(/[\\/]bot[\\/]rule-bot\.ts$/, importer)) return BOTS_OFF;
      return null;
    },
    load(id) {
      return id === OFF ? 'export const ko = {};' : id === BOTS_OFF ? 'export const reasonKo = null;' : null;
    },
  };
}

/** The facts the static pages need, read from the files that own them (see the header). */
function pageFacts(mode: string): PageFacts {
  const env = loadEnv(mode, __dirname, 'VITE_');
  const has = (file: string) => existsSync(path.resolve(__dirname, 'public', file));
  const ink = /--ink-950:\s*(#[0-9A-Fa-f]{6})\b/.exec(readFileSync(path.resolve(__dirname, 'src/styles/tokens.css'), 'utf8'));
  if (ink === null) throw new Error('vite.config: --ink-950 not found in src/styles/tokens.css');
  return {
    contact: { handle: OPERATOR_CONTACT.handle, email: OPERATOR_CONTACT.email },
    relayHosts: relayOrigins().map((o) => new URL(o).hostname),
    // The same defaults as config/flags.ts: on unless the environment says 'false'.
    arena: env.VITE_FEATURE_ARENA !== 'false',
    demo: env.VITE_FEATURE_LANDING_DEMO !== 'false',
    images: {
      poster: { en: has('demo/poster-en.webp'), ja: has('demo/poster-ja.webp') },
      u3: { en: has('landing/u3-en.webp'), ja: has('landing/u3-ja.webp') },
    },
    // The "Last updated" line (design-pre §1.0): null until the lead publishes the terms and the notice (no invented date).
    updated: LEGAL_PUBLISHED,
    themeColor: ink[1]!,
  };
}

// The Latin display face the en pages' h1 uses (tokens.md 3.2: same-origin woff2 + preload, never a data: URI).
const DISPLAY_FONT = /(^|\/)bricolage-grotesque-latin-standard-normal-[\w-]+\.woff2$/;

/**
 * Static pages (see the header): `pre` swaps each marked stub for its generated document before Vite reads its
 * <link>/<script> tags, so the stylesheet and the demo entry are bundled as usual; `post` (build only, the emitted file
 * names exist then) preloads the display font on the en pages whose h1 is set in it; generateBundle adds sitemap.xml.
 */
function staticPages(mode: string): Plugin[] {
  const fileOf = (filename: string) => path.relative(__dirname, filename).split(path.sep).join('/');
  return [
    {
      name: 'checky-static-pages',
      transformIndexHtml: {
        order: 'pre',
        handler: (html, ctx) => renderEntry(fileOf(ctx.filename), html, pageFacts(mode)) ?? html,
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() });
      },
    },
    {
      name: 'checky-static-pages-font-preload',
      transformIndexHtml: {
        order: 'post',
        handler: (_html, ctx): HtmlTagDescriptor[] | undefined => {
          const page = STATIC_PAGES.find((p) => p.file === fileOf(ctx.filename));
          if (ctx.bundle === undefined || page === undefined || page.lang !== 'en') return undefined;
          const font = Object.keys(ctx.bundle).find((name) => DISPLAY_FONT.test(name));
          if (font === undefined) throw new Error('vite.config: the Bricolage Grotesque latin woff2 is not in the bundle');
          return [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${font}`, crossorigin: true }, injectTo: 'head' }];
        },
      },
    },
  ];
}

const sha = gitSha();
const licenses = thirdPartyLicenses();

/** Build-time defaults for flags the environment leaves unset (see the header). */
const RELEASE_DEFAULTS: Record<string, string> = { VITE_FEATURE_LOCAL_LLM: 'false' };

/** `define` entries for the release defaults the environment and the .env files do not set. */
function releaseDefaults(command: string, mode: string): Record<string, string> {
  if (command !== 'build') return {};
  const env = loadEnv(mode, __dirname, 'VITE_');
  return Object.fromEntries(Object.entries(RELEASE_DEFAULTS).filter(([k]) => env[k] === undefined).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)]));
}

export default defineConfig(({ command, mode }) => ({
  plugins: [
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    appShellRewrite(),
    koSwitch(mode),
    ...staticPages(mode),
    licenses.main,
  ],
  // A Worker is bundled by a build of its own, which the plugins above do not see.
  worker: { plugins: () => [koSwitch(mode), licenses.worker] },
  appType: 'mpa',
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },
  define: {
    ...(sha === null ? {} : { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(sha) }),
    ...releaseDefaults(command, mode),
  },
  build: {
    // Fonts are never inlined as data: URIs, however small (Vite inlines assets under 4 KiB by default, which caught the
    // smallest Pretendard subsets): CSP font-src 'self' refuses data: fonts, so those glyph ranges silently fell back
    // to a system face (tokens.md 3.2, M53-02). scan-dist S12 fails a build that has one. Other small assets keep the
    // default.
    assetsInlineLimit: (file) => (/\.(?:woff2?|ttf|otf)$/i.test(file) ? false : undefined),
    rollupOptions: {
      input: {
        app: path.resolve(__dirname, 'app.html'),
        // One entry per static page (keys = their dist paths without .html) plus the 404 (ADR-0013 B).
        ...Object.fromEntries([...STATIC_PAGES.map((p) => p.file), NOT_FOUND_FILE].map((file) => [file.replace(/\.html$/, ''), path.resolve(__dirname, file)])),
      },
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
}));
