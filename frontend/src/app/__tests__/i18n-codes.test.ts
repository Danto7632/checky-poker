// C11 i18n contract test (build-plan section 3, US43 AC5, D-A6): against config/contract-codes.json —
// every non-silent error (53) has err.<CODE> and every notice (13) has notice.<CODE>, in en and ja; ja and en have
// the same key set; no i18n key or source string names a code the contract does not define. Silent codes (14) are
// exempt. The ui-spec screen keys that alias an err/notice key must hold the same string.
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { ko } from '../i18n/ko';

interface Codes {
  errors: { id: string; surface: string }[];
  notices: { id: string }[];
}
// Read as data through Vite (the lead's JSON is the repository copy of the contract code lists).
const codes = Object.values(import.meta.glob('../../config/contract-codes.json', { eager: true, import: 'default' }))[0] as Codes;
const sources = {
  ...import.meta.glob(['../../**/*.{ts,tsx}', '!../../app/legacy/**', '!../../**/__tests__/**', '!../../**/*.test.{ts,tsx}'], { eager: true, query: '?raw', import: 'default' }),
  ...import.meta.glob(['../../../../packages/*/src/**/*.ts', '!../../../../packages/*/src/**/*.test.ts'], { eager: true, query: '?raw', import: 'default' }),
} as Record<string, string>;
const errorIds = new Set(codes.errors.map((e) => e.id));
const noticeIds = new Set(codes.notices.map((n) => n.id));
const required = codes.errors.filter((e) => e.surface !== 'silent');
const dicts = { en: en as Record<string, string>, ja: ja as Record<string, string> };

describe('C11 contract codes -> i18n', () => {
  it('covers 53 non-silent errors + 13 notices = 66, silent 14 exempt', () => {
    expect(required).toHaveLength(53);
    expect(codes.notices).toHaveLength(13);
    expect(codes.errors.length - required.length).toBe(14);
  });

  it.each(['en', 'ja'] as const)('%s has err.<CODE> for every non-silent error and notice.<CODE> for every notice', (lang) => {
    const d = dicts[lang];
    const missing = [
      ...required.map((e) => `err.${e.id}`),
      ...codes.notices.map((n) => `notice.${n.id}`),
    ].filter((k) => typeof d[k] !== 'string' || d[k]!.trim() === '');
    expect(missing).toEqual([]);
  });

  it('ja and en have exactly the same keys', () => {
    const enKeys = Object.keys(en).sort();
    const jaKeys = Object.keys(ja).sort();
    expect(jaKeys.filter((k) => !enKeys.includes(k))).toEqual([]);
    expect(enKeys.filter((k) => !jaKeys.includes(k))).toEqual([]);
  });

  it('no err./notice. key names an undefined code', () => {
    for (const d of Object.values(dicts)) {
      for (const key of Object.keys(d)) {
        const err = /^err\.(E-[A-Z-]+?)(?:\.|$)/.exec(key);
        if (err) expect(errorIds.has(err[1]!), key).toBe(true);
        const notice = /^notice\.(N-[A-Z-]+?)(?:\.|$)/.exec(key);
        if (notice) expect(noticeIds.has(notice[1]!), key).toBe(true);
      }
    }
  });

  it('every E-/N- code string in app and package sources is a contract code (legacy and tests excluded)', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const unknown: string[] = [];
    for (const [f, src] of Object.entries(sources)) {
      // A token followed by "-" or "*" is a prefix ('E-NET-', E-JOIN-*), not a code.
      for (const m of src.matchAll(/\bE-[A-Z][A-Z-]*[A-Z]\b(?![-*])/g)) if (!errorIds.has(m[0])) unknown.push(`${f}: ${m[0]}`);
      for (const m of src.matchAll(/\bN-[A-Z][A-Z-]*[A-Z]\b(?![-*])/g)) if (!noticeIds.has(m[0])) unknown.push(`${f}: ${m[0]}`);
    }
    expect(unknown).toEqual([]);
  });

  it('screen alias keys hold the same string as their canonical err./notice. key (design-handoff section 5)', () => {
    const aliases: [string, string][] = [
      ['err.E-ACT-NOT-YOUR-TURN', 'act.err.notYourTurn'],
      ['err.E-ACT-ILLEGAL', 'act.err.illegal'],
      ['err.E-ACT-AMOUNT', 'sizer.err.min'],
      ['err.E-GATE-UNDERAGE', 'gate.minor.title'],
      ['err.E-PROFILE-NICK-INVALID', 'profile.hint'],
      ['err.E-STO-UNAVAILABLE', 'storage.unavailable'],
      ['err.E-UI-NOT-FOUND', 'notFound.title'],
      ['err.E-UI-BOOT', 'boot.title'],
      ['err.E-WORKER-CRASH', 'practice.crash.title'],
      ['err.E-ENG-INVARIANT', 'invariant.title'],
      ['err.E-LLM-CAP', 'notice.N-LLM-CAP'],
      ['notice.N-REFILL-HINT', 'refill.title'],
      // Friend room screens (story 2-3).
      ['err.E-JOIN-CODE-FORMAT', 'home.code.err.chars'],
      ['err.E-ROOM-START-MIN-PLAYERS', 'invite.start.disabled'],
      ['err.E-UI-CLIPBOARD', 'invite.clipboardFail'],
      ['err.E-NET-RELAY-REGISTER', 'fail.relay.title'],
      ['err.E-NET-RELAY-UNREACHABLE', 'fail.relay.title'],
      ['err.E-NET-HOST-NOT-FOUND', 'fail.room.title'],
      ['err.E-NET-ICE-FAILED', 'fail.direct.title'],
      ['err.E-NET-SEAT-TIMEOUT', 'fail.seat.title'],
      ['err.E-NET-HOST-LOST', 'hostLost.title'],
      ['err.E-NET-HOST-GONE', 'closed.title.host_lost'],
      ['err.E-NET-OFFLINE', 'table.offline'],
      ['err.E-CHAT-RATE', 'chat.err.rate'],
      ['err.E-CHAT-TOO-LONG', 'chat.err.long'],
      ['err.E-CHAT-BLOCKED', 'chat.err.blocked'],
      ['err.E-ROOM-SEATS-FULL', 'err.seatsFull'],
      ['notice.N-KICKED', 'err.E-JOIN-KICKED'],
      ['notice.N-OTHER-TAB', 'err.E-JOIN-OTHER-TAB'],
      ['notice.N-PAUSED', 'table.paused'],
      ['table.waitingHost', 'invite.waitingHost'],
      // LLM table screens (story 3-3): K-01 result lines, K-02, T-04 and A-02 (exceptions.md 2.8).
      ['err.E-LLM-AUTH', 'keys.err.auth'],
      ['err.E-LLM-FORBIDDEN', 'keys.err.forbidden'],
      ['err.E-LLM-RATE', 'keys.err.rate'],
      ['err.E-LLM-SERVER', 'keys.err.server'],
      ['err.E-LLM-NETWORK', 'keys.err.network'],
      ['err.E-LLM-TIMEOUT', 'keys.err.timeout'],
      ['err.E-KEY-STORAGE', 'keys.err.storage'],
      ['err.E-LLM-LOCAL-BLOCKED', 'local.err'],
      ['err.E-LLM-NO-KEY', 'addSeat.ai.noKey'],
      ['err.E-PROJ-ARENA-DENIED', 'arena.denied'],
      // History, share, your data (story 4-3) — the other ui-spec aliases (linkErr.*.title, coach.filtered/mostly,
      // share.long, storage.quota/blocked, data.import.err.*) are drawn from their canonical err.<CODE> key directly.
      ['err.E-STO-WIPE-FAILED', 'wipe.err'],
    ];
    const all: Record<string, string>[] = [...Object.values(dicts), ko];
    for (const d of all) for (const [canonical, alias] of aliases) expect(d[alias], alias).toBe(d[canonical]);
  });
});

// ko (the operator's local builds only). Its type already requires every key; this checks what the type cannot see.
describe('ko dictionary', () => {
  const slots = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
  const pairs = Object.entries(ko)
    .filter(([key]) => key !== 'lang.name.ko')
    .map(([key, value]) => [key, value, dicts.en[key]!] as const);

  it('every string is there and has the same {slots} as the English one', () => {
    expect(pairs.length).toBeGreaterThan(600);
    expect(pairs.filter(([, value]) => value.trim() === '').map(([key]) => key)).toEqual([]);
    expect(pairs.filter(([, value, english]) => slots(value).join() !== slots(english).join()).map(([key]) => key)).toEqual([]);
  });

  it('lists keep their shape: six bot names, the same number of tips', () => {
    expect(ko['bot.houseNames'].split('|')).toHaveLength(6);
    for (const key of ['fail.relay.tips', 'fail.room.tips', 'fail.direct.tips', 'fail.seat.tips'] as const) expect(ko[key].split(' · '), key).toHaveLength(en[key].split(' · ').length);
  });
});
