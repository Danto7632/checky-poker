// Story 5-3 AC-9, AC-15 and legal_rules ① (ADR-0013, routes.v1): _redirects rewrites exactly the app routes other than
// /app (which Pages serves from app.html itself) to the shell; the static pages — the legal ones included — are HTML
// files that Pages serves without the extension, so they are never in _redirects; 404.html exists, is noindex and has
// no script; every app route the router knows is in the list (vite dev/preview use the same set, vite.config.ts).
import { describe, expect, it } from 'vitest';
import { readRepoFile, repoFileExists } from '../testing/node-fs';
import { NOT_FOUND_FILE, STATIC_PAGES } from '../landing/pages';

const APP_ROUTES = ['/app', '/host', '/join', '/practice', '/arena', '/replay', '/history', '/settings', '/help/connect'];
const redirects = readRepoFile('frontend/public/_redirects')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l !== '' && !l.startsWith('#'))
  .map((l) => l.split(/\s+/));

describe('_redirects (routes.v1 app_routes)', () => {
  it('= every app route but /app, each "-> /app 200"; no static page, no legal path', () => {
    expect(redirects.map((r) => r[0]).sort()).toEqual(APP_ROUTES.filter((p) => p !== '/app').sort());
    expect(redirects.every((r) => r[1] === '/app' && r[2] === '200')).toBe(true);
    for (const page of STATIC_PAGES) expect(redirects.some((r) => r[0] === page.path)).toBe(false);
  });

  it('vite.config.ts serves the same app routes in dev / preview (its APP_ROUTES set)', () => {
    const config = readRepoFile('frontend/vite.config.ts');
    const set = /const APP_ROUTES = new Set\(\[([\s\S]*?)\]\)/.exec(config)?.[1] ?? '';
    expect([...set.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()).toEqual([...APP_ROUTES].sort());
  });

  it('every router path is an app route (app/routes.tsx)', () => {
    const routes = readRepoFile('frontend/src/app/routes.tsx');
    const paths = [...routes.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]!).filter((p) => p !== '*');
    for (const p of paths) expect(APP_ROUTES, p).toContain(p);
  });
});

describe('static page files', () => {
  it('each static page has its entry file; 404.html is there for every unknown path', () => {
    for (const page of STATIC_PAGES) expect(repoFileExists(`frontend/${page.file}`), page.file).toBe(true);
    expect(repoFileExists(`frontend/${NOT_FOUND_FILE}`)).toBe(true);
    expect(repoFileExists('frontend/ko/index.html')).toBe(false); // D31: no /ko/ page (static_pages_removed)
  });

  // Crawling stays open for every crawler but Korea's two search engines: the pre-launch noindex is the X-Robots-Tag
  // line in _headers (ADR-0013, D-53-1), which a crawler kept out here could never read. Naver (Yeti) and Daum (Daumoa)
  // get Disallow because there is no Korean SEO at all (D31, lead R4-L15). The file is public, so it carries no
  // process notes (lead R4-L14) — the reasons live here.
  it('robots.txt: Yeti and Daumoa disallowed, everyone else allowed, the sitemap named, no comment', () => {
    const robots = readRepoFile('frontend/public/robots.txt');
    const groups = robots
      .split(/\n\s*\n/)
      .map((g) => g.trim().split('\n'))
      .filter((g) => g[0]!.startsWith('User-agent:'));
    expect(groups).toEqual([
      ['User-agent: Yeti', 'Disallow: /'],
      ['User-agent: Daumoa', 'Disallow: /'],
      ['User-agent: *', 'Allow: /'],
    ]);
    expect(robots).toMatch(/^Sitemap: https:\/\/checkypoker\.pages\.dev\/sitemap\.xml$/m);
    expect(robots).not.toContain('#');
    expect(repoFileExists('frontend/public/sitemap.xml')).toBe(false); // built by vite.config.ts, never a fixed file
  });
});
