// Story 5-1 AC-6 (ADR-0003, api.config.v1 e2e_hooks testSeed): a release build never deals a seeded deck. The chain,
// and where each link is tested:
//   1 config     getE2EHooks() is null unless VITE_E2E === 'true', whatever the page put in __CHECKY_E2E__   (here)
//   2 session    W.INIT.testSeed is sent only when getE2EHooks() gives one   (session/practice.test.ts › "passes VITE_E2E
//                testSeed through W.INIT only when the config hook provides one")
//   3 Worker     the shell ignores W.INIT.testSeed unless acceptTestSeed   (worker-egress.test.ts › "testSeed is
//                honoured only when the build accepts it (VITE_E2E)")
//   4 entry      worker.ts sets acceptTestSeed from flags.E2E (= VITE_E2E === 'true', config/flags.ts)   (here)
// Links 2 and 3 need session and Worker code side by side; host tests may not import session (code-structure §3).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getE2EHooks } from '@/config';
import workerSource from './worker.ts?raw';

afterEach(() => {
  vi.unstubAllEnvs();
  delete (window as unknown as Record<string, unknown>).__CHECKY_E2E__;
});

describe('AC-6 testSeed gate', () => {
  it('1: a release build (VITE_E2E unset or not "true") hands out no hooks, so no testSeed', () => {
    (window as unknown as Record<string, unknown>).__CHECKY_E2E__ = { testSeed: 'seeded-by-page', tap: {} };
    for (const value of ['false', '', 'TRUE', '1']) {
      vi.stubEnv('VITE_E2E', value);
      expect(getE2EHooks(), JSON.stringify(value)).toBeNull();
    }
    vi.stubEnv('VITE_E2E', 'true');
    expect(getE2EHooks()?.testSeed).toBe('seeded-by-page'); // the same page in an E2E build: the gate is the env
  });

  it('4: the Worker entry wires the shell gate to flags.E2E, and sets it nowhere else', () => {
    const code = workerSource.replace(/\/\/.*$/gm, '');
    expect(code).toMatch(/acceptTestSeed:\s*flags\.E2E\s*,/);
    expect(code.match(/acceptTestSeed/g)).toHaveLength(1);
    expect(code).toMatch(/import \{ flags \} from '@\/config';/);
  });
});
