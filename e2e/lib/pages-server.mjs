// MS-R4 run 1 harness: a loopback static server that serves a built dist/ the way Cloudflare Pages is documented to,
// so the release build can be opened WITH its own security headers (vite preview applies neither _headers nor
// _redirects). It is an approximation for measurement only, not a Pages emulator:
//   - _headers: every block whose pattern matches (`/*`, `/assets/*` = prefix splat, else exact) adds its headers
//   - _redirects: `<from> <to> 200` = rewrite (address bar keeps the path); other codes are not used by this dist
//   - clean URLs: `/x/` -> x/index.html, `/x` -> x.html, `/x.html` -> 308 /x, `/x` with x/index.html -> 308 /x/
//   - anything else: status 404 with the body of 404.html (Pages behaviour when 404.html exists)
// ponytail: no wildcard placeholders, no `!Header` removal, no redirect status codes other than 200 - this dist uses
// none of them; switch to `wrangler pages dev` (lead machine, manual step in frontend.md 30.6) when they appear.
// Usage: node pages-server.mjs <distDir> <port> [--no-headers]   (--no-headers: the E2E build needs ws://127.0.0.1, which the CSP refuses)
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, appendFileSync } from 'node:fs';
import path from 'node:path';

const [distArg, portArg, flag] = process.argv.slice(2);
const dist = path.resolve(distArg);
const logFile = null;
const port = Number(portArg);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
};

function parseHeaders(text) {
  const rules = [];
  let cur = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { pattern: line.trim(), headers: [] }; rules.push(cur); continue; }
    const i = line.indexOf(':');
    if (cur && i > 0) cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return rules;
}
const matches = (pattern, p) => (pattern.endsWith('/*') ? p.startsWith(pattern.slice(0, -1)) : pattern === p);
const HEADERS = flag !== '--no-headers' && existsSync(path.join(dist, '_headers')) ? parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8')) : [];
const REWRITES = new Map();
if (existsSync(path.join(dist, '_redirects'))) {
  for (const line of readFileSync(path.join(dist, '_redirects'), 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const [from, to, code] = t.split(/\s+/);
    if (code === '200') REWRITES.set(from, to);
  }
}
const isFile = (f) => existsSync(f) && statSync(f).isFile();
const log = (s) => { if (logFile) appendFileSync(logFile, `${new Date().toISOString()} ${s}\n`); };

function resolve(urlPath) {
  const p = REWRITES.get(urlPath) ?? urlPath;
  const abs = path.join(dist, decodeURIComponent(p));
  if (!abs.startsWith(path.resolve(dist))) return { status: 404 };
  if (p.endsWith('/')) return isFile(path.join(abs, 'index.html')) ? { status: 200, file: path.join(abs, 'index.html') } : { status: 404 };
  if (p.endsWith('.html')) return isFile(abs) ? { status: 308, location: p.slice(0, -5) } : { status: 404 };
  if (isFile(abs)) return { status: 200, file: abs };
  if (isFile(`${abs}.html`)) return { status: 200, file: `${abs}.html` };
  if (isFile(path.join(abs, 'index.html'))) return { status: 308, location: `${p}/` };
  return { status: 404 };
}

createServer((req, res) => {
  const urlPath = new URL(req.url, 'http://x').pathname;
  let r = resolve(urlPath);
  if (req.method !== 'GET' && req.method !== 'HEAD') r = { status: 404 };
  for (const rule of HEADERS) if (matches(rule.pattern, urlPath)) for (const [k, v] of rule.headers) res.setHeader(k, v);
  let body = null;
  if (r.status === 308) res.setHeader('Location', r.location);
  else if (r.status === 404) {
    const nf = path.join(dist, '404.html');
    if (isFile(nf)) { body = readFileSync(nf); res.setHeader('Content-Type', TYPES['.html']); }
  } else { body = readFileSync(r.file); res.setHeader('Content-Type', TYPES[path.extname(r.file)] ?? 'application/octet-stream'); }
  res.statusCode = r.status;
  log(`${req.method} ${req.url} ${r.status}`);
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(port, '127.0.0.1', () => console.log(`pages-server ${dist} on 127.0.0.1:${port}`));
