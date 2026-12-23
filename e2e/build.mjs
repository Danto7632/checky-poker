// Builds two copies of the app from the current sources, never touching frontend/dist:
//   node_modules/.artifacts/release  the release build (served WITH its _headers, so the real CSP applies)
//   node_modules/.artifacts/e2e      the VITE_E2E=true build (hooks: local relay, frame tap, mock LLM, seed)
// They live under node_modules so git and the root `eslint .` both ignore them.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const here = import.meta.dirname;
const frontend = path.resolve(here, '../frontend');
for (const [name, env] of [['release', {}], ['e2e', { VITE_E2E: 'true' }]]) {
  const outDir = path.join(here, 'node_modules/.artifacts', name);
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: frontend,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  console.log(`built ${name}`);
}
