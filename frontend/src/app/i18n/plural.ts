// en singular pairs (w5-r3-design-pre section 2, MS-R2 O-2). The i18n runtime has no plural syntax (useT interpolate
// only replaces `{x}`), so a value with "number + plural noun" whose number can be 1 has a `<key>.one` twin, and the
// caller picks the key from the number the screen SHOWS (after rounding):
//   countKey('en', 'calc.vs', 1) -> 'calc.vs.one' ("vs 1 random hand") · 2 -> 'calc.vs' · countKey('ja', 'calc.vs', 1) -> 'calc.vs'
// ja has no singular category in CLDR, so it always gets the plain key; its `.one` values are byte-identical to the
// plain ones only to keep the en/ja key sets equal (C11). Standard library only (Intl.PluralRules).
// The type `${K}.one` only compiles at a t() call when that twin exists in en, so a missing pair is a type error.
import type { Lang } from '@checky/engine/protocol';
import { en, type MessageKey } from './en';

const ONE_KEYS: ReadonlySet<string> = new Set(Object.keys(en).filter((k) => k.endsWith('.one')).map((k) => k.slice(0, -'.one'.length)));
const rulesByLang = new Map<Lang, Intl.PluralRules>();

/** `key`, or its `.one` twin when `shown` (the number as displayed) is singular in `lang`. */
export function countKey<K extends MessageKey>(lang: Lang, key: K, shown: number): K | `${K}.one` {
  if (!ONE_KEYS.has(key)) return key;
  let rules = rulesByLang.get(lang);
  if (rules === undefined) rulesByLang.set(lang, (rules = new Intl.PluralRules(lang)));
  return rules.select(shown) === 'one' ? `${key}.one` : key;
}
