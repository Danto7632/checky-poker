// Bot text clean-up for `chat` (<= DV11) and `reason` (<= DV13): SS17 rule 3 and G-7 (bot chat carries no URL).
// Rendering stays plain text in the app (ADR-0014), so nothing here escapes HTML or Markdown. The words and the
// numbers in them are the bot's own and are not edited (ui-spec 0.5 rule 7); only these go:
//   1. control characters (C0, DEL, C1) -> a space, so "a\nb" stays two words;
//   2. invisible characters (SEC-R2-02 lead R2-L10, SEC-R2C-02 lead R2-L26): the record text rule, kept in one
//      place for every reader and writer of record text (stripInvisibleText, @checky/engine record/limits.ts, lead
//      R3-L4 — the share decoder refuses what this removes): every Unicode format character (Cf: zero-width space,
//      word joiner, BOM, bidi controls, soft hyphen, LRM/RLM/ALM, ZWJ/ZWNJ, the tag block used to smuggle hidden
//      ASCII) and every default-ignorable code point (CGJ, Hangul fillers, Mongolian and Khmer invisible marks, all
//      256 variation selectors — each can carry hidden bits after any character —, unassigned tag-block code points).
//      The one exception is VS15/VS16 right after an emoji, which picks its text or emoji look; a second one in a row
//      is not after an emoji and goes. This text is shown to people and fed to the next bots' recentChat, so what a
//      person cannot see must not reach a model either. (The ZWJ ponytail lives with the rule, in limits.ts.);
//   3. URLs: anything with a scheme ("https://..."), "www." names, and bare domains ("evil.com/abc", an optional
//      "user@" in front, port and path after) -> nothing (no space added: Japanese has no word spaces, and a URL
//      match always runs to the next white space, so English words cannot fuse). Full-width and ideographic dots
//      ("evil．com", "evil。com") count as dots, in the copy used for matching only;
//   4. runs of white space -> one space, then trim;
//   5. cut to `maxLen` code points (never half a surrogate pair), trim again.
//
// The bare-domain rule asks for a dot between ASCII labels and a letters-only top-level label: any lower-case one
// ("evil.com", "nice.try"), or a common one in any case ("EVIL.COM", "Evil.Com"). So "e.g.", "2.5 : 1", "A-K",
// "GG.WP", "hand.Let's" and Japanese text around a domain stay. Two lower-case words joined by a dot without a space
// ("nice.try") read as a domain and are removed: in bot chat a missed link is the worse error. The goldens in
// sanitize.test.ts pin both sides.
import { stripInvisibleText } from '@checky/engine/util';

const CONTROL = /\p{Cc}/gu;
const WIDE_DOT = /[\uFF0E\u3002\uFF61]/gu;

// ponytail: upper- and mixed-case top-level labels are caught only from this list, so "EVIL.ZZ" stays; add a name
// when one shows up in bot chat. Table-talk words that are also TLDs (gg, in, me, to, bet, win) are left out on
// purpose: "GG.WP" and "All.In" are chat, and their lower-case forms are still removed by the any-label rule.
const ANY_CASE_TLDS = ['com', 'net', 'org', 'info', 'io', 'ai', 'app', 'dev', 'co', 'jp', 'uk', 'us', 'xyz', 'site', 'online', 'shop', 'top', 'club', 'link', 'ly', 'tv'];
const anyCase = (w: string): string => Array.from(w, (c) => `[${c}${c.toUpperCase()}]`).join('');
// ponytail: ASCII domain labels only, so an IDN written in its own script ("例え.jp") is kept; add a Unicode label
// class with a script-boundary rule if one shows up in bot chat (labels then must not swallow the Japanese before).
const LINK = new RegExp(
  [
    String.raw`\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\S*`,
    String.raw`\b[wW]{3}\.\S+`,
    String.raw`(?:\b[\w.+-]+@)?\b(?:[a-zA-Z0-9-]+\.)+(?:[a-z]{2,}|${ANY_CASE_TLDS.map(anyCase).join('|')})(?![\w-])(?::\d+)?(?:[/?#]\S*)?`,
  ].join('|'),
  'gu',
);
const SPACES = /\s+/gu;

/** Removes every URL-like run, matching on a copy where wide dots read as '.' (same length, so indices carry over). */
function removeLinks(text: string): string {
  const probe = text.replace(WIDE_DOT, '.');
  let out = '';
  let at = 0;
  for (const m of probe.matchAll(LINK)) {
    out += text.slice(at, m.index);
    at = m.index + m[0].length;
  }
  return out + text.slice(at);
}

/** Cleans one bot text and cuts it to `maxLen` code points. May return ''. */
export function sanitizeBotText(text: string, maxLen: number): string {
  // Controls become spaces first (the shared rule would delete them and fuse "a\nb" into one word).
  const visible = stripInvisibleText(text.replace(CONTROL, ' '));
  const cleaned = removeLinks(visible).replace(SPACES, ' ').trim();
  return Array.from(cleaned).slice(0, maxLen).join('').trim();
}
