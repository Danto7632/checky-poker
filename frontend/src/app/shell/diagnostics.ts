// Diagnostics copy payload (api.config.v1 diagnostics, M3A-23) — the one builder for every "Copy diagnostics":
// E-ENG-INVARIANT (practice and friend host; no connection fields) and R-04 connection failure (2-3), which passes the
// step timings the screen saw and session diagnose()'s numbers.
// Never included: IP, room code, nickname, rpk, keys, cards, chat. The builder copies named fields only — the debug
// log's codes and timestamps (never its data), the stage names and durations, the four diagnose() numbers — so a
// richer object handed in cannot leak through (diagnostics.test.ts plants such fields).
import { APP_VERSION, getDebugLog, type DebugCode, type ErrorCode } from '@/config';

export interface Diagnostics {
  v: 1;
  code: ErrorCode | null;
  stages: { stage: string; ms: number }[];
  relaysOpen: number;
  relaysTotal: number;
  natHint: 'stun_ok' | 'symmetric_suspected' | 'no_srflx' | 'unknown';
  online: boolean;
  browser: string;
  appVersion: string;
  recent: { code: DebugCode; atMs: number }[];
}

const RECENT_MAX = 20;
// Order matters: Edge and Opera user agents also contain "Chrome", Chrome's contains "Safari".
const BROWSERS: [RegExp, string][] = [
  [/Edg\/(\d+)/, 'Edge'],
  [/OPR\/(\d+)/, 'Opera'],
  [/Firefox\/(\d+)/, 'Firefox'],
  [/Chrome\/(\d+)/, 'Chrome'],
  [/Version\/(\d+)[\d.]* .*Safari\//, 'Safari'],
];

/** Browser name + major version only ("Chrome 141"); never the full user agent. */
export function browserName(userAgent: string): string {
  for (const [re, name] of BROWSERS) {
    const m = re.exec(userAgent);
    if (m?.[1] !== undefined) return `${name} ${m[1]}`;
  }
  return 'unknown';
}

/** What a connection failure adds (R-04): the time spent in each step it saw, and diagnose()'s result if it came. */
export interface ConnectionFacts {
  stages: readonly { stage: string; ms: number }[];
  diagnosis: Pick<Diagnostics, 'relaysOpen' | 'relaysTotal' | 'natHint' | 'online'> | null;
}

export function buildDiagnostics(code: ErrorCode | null, facts: ConnectionFacts | null = null): Diagnostics {
  const d = facts?.diagnosis ?? null;
  return {
    v: 1,
    code,
    stages: (facts?.stages ?? []).map(({ stage, ms }) => ({ stage, ms: Math.round(ms) })),
    relaysOpen: d?.relaysOpen ?? 0,
    relaysTotal: d?.relaysTotal ?? 0,
    natHint: d?.natHint ?? 'unknown',
    online: d?.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine),
    browser: typeof navigator === 'undefined' ? 'unknown' : browserName(navigator.userAgent),
    appVersion: APP_VERSION,
    recent: getDebugLog()
      .slice(-RECENT_MAX)
      .map((e) => ({ code: e.code, atMs: Math.round(e.atMs) })),
  };
}
