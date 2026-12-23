import { defineConfig } from '@playwright/test';

const A = 'node_modules/.artifacts';
export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    channel: 'chromium', // full Chromium in new headless mode (WebRTC, downloads)
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    screenshot: 'only-on-failure',
    actionTimeout: 20_000,
    launchOptions: {
      // Nothing but loopback can be resolved: no relay, STUN, LLM provider or analytics host is reachable.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost', '--disable-features=WebRtcHideLocalIpsWithMdns'],
    },
  },
  webServer: [
    { command: `node lib/pages-server.mjs ${A}/release 4831`, url: 'http://127.0.0.1:4831/', reuseExistingServer: false },
    { command: `node lib/pages-server.mjs ${A}/e2e 4821 --no-headers`, url: 'http://127.0.0.1:4821/', reuseExistingServer: false },
    { command: 'node lib/relay.mjs 7447', port: 7447, reuseExistingServer: false },
  ],
  projects: [
    { name: 'release', testMatch: 'release/*.spec.mjs' },
    { name: 'room', testMatch: 'room/*.spec.mjs' },
    { name: 'latency', testMatch: 'latency/*.spec.mjs', fullyParallel: false },
  ],
});
