// record.hand.v1 size limits and the invisible-text rule, in one place (story 4-1 fix, Thomas R3 M-1; lead R3-L4).
//
// Limits. A record is built only from views and chat lines that passed the protocol validator, so the protocol's
// limits are the record's limits. The protocol validator (validate.ts) and the reducer (validBotSpec) check with
// these numbers, the builder cuts bot chat to them, and storage's import check (import-schema.ts, which restates them
// as plain numbers under a drift guard in porter.roundtrip.test.ts) accepts up to them — so whatever this app can
// record, an import of its own export accepts. That gap is what M-1 was: the import capped `model` at 64 while the
// protocol let 100 through, and one friend-room bot with a long "Other model…" id refused a whole backup.
// Text limits count Unicode code points ([...s].length), the protocol validator's unit. Changing a value here moves
// every side together; it is a protocol change (a peer on the old value refuses or accepts differently).
//
// Invisible text (SEC-R3-05/06). One rule for every text a person reads that came from a model, a link or a file:
//   - control characters (Cc: C0, DEL, C1 — tab and newline included);
//   - format characters (Cf: zero-width space and joiners, BOM, bidi controls, soft hyphen, the tag block that can
//     smuggle hidden ASCII) and default-ignorable code points (CGJ, Hangul fillers, Mongolian and Khmer invisible
//     marks, all 256 variation selectors, unassigned tag-block code points) — each can hide bytes or reorder what
//     the screen shows;
//   - except VS15/VS16 (U+FE0E/U+FE0F) right after an emoji, which picks its text or emoji look. A second one in a
//     row is not after an emoji and counts as invisible.
// hasInvisibleText is the check (the share decoder refuses such a link); stripInvisibleText is the clean-up (the bot
// text sanitizer runs it after turning Cc into spaces; storage import runs it on record text). Stripping never leaves
// a match behind, so stripInvisibleText(x) is clean and stripping twice changes nothing.
//   hasInvisibleText('Ada')                -> false
//   hasInvisibleText('A​da')          -> true      stripInvisibleText('A​da')         -> 'Ada'
//   hasInvisibleText('\u{1F600}️')    -> false     (emoji presentation selector kept)
//   stripInvisibleText('x️')          -> 'x'       stripInvisibleText('a\nb')               -> 'ab'
// ponytail: ZWJ is Cf, so an emoji ZWJ sequence (U+1F468 U+200D U+1F4BB) loses its joiner and shows as its parts;
// allow a lone ZWJ between two emoji here (and in every caller's tests) if players report broken emoji.
//
// Exported from @checky/engine/record and, for modules that may import only util values (ai), @checky/engine/util.
export const RECORD_LIMITS = {
  /** seats[].name, BotSpec.label, BotReveal.name */
  name: 24,
  /** BotSpec.model, BotReveal.model — also the coaching model and the settings' model ids (same provider ids) */
  model: 100,
  /** BotReveal.decisions[].thought (TableConfig.thoughtMaxLen = DV13 is at most this) */
  thought: 200,
  /** BotReveal.chat[].text and botChat[].text (TableConfig.botChatMaxLen = DV11.maxLen is at most this) */
  botChat: 120,
  /** id and handId */
  handId: 64,
  /** actions[] of one hand (a view with more is refused — see the ponytail in validate.ts) */
  actions: 500,
  /** coaching.items[].text — the coach cuts a reply to this (ai coach ITEM_MAX); storage import cuts longer text */
  coachingText: 1000,
} as const;

const INVISIBLE = String.raw`\p{Cc}|(?![\u{FE0E}\u{FE0F}])[\p{Cf}\p{Default_Ignorable_Code_Point}]|(?<!\p{Emoji})[\u{FE0E}\u{FE0F}]`;
// Two compiled forms: `test` on a non-global regex keeps no lastIndex state, `replace` on a global one resets it.
const INVISIBLE_ONE = new RegExp(INVISIBLE, 'u');
const INVISIBLE_ALL = new RegExp(INVISIBLE, 'gu');

/** True when `text` holds a character of the invisible-text rule above. */
export function hasInvisibleText(text: string): boolean {
  return INVISIBLE_ONE.test(text);
}

/** `text` without the characters of the invisible-text rule (nothing is put in their place). */
export function stripInvisibleText(text: string): string {
  return text.replace(INVISIBLE_ALL, '');
}
