// Diagnostics payload: browser = name + major version only, never the full UA; shape matches api.config.v1.
import { describe, expect, it } from 'vitest';
import { debugLog } from '@/config';
import { browserName, buildDiagnostics } from './diagnostics';

describe('browserName', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36', 'Chrome 141'],
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0', 'Edge 141'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox 133'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari 18'],
    ['curl/8.0', 'unknown'],
  ])('%s -> %s', (ua, expected) => {
    expect(browserName(ua)).toBe(expected);
  });
});

describe('buildDiagnostics', () => {
  it('has the contract shape with empty connection fields', () => {
    const d = buildDiagnostics('E-ENG-INVARIANT');
    // No connection on this copy, so TURN use is not known (not 'off').
    expect(d).toMatchObject({ v: 1, code: 'E-ENG-INVARIANT', stages: [], relaysOpen: 0, relaysTotal: 0, natHint: 'unknown', turn: 'unknown', appVersion: 'dev' });
    expect(d.browser.length).toBeLessThanOrEqual(40);
    expect(Array.isArray(d.recent)).toBe(true);
  });
});

// R-04 (AC-5, contract api.config.v1 diagnostics / never_included, D-B8).
describe('buildDiagnostics with connection facts (R-04)', () => {
  // api.config.v1 diagnostics.shape, in its order (turn sits after natHint, U-R1-7).
  const KEYS = ['v', 'code', 'stages', 'relaysOpen', 'relaysTotal', 'natHint', 'turn', 'online', 'browser', 'appVersion', 'recent'];
  const SECRETS = {
    code: 'K7M2Q9XRT4',
    display: 'K7M2Q-9XRT4',
    nick: 'Mina',
    rpk: 'rpk_9f8e7d6c5b4a3f2e1d0c9b',
    card: '"As"',
    chat: 'see you at 9',
    ip: '192.168.1.23',
    turnUser: '1730000000:planted-turn-user',
    turnCredential: 'planted-turn-credential-Zq8',
    turnUrl: 'turn.cloudflare.com:3478',
    reason: 'cap_reached',
  };

  it('copies only the contract fields — planted extras (IP, room code, nickname, rpk, a card, chat, TURN credentials, the /api/turn reason) never appear', () => {
    for (let i = 0; i < 30; i++) debugLog('E-NET-ICE-FAILED', { elapsedMs: i });
    const facts = {
      stages: [
        { stage: 'finding_room', ms: 1200.4, roomCode: SECRETS.code },
        { stage: 'connecting_host', ms: 15990.6, nickname: SECRETS.nick },
      ],
      diagnosis: {
        relaysOpen: 6,
        relaysTotal: 8,
        natHint: 'symmetric_suspected' as const,
        turn: 'on' as const,
        online: true,
        ip: SECRETS.ip,
        rpk: SECRETS.rpk,
        card: 'As',
        chat: SECRETS.chat,
        iceServers: [{ urls: [`turn:${SECRETS.turnUrl}?transport=udp`], username: SECRETS.turnUser, credential: SECRETS.turnCredential }],
        reason: SECRETS.reason,
      },
    };
    const d = buildDiagnostics('E-NET-ICE-FAILED', facts);
    expect(Object.keys(d)).toEqual(KEYS);
    expect(d).toMatchObject({ v: 1, code: 'E-NET-ICE-FAILED', relaysOpen: 6, relaysTotal: 8, natHint: 'symmetric_suspected', turn: 'on', online: true });
    expect(d.stages).toEqual([
      { stage: 'finding_room', ms: 1200 },
      { stage: 'connecting_host', ms: 15991 },
    ]);
    expect(d.recent.length).toBeLessThanOrEqual(20);
    expect(d.recent.every((e) => Object.keys(e).sort().join() === 'atMs,code')).toBe(true);
    const json = JSON.stringify(d);
    for (const s of Object.values(SECRETS)) expect(json).not.toContain(s);
    expect(json).not.toContain('elapsedMs'); // debug data never travels
  });

  it('the browser is a name and a major version only, at most 40 characters', () => {
    const d = buildDiagnostics('E-NET-ICE-FAILED', { stages: [], diagnosis: null });
    expect(d.browser.length).toBeLessThanOrEqual(40);
    expect(d.browser).not.toMatch(/Mozilla|AppleWebKit|\(/);
  });

  it('no diagnosis yet (diagnose() still running or failed): zero relays, unknown hint and TURN use, the page online flag', () => {
    const d = buildDiagnostics('E-NET-RELAY-UNREACHABLE', { stages: [{ stage: 'finding_room', ms: 10012 }], diagnosis: null });
    expect(d).toMatchObject({ relaysOpen: 0, relaysTotal: 0, natHint: 'unknown', turn: 'unknown', online: navigator.onLine });
  });

  // 'off' (STUN only: no credentials issued, cap reached, a TURN-off build) is an answer, not a missing one.
  it.each(['on', 'off'] as const)('diagnose() turn %s is copied as is', (turn) => {
    const d = buildDiagnostics('E-NET-ICE-FAILED', { stages: [], diagnosis: { relaysOpen: 8, relaysTotal: 8, natHint: 'stun_ok', turn, online: true } });
    expect(d.turn).toBe(turn);
  });
});
