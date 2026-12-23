// Story 5-3 AC-18 (LG-01 terms), AC-19 (LG-02 privacy notice) and X-01 404, as the build generates them. The copy is
// Jonnathan's table (w5-r4-design-pre §1.1-§1.2) in landing/legal-copy.ts; this file checks the table's shape, the
// pages' structure and anchors, the null rules for the operator contact and the date (kickoff L3), and the facts the
// notice states against the code that makes them true (design-pre §1.2.2 — relays, STUN, providers, storage names).
// R4 closing round: the storage table's scroll box is a focusable, named region (lead R4-L12, WCAG 2.1.1), and the
// three sentences w5-r4-design-pre §10.3 / §10.4 extended say what the code does (room code, earlier thoughts, a
// restored tab).
import { describe, expect, it } from 'vitest';
import { PROVIDER_HOSTS } from '@/ai';
import { relayOrigins } from '@/session';
import { en } from '../../i18n/en';
import { ja } from '../../i18n/ja';
import { readRepoFile, repoFileExists } from '../../testing/node-fs';
import { legalEn, legalJa } from '../legal-copy';
import { NOT_FOUND_FILE, relayList, renderEntry } from '../pages';
import { built, factsFor, text } from './facts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('legal copy table (C11-style symmetry)', () => {
  it('en and ja have the same keys and the same placeholders in every value', () => {
    expect(Object.keys(legalJa).sort()).toEqual(Object.keys(legalEn).sort());
    for (const [k, v] of Object.entries(legalEn)) expect(placeholders(legalJa[k as keyof typeof legalEn]), k).toEqual(placeholders(v));
    expect(Object.keys(legalEn).filter((k) => k.startsWith('terms.') && !k.startsWith('terms.seo'))).toHaveLength(25);
    expect(Object.keys(legalEn).filter((k) => k.startsWith('privacy.') && !k.startsWith('privacy.seo'))).toHaveLength(53);
  });

  it('no Hangul (the one Korean sentence is the gate notice — D31 P4) and no governing-law clause (D31 O11)', () => {
    const all = [...Object.values(legalEn), ...Object.values(legalJa)].join('\n');
    expect(all).not.toMatch(/[가-힣]/);
    expect(all).not.toMatch(/governing law|jurisdiction|arbitration|準拠法|管轄|仲裁/i);
  });
});

describe.each([
  ['en', 'legal/terms.html', legalEn, en],
  ['ja', 'ja/legal/terms.html', legalJa, ja],
] as const)('LG-01 terms (%s)', (lang, file, L, dict) => {
  const { doc } = built(file);

  it('h1, intro and the ten sections in order, each with its anchor id', () => {
    expect(doc.documentElement.lang).toBe(lang);
    expect(doc.querySelector('h1')?.textContent).toBe(L['terms.title']);
    expect([...doc.querySelectorAll('main section')].map((s) => s.id)).toEqual(['what', 'age', 'region', 'chips', 'conduct', 'ai', 'host', 'warranty', 'source', 'changes']);
    expect(doc.querySelector('main > p')?.textContent).toBe(L['terms.intro']);
  });

  it('region (D31 list in full), age of majority, and the chip section opening with the G-01 chip sentence', () => {
    expect([...doc.querySelectorAll('#region p')].map((p) => p.textContent)).toEqual([L['terms.region.official'], L['terms.region.notOffered'], L['terms.region.elsewhere']]);
    expect(doc.querySelector('#age p')?.textContent).toBe(L['terms.age.body']);
    expect([...doc.querySelectorAll('#chips p')].map((p) => p.textContent)).toEqual([dict['gate.item.chips'], L['terms.chips.body']]);
  });

  it('open source: the third-party sentence links to the license texts the build writes', () => {
    const p = [...doc.querySelectorAll('#source p')].at(-1)!;
    expect(p.textContent).toBe(L['terms.source.thirdParty'].replace('{licenses}', dict['legal.link.licenses']));
    expect(p.querySelector('a')?.getAttribute('href')).toBe('/THIRD-PARTY-LICENSES.txt');
  });

  it('no "Last updated" without a date, and no contact section while OPERATOR_CONTACT is all null (kickoff L3)', () => {
    expect(doc.querySelector('[data-testid="LG-01.updated"]')).toBeNull();
    expect(doc.querySelector('#contact')).toBeNull();
    expect(doc.querySelectorAll('a[href^="mailto:"]')).toHaveLength(0);
  });

  it('with a handle only: the operator line, no email line; with both: both, the email as a mailto link', () => {
    const handleOnly = built(file, factsFor({ contact: { handle: 'checky-op', email: null } })).doc;
    expect(handleOnly.querySelector('#contact h2')?.textContent).toBe(L['legal.contact.title']);
    expect(handleOnly.querySelector('#contact p')?.textContent).toBe(L['legal.operator'].replace('{handle}', 'checky-op'));
    expect(handleOnly.querySelector('#contact a')).toBeNull();
    const both = built(file, factsFor({ contact: { handle: 'checky-op', email: 'op@example.org' } })).doc;
    expect(both.querySelector('#contact a')?.getAttribute('href')).toBe('mailto:op@example.org');
    expect(text(both, 'LG-01.email')).toBe(dict['legal.contact.email'].replace('{email}', 'op@example.org'));
  });

  it('the build reads the date and the contact from the lead\'s config/operator.ts, nothing else (R4-L13)', () => {
    const config = readRepoFile('frontend/vite.config.ts');
    expect(config).toContain("import { LEGAL_PUBLISHED, OPERATOR_CONTACT } from './src/config/operator';");
    expect(config).toContain('updated: LEGAL_PUBLISHED,');
    expect(config).not.toMatch(/LEGAL_UPDATED|__CHECKY_OPERATOR_CONTACT__/); // no date of its own, no define stand-in
    expect(repoFileExists('frontend/src/app/legal/operator.ts')).toBe(false);
  });

  it('a set date prints in the page language (Intl, long month); a malformed one stops the build', () => {
    const dated = built(file, factsFor({ updated: '2026-12-31' })).doc;
    const date = new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date('2026-12-31T00:00:00Z'));
    expect(text(dated, 'LG-01.updated')).toBe(L['legal.updated'].replace('{date}', date));
    expect(() => built(file, factsFor({ updated: '31/12/2026' }))).toThrow(/YYYY-MM-DD/);
  });

  it('JS-free, same footer as the landing (region, chat rules, links in this language)', () => {
    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect(text(doc, 'LG-01.region')).toBe(dict['gate.item.region']);
    expect(text(doc, 'LG-01.chatRules')).toBe(dict['legal.chatRules']);
    expect(doc.querySelector('[data-testid="LG-01.privacy"]')?.getAttribute('href')).toBe(lang === 'ja' ? '/ja/legal/privacy' : '/legal/privacy');
  });
});

describe.each([
  ['en', 'legal/privacy.html', legalEn],
  ['ja', 'ja/legal/privacy.html', legalJa],
] as const)('LG-02 privacy notice (%s)', (lang, file, L) => {
  const { doc } = built(file);

  it('sections and anchors (K-01 links #ai, S-02 links #on-device)', () => {
    expect([...doc.querySelectorAll('main section')].map((s) => s.id)).toEqual(['glance', 'hosting', 'friend-rooms', 'ai', 'on-device', 'export', 'delete']);
    expect([...doc.querySelectorAll('[data-testid="LG-02.glance"] li')].map((li) => li.textContent)).toEqual([1, 2, 3, 4, 5].map((n) => L[`privacy.glance.${n}` as keyof typeof L]));
    expect(doc.getElementById('changes')?.textContent).toBe(L['privacy.changes']);
  });

  it('every item D31 P2 asks for is there: relays, STUN, Cloudflare (Pages, Web Analytics on app pages too, TURN), peers\' IP, AI providers, device storage and deleting', () => {
    const body = doc.querySelector('main')?.textContent ?? '';
    for (const key of ['privacy.p2p.stun', 'privacy.p2p.turn', 'privacy.p2p.turnCode', 'privacy.p2p.peers', 'privacy.p2p.practice', 'privacy.host.body', 'privacy.host.analytics', 'privacy.ai.direct', 'privacy.ai.bots', 'privacy.ai.host', 'privacy.ai.keys', 'privacy.delete.all', 'privacy.export.names'] as const) {
      expect(body, key).toContain(L[key]);
    }
  });

  it('says a friend room\'s relay connections outlive it until reload or close (SEC-W6-01)', () => {
    expect(L['privacy.p2p.practice']).toContain(lang === 'ja' ? 'タブを再読み込みするか閉じるまで残ります' : 'stay open until you reload or close the tab');
  });

  it('the relay sentence names exactly the relays the CSP allows (relayOrigins(), host names only)', () => {
    const hosts = relayOrigins().map((o) => new URL(o).hostname);
    expect(hosts).toHaveLength(8);
    const p = [...doc.querySelectorAll('#friend-rooms p')][0]?.textContent ?? '';
    expect(p).toBe(L['privacy.p2p.relays'].replace('{relays}', relayList(lang, hosts)));
    expect(p).not.toMatch(/wss:|:\d{4}/); // no scheme, no port, no link
  });

  it('storage table: its sideways-scrolling box takes keyboard focus and is a region named by the caption (R4-L12)', () => {
    const box = doc.querySelector('.lp-table-wrap')!;
    const caption = doc.querySelector('[data-testid="LG-02.storageTable"] caption')!;
    expect([box.getAttribute('tabindex'), box.getAttribute('role'), box.getAttribute('aria-labelledby')]).toEqual(['0', 'region', caption.id]);
    expect(caption.textContent).toBe(L['privacy.device.title']);
  });

  it('storage table: caption, column headers with scope, the six cp.* / IndexedDB rows', () => {
    const table = doc.querySelector('[data-testid="LG-02.storageTable"]')!;
    expect(table.querySelector('caption')?.textContent).toBe(L['privacy.device.title']);
    expect([...table.querySelectorAll('th')].map((th) => [th.getAttribute('scope'), th.textContent])).toEqual([
      ['col', L['privacy.device.col.name']],
      ['col', L['privacy.device.col.what']],
      ['col', L['privacy.device.col.kept']],
    ]);
    expect([...table.querySelectorAll('tbody code')].map((c) => c.textContent)).toEqual([
      'IndexedDB · checky',
      'localStorage · cp.consent.v1',
      'localStorage · cp.lang.v1',
      'sessionStorage · cp.session.v1',
      'sessionStorage · cp.boot.v1 · cp.replay.v1',
      'sessionStorage / localStorage · cp.byok.v1.*',
    ]);
  });
});

describe('the notice\'s facts match the code (design-pre §1.2.2)', () => {
  it('TURN: the canonical sentence with "open or join" (R1-L26 TR-07 + design-pre §1.2.3), byte for byte', () => {
    expect(legalEn['privacy.p2p.turn']).toBe(
      'When you open or join a friend room, your browser contacts Cloudflare TURN (IP address and time are processed); if a direct connection is blocked, Cloudflare relays the encrypted game data.',
    );
  });

  it('§10.3 / §10.4: the room code the host gets, a bot\'s earlier thoughts, a key coming back with a restored tab', () => {
    expect(legalEn['privacy.p2p.sent']).toContain("Your browser also gives the host a code for that room, made from this browser's ID, so the host can recognize you if you reconnect.");
    expect(legalEn['privacy.ai.bots']).toContain("that bot's own cards, its own earlier thoughts in this hand, numbers we calculated");
    expect(legalEn['privacy.ai.keys']).toContain('If your browser reopens a closed tab or restores your last session, the key can come back with that tab, so on a shared computer, delete the key before you leave.');
    expect(legalJa['privacy.ai.keys']).toContain('共用のパソコンでは、離れる前にキーを削除してください。');
  });

  it('O-R3-3: export files carry the nicknames of the people you played with', () => {
    expect(legalEn['privacy.export.names']).toBe("Export files include the nicknames of the people you played with, as each hand's seat names. Keep the file private.");
  });

  it('STUN servers are Google\'s and Cloudflare\'s only (net/ice.ts STUN_SERVERS)', () => {
    const ice = readRepoFile('frontend/src/net/ice.ts');
    const stun = [...ice.matchAll(/stun:([a-z0-9.-]+):\d+/g)].map((m) => m[1]!);
    expect(stun.length).toBeGreaterThanOrEqual(2);
    for (const host of stun) expect(host).toMatch(/\.(google|cloudflare)\.com$/);
  });

  it('the AI providers named are the https hosts of PROVIDER_HOSTS: OpenAI, Anthropic, Google', () => {
    expect(PROVIDER_HOSTS.filter((h) => h.startsWith('https://')).map((h) => new URL(h).hostname).sort()).toEqual(['api.anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com']);
  });

  it('every storage name in the table exists in the code that owns it', () => {
    const src = (f: string) => readRepoFile(`frontend/src/${f}`);
    expect(src('storage/migrations.ts')).toContain("DB_NAME = 'checky'");
    expect(src('storage/consent.ts')).toMatch(/'cp\.consent\.v1'[\s\S]*'cp\.lang\.v1'/);
    expect(src('session/active-room.ts')).toContain("'cp.session.v1'");
    expect(src('app/shell/boot.ts')).toMatch(/'cp\.boot\.v1'[\s\S]*'cp\.replay\.v1'/);
    expect(src('ai/keys/key-store.ts')).toContain("'cp.byok.v1.'");
  });
});

describe('X-01 404.html', () => {
  const html = renderEntry(NOT_FOUND_FILE, readRepoFile('frontend/404.html'), factsFor())!;
  const doc = new DOMParser().parseFromString(html.replace(/rel="stylesheet"/g, 'rel="x-stylesheet"'), 'text/html');

  it('en and ja side by side (D-53-9), each "Go home" to its own landing, noindex, no script', () => {
    expect(doc.documentElement.lang).toBe('en');
    expect([...doc.querySelectorAll('section')].map((s) => [s.getAttribute('lang'), s.querySelector('h1')?.textContent, s.querySelector('a')?.getAttribute('href'), s.querySelector('a')?.textContent])).toEqual([
      ['en', en['notFound.title'], '/', en['notFound.cta']],
      ['ja', ja['notFound.title'], '/ja/', ja['notFound.cta']],
    ]);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelectorAll('script')).toHaveLength(0);
  });
});
