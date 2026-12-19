// "GTO" talk in coaching text (SS22 rule 4, US45): the product never claims optimal or solver play, so a coaching
// sentence that names it is filtered (reason 'gto'). Matched on NFKC text, so full-width "ＧＴＯ" counts. The G-T-O
// pattern allows spaces, dots and hyphens between the letters to catch "G T O", "G.T.O." and "G-T-O" spellings
// (detection reach, not a way around a scan). "game theory" alone is caught too: in coaching it only ever means the same claim, and the
// Japanese list already holds ゲーム理論.
//
// These strings are the detection list itself, so this file is registered in
// test/fixtures/forbidden-terms-allow.json (file, constant, reason) instead of hiding the words (T-018, Q-011).
export const GTO_PATTERNS: readonly RegExp[] = [
  /\bG[\s.-]*T[\s.-]*O\b/i,
  /\bgame[- ]theory\b/i,
  /\boptimal strateg/i,
  /\bsolvers?\b/i,
  /最適戦略/,
  /ゲーム理論/,
  /ソルバー/,
];

/** `text` must already be NFKC-normalised. */
export function mentionsGto(text: string): boolean {
  return GTO_PATTERNS.some((re) => re.test(text));
}
