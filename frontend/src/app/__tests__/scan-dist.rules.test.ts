// Story 5-3 AC-7 (SS3-AC1, MS-R4-3, US45): every final scan-dist rule catches one violating sample and lets the clean
// one through, through the functions scan-dist.mjs runs on dist (its --self-test covers the whole scan on a planted
// tree; this file pins the rule semantics the story names). The contextual banned-word rule: "no cash value" inside an
// allow-listed G-2 key passes, "cash out" outside one fails. Lead R4-L11 (Thomas 5-3 m-1): banned words also match
// inflected ("Daily quests", "Purchased"), the solver family is banned, and full-width ￥ ＄ ￡ and 円 / ドル after a
// number are currency (w5-r4-design-pre §10.5) — while storage, restore, Questions and フレンドルーム still pass.
// Lead R4-L6 ②: S10's _routes.json expectation follows the dormant Korea block's KR_BLOCK switch.
import { describe, expect, it, vi } from 'vitest';
import { KR_BLOCK } from '../../../functions/_middleware';
import { KO_NOTICE } from '../gate/ko-notice';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { NOT_FOUND_FILE, STATIC_PAGES } from '../landing/pages';

interface Finding {
  rule: string;
  where: string;
}
type Rules = Record<string, unknown> & { disclosure_only: { keys: string[] } };
interface ScanDist {
  loadRules(): Rules;
  scanWords(text: string, rules: Rules, where: string, allowed?: string[]): Finding[];
  scanDictionary(lang: string, dict: Record<string, string>, rules: Rules): Finding[];
  scanFile(name: string, raw: string, rules: Rules, opts: { ko?: boolean; e2e?: boolean; disclosureSentences?: string[] }): Finding[];
  scanStaticPages(files: Map<string, string>, h1: { en: string; ja: string }): Finding[];
  scanLandingChunks(files: Map<string, string>): Finding[];
  scanLicenseFile(files: Map<string, string>): Finding[];
  scanE2EPresence(files: Map<string, string>, rules: Rules): Finding[];
  scanHostingFiles(files: Map<string, string>, krBlock?: boolean): Finding[];
  routesJsonFor(krBlock: boolean): { version: number; include: string[]; exclude: string[] };
  loadKrBlock(): Promise<boolean>;
  disclosureSentences(dicts: Record<string, string>[], rules: Rules): string[];
  STATIC_HTML: { file: string; lang: string; robots: boolean }[];
}

const scan = await vi.importActual<ScanDist>('../../../scripts/scan-dist.mjs');
const rules = scan.loadRules();
const rulesOf = (list: Finding[]) => [...new Set(list.map((f) => f.rule))];
const words = (text: string, allowed: string[] = []) => rulesOf(scan.scanWords(text, rules, 'x', allowed));

describe('S5 / S6 banned words and currency (G-1, G-5, G-6, "GTO" — patterns §11)', () => {
  it.each([
    ['Buy chips now', ['S6']],
    ['Visit the store', ['S6']],
    ['Top the leaderboard', ['S6']],
    ['Daily quest', ['S6']],
    ['Win a prize', ['S6']],
    ['GTO solver', ['S6']],
    ['A PRO bundle', ['S6']],
    ['Get $100 free', ['S5']],
    ['100€', ['S5']],
    ['賞金あり', ['S6']],
    // R4-L11: inflected forms (suffix s / es / ed / ing / er / ers, an e-final word also without its e) ...
    ['Daily quests', ['S6']],
    ['Climb the Leaderboards', ['S6']],
    ['Win prizes', ['S6']],
    ['Top players get rewarded', ['S6']],
    ['buying chips', ['S6']],
    ['Purchased', ['S6']],
    ['purchasing power', ['S6']],
    ['Hit the jackpots', ['S6']],
    ['Visit our stores', ['S6']],
    // ... the forms the suffixes cannot derive, listed by hand, and the solver family (US45) ...
    ['Go shopping', ['S6']],
    ['Play optimally', ['S6']],
    ['A free top-up', ['S6']],
    ['Solvers agree', ['S6']],
    ['Game theory says call', ['S6']],
    ['ソルバー通り', ['S6']],
    ['ゲーム理論', ['S6']],
    // ... and currency: full-width signs, 円 / ドル after ASCII or full-width digits, 十百千万億 or a {placeholder}.
    ['￥1,000', ['S5']],
    ['＄5', ['S5']],
    ['£3 or ￡3', ['S5']],
    ['1,000円', ['S5']],
    ['１，０００円', ['S5']],
    ['1万円', ['S5']],
    ['千円', ['S5']],
    ['5 ドル', ['S5']],
    ['{n}円', ['S5']],
    ['￥１０００', ['S5']],
  ])('"%s" -> %j', (text, expected) => {
    expect(words(text)).toEqual(expected);
  });

  it.each([
    'Stored only in this browser.',
    'restore the storage',
    'storing it',
    'Send a request',
    'Questions',
    'Questions?',
    'a provider',
    'リクエストを送る',
    'よくある質問',
    'Pot 1,200',
    'フレンドルーム',
    'ハンドル',
    '円形',
    '{chips}チップ',
    '10,000チップ',
  ])('"%s" passes (word boundaries, closed suffix list, a number before 円 / ドル)', (text) => {
    expect(words(text)).toEqual([]);
  });

  it('contextual: "no cash value" inside an allow-listed G-2 key passes; "cash out" outside one fails', () => {
    expect(scan.scanDictionary('en', { 'land.faq.gambling': en['land.faq.gambling'] }, rules)).toEqual([]);
    expect(en['land.faq.gambling']).toContain('no cash value');
    expect(rulesOf(scan.scanDictionary('en', { 'land.cta.friends': 'Cash out your chips' }, rules))).toEqual(['S6']);
    // In HTML the allowed sentences are the dictionaries' values of those keys.
    const allowed = scan.disclosureSentences([en, ja], rules);
    expect(allowed).toContain(en['land.footer.disclosure']);
    expect(allowed).toContain(ja['gate.item.chips']);
    expect(words(`<p>${en['land.footer.disclosure']}</p>`, allowed)).toEqual([]);
    expect(words('Cash out any time', allowed)).toEqual(['S6']);
  });

  it('the shipped dictionaries are clean (the scan runs them again on every build)', () => {
    expect(scan.scanDictionary('en', en, rules)).toEqual([]);
    expect(scan.scanDictionary('ja', ja, rules)).toEqual([]);
  });
});

describe('S10 _routes.json follows the dormant Korea block (lead R4-L6 ②, routes.v1 routes_json / routes_json_kr_on)', () => {
  const hosting = (routes: string) =>
    new Map([
      ['_headers', "/*\n  Content-Security-Policy: connect-src 'self'\n"],
      ['_redirects', ''],
      ['_routes.json', routes],
      ['assets/app.js', 'const f={FEATURE_LOCAL_LLM:!1}'],
    ]);
  const OFF = '{"version": 1, "include": ["/api/*"], "exclude": []}\n';
  const ON = '{"version": 1, "include": ["/*"], "exclude": []}\n';

  it('off: /api/* only passes and /* fails; on: /* passes and a half-on /api/* fails', () => {
    expect(scan.scanHostingFiles(hosting(OFF), false)).toEqual([]);
    expect(rulesOf(scan.scanHostingFiles(hosting(ON), false))).toEqual(['S10']);
    expect(scan.scanHostingFiles(hosting(ON), true)).toEqual([]);
    expect(rulesOf(scan.scanHostingFiles(hosting(OFF), true))).toEqual(['S10']);
    expect(scan.routesJsonFor(true)).toEqual(JSON.parse(ON));
  });

  it('the release scan reads the shipped KR_BLOCK of functions/_middleware.ts', async () => {
    expect(await scan.loadKrBlock()).toBe(KR_BLOCK);
  });
});

describe('S4 ko 0, allow-list mode (D31 P11)', () => {
  it('Hangul fails, except inside the one allowed sentence; that sentence is KO_NOTICE', () => {
    expect(rulesOf(scan.scanFile('a.js', 'const n="한국어"', rules, {}))).toEqual(['S4']);
    expect(scan.scanFile('a.js', `const n=${JSON.stringify(KO_NOTICE)}`, rules, {})).toEqual([]);
    expect(rulesOf(scan.scanFile('a.js', `const n=${JSON.stringify(KO_NOTICE + '한')}`, rules, {}))).toEqual(['S4']);
    expect(scan.scanFile('a.js', 'const n="한국어"', rules, { ko: true })).toEqual([]); // --ko (local builds only)
  });
});

describe('S7 E2E markers, both halves of the pair (Q-004)', () => {
  it('release: any marker is a hit; --e2e: each pair marker must be present', () => {
    expect(rulesOf(scan.scanFile('a.js', 'window.__CHECKY_E2E_TAP__', rules, {}))).toEqual(['S7']);
    expect(scan.scanFile('a.js', 'window.__CHECKY_E2E_TAP__', rules, { e2e: true })).toEqual([]);
    expect(scan.scanE2EPresence(new Map([['a.js', '__CHECKY_E2E__ checky-dev-tap']]), rules).map((f) => f.rule)).toEqual(['S7']);
    expect(scan.scanE2EPresence(new Map([['a.js', '__CHECKY_E2E__ checky-dev-tap __CHECKY_E2E_TAP__']]), rules)).toEqual([]);
  });
});

describe('S12 data: fonts (M53-02)', () => {
  it('a data: font in CSS or HTML is a hit; a same-origin woff2 is not', () => {
    expect(rulesOf(scan.scanFile('a.css', '@font-face{src:url(data:font/woff2;base64,AA)}', rules, {}))).toEqual(['S12']);
    expect(rulesOf(scan.scanFile('a.css', "@font-face{src:url('data:application/x-font-woff;base64,AA')}", rules, {}))).toEqual(['S12']);
    expect(scan.scanFile('a.css', '@font-face{src:url(/assets/x-AAAA.woff2)}', rules, {})).toEqual([]);
  });
});

describe('S11 static pages and S13 landing chunks', () => {
  it('scan-dist\'s page list is the generator\'s (pages.ts STATIC_PAGES + 404)', () => {
    expect(scan.STATIC_HTML.map((p) => [p.file, p.lang]).sort()).toEqual([...STATIC_PAGES.map((p) => [p.file, p.lang]), [NOT_FOUND_FILE, 'en']].sort());
  });

  it('a stub left unbuilt, a robots meta on the landing and a ko hreflang are hits', () => {
    const page = (lang: string, body = '') => `<html lang="${lang}"><body><h1>${lang === 'ja' ? ja['land.h1'] : en['land.h1']}</h1>${body}</body></html>`;
    const good = new Map<string, string>(scan.STATIC_HTML.map((p) => [p.file, p.robots ? page(p.lang, '<meta name="robots" content="noindex">') : page(p.lang)]));
    good.set('sitemap.xml', '<loc>https://checkypoker.pages.dev/</loc><loc>https://checkypoker.pages.dev/ja/</loc>');
    const h1 = { en: en['land.h1'], ja: ja['land.h1'] };
    expect(scan.scanStaticPages(good, h1)).toEqual([]);
    const bad = new Map(good);
    bad.set('index.html', '<!-- checky:static-page --><html lang="en"><meta name="robots" content="noindex"><link rel="alternate" hreflang="ko" href="/ko/"></html>');
    expect(scan.scanStaticPages(bad, h1).filter((f) => f.where === 'index.html').length).toBeGreaterThanOrEqual(3);
  });

  it('a landing chunk that reaches storage, keys or P2P code is a hit', () => {
    const files = new Map([
      ['index.html', '<script type="module" src="/assets/entry.js"></script>'],
      ['assets/entry.js', 'const d=()=>import("./demo.js")'],
      ['assets/demo.js', 'localStorage.getItem("cp.byok.v1.openai")'],
    ]);
    expect(rulesOf(scan.scanLandingChunks(files))).toEqual(['S13']);
    files.set('assets/demo.js', 'fetch("/demo/en.txt")');
    expect(scan.scanLandingChunks(files)).toEqual([]);
  });
});

describe('S14 THIRD-PARTY-LICENSES.txt (W6 G-01)', () => {
  const NAME = 'THIRD-PARTY-LICENSES.txt';
  it('missing, or cut short: a finding', () => {
    expect(rulesOf(scan.scanLicenseFile(new Map()))).toEqual(['S14']);
    expect(rulesOf(scan.scanLicenseFile(new Map([[NAME, 'react-dom 18.3.1 (MIT)']])))).toEqual(['S14']);
  });

  it('addresses in the license texts are no S3 finding, in this one file only; the other rules still read it', () => {
    const url = 'FAQ at: https://scripts.sil.org/OFL';
    expect(rulesOf(scan.scanFile(NAME, url, rules, {}))).toEqual([]);
    expect(rulesOf(scan.scanFile('other.txt', url, rules, {}))).toEqual(['S3']);
    expect(rulesOf(scan.scanFile(NAME, '\uD55C', rules, {}))).toEqual(['S4']);
  });
});
