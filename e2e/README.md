# Checky Poker E2E

Real Chromium (headless) against two local builds. Everything stays on 127.0.0.1: DNS is blocked in the browser, signalling uses a loopback relay, and LLM calls are answered inside the browser.

```sh
cd e2e && npm ci && npx playwright install chromium && npm test
```

- `npm test`: 33 functional tests, about 3.5 min on an M3 Pro (3 workers).
- `npm run latency`: 7 measurements, about 6 min, one worker. Run it with nothing else going on; numbers go to `test-results/latency/*.json`.
- One test: `npx playwright test --project=room -g TC-ROOM-1` (projects: `release`, `room`, `latency`). Run `npm run build` first if the app changed.

The builds go to `node_modules/.artifacts/`, never to `frontend/dist`. Ports 4821, 4831 and 7447 must be free. What each test covers: `.agent-team/11-qa/test-cases.md`.
