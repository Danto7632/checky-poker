// Quantities in Japanese coaching text (SS22 rules 2-3), same kinds as numbers-en.ts: 45% / 45パーセント, n割 (= n x
// 10%), 12BB / 12ビッグブラインド, 3.7対1 / 3.7:1, SPRは4.2, 1,200チップ, 1.2k and bare comma-grouped amounts. Not
// quantities, never checked: 9のペア, 3ベット, ハンド12 / #12, 2人, ordinals.
// ponytail: Japanese large-number words (1万2千) are not read, so a wrong amount written that way passes; add 万/千
// parsing if coaching output in ja shows them (trigger: one in a real-key sample).
import { NUM, num, SEPARATED, type NumberRule } from './numbers-en';

const rule = (source: string, read: NumberRule['read']): NumberRule => ({ re: new RegExp(source, 'gu'), read });
const decimalsOf = (s: string): number => (s.includes('.') ? s.length - s.indexOf('.') - 1 : 0);

export const RULES_JA: readonly NumberRule[] = [
  rule(String.raw`${NUM}\s*(?:%|パーセント)`, (m) => ({ kind: 'percent', value: num(m[1]!) })),
  rule(String.raw`${NUM}\s*割(?!引)`, (m) => ({ kind: 'percent', value: num(m[1]!) * 10 })),
  rule(String.raw`${NUM}\s*(?:[Bb][Bb]|ビッグブラインド)`, (m) => ({ kind: 'bb', value: num(m[1]!) })),
  rule(String.raw`SPR\s*(?:は|が|:|=|約|およそ|で|の)*\s*${NUM}`, (m) => ({ kind: 'spr', value: num(m[1]!) })),
  rule(String.raw`${NUM}\s*SPR`, (m) => ({ kind: 'spr', value: num(m[1]!) })),
  rule(String.raw`${NUM}\s*(?:対|:)\s*${NUM}`, (m) => ({ kind: 'ratio', value: num(m[1]!) / num(m[2]!) })),
  // k right after the number, or a lower-case k after one space ("9 K 2" is three cards, as in numbers-en.ts).
  rule(String.raw`${NUM}(?:[kK]|\sk)(?![A-Za-z])`, (m) => ({ kind: 'chipsK', value: num(m[1]!), decimals: decimalsOf(m[1]!) })),
  rule(String.raw`${NUM}\s*チップ`, (m) => ({ kind: 'chips', value: num(m[1]!) })),
  rule(String.raw`(?<!ハンド\s*#?\s*)${SEPARATED}`, (m) => ({ kind: 'chips', value: num(m[1]!) })),
];
