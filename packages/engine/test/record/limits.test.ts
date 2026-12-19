// record/limits.ts (lead R3-L4): the one place for record limits and the invisible-text rule. Each rule is pinned on
// both sides, the strip is shown clean and idempotent on random text, and the rule is shown equal — code point by
// code point — to the two copies it replaces (share decoder INVISIBLE_OR_CONTROL, ai bot sanitizer CONTROL +
// INVISIBLE, as of R3 fix round 1), so the share decoder and the sanitizer keep their behaviour when they switch.
import { describe, expect, it } from 'vitest';
import * as record from '../../src/record';
import * as util from '../../src/util';
import { RECORD_LIMITS, hasInvisibleText, stripInvisibleText } from '../../src/record/limits';
import { createSeededRng, randomInt } from '../../src/util/rng';

const EMOJI = '\u{1F600}';

describe('invisible-text rule (R3-L4)', () => {
  it.each([
    ['NUL', '\u0000'],
    ['tab', '\t'],
    ['newline', '\n'],
    ['DEL', '\u007F'],
    ['NEL (C1)', '\u0085'],
    ['zero-width space', '​'],
    ['zero-width joiner', '‍'],
    ['right-to-left override', '‮'],
    ['left-to-right isolate', '⁦'],
    ['pop directional isolate', '⁩'],
    ['BOM', '﻿'],
    ['soft hyphen', '­'],
    ['tag letter A', '\u{E0041}'],
    ['combining grapheme joiner', '͏'],
    ['Hangul filler', 'ㅤ'],
    ['Hangul choseong filler', 'ᅟ'],
    ['Mongolian free variation selector', '᠋'],
    ['VS1', '︀'],
    ['VS17 (ideographic variation)', '\u{E0100}'],
    ['unassigned tag-block code point', '\u{E0FFF}'],
  ])('%s is invisible and stripped', (_, c) => {
    const text = `Ad${c}a`;
    expect(hasInvisibleText(text)).toBe(true);
    expect(stripInvisibleText(text)).toBe('Ada');
  });

  it.each([
    ['emoji + VS16', `${EMOJI}️`],
    ['heart + VS16', '❤️'],
    ['smiley + VS15', '☺︎'],
    ['keycap one (digit is an emoji, U+20E3 is a mark)', '1️⃣'],
    ['skin tone modifier', '\u{1F44D}\u{1F3FD}'],
    ['flag (regional indicators)', '\u{1F1EF}\u{1F1F5}'],
    ['Japanese', 'ナイスハンド、また後で。'],
    ['Korean', '좋은 핸드'],
    ['accents and spaces', 'Zoë  Ã  e.g. 2.5 : 1'],
  ])('%s stays as it is', (_, text) => {
    expect(hasInvisibleText(text)).toBe(false);
    expect(stripInvisibleText(text)).toBe(text);
  });

  it('a variation selector not right after an emoji goes, and so does a second one in a row', () => {
    expect(stripInvisibleText('x️')).toBe('x');
    expect(stripInvisibleText(`${EMOJI}️️`)).toBe(`${EMOJI}️`);
    expect(stripInvisibleText(`${EMOJI}​️`)).toBe(EMOJI); // after the space, not after the emoji
    expect(hasInvisibleText('x︎')).toBe(true);
  });

  it('nothing is put in place of a stripped character', () => {
    expect(stripInvisibleText('a\nb\tc\u0000')).toBe('abc');
    expect(stripInvisibleText('​‮ㅤ')).toBe('');
  });

  it('strip leaves clean text and stripping again changes nothing (5,000 random strings)', () => {
    const rng = createSeededRng(41);
    const pool = ['a', 'Z', ' ', '。', 'ナ', EMOJI, '❤', '1', '️', '︎', '​', '‍', '‮', '\n', '\u0000', '͏', '\u{E0041}', '\u{E0100}', '⃣', '\u{1F3FD}'];
    for (let n = 0; n < 5000; n += 1) {
      const text = Array.from({ length: randomInt(rng, 12) }, () => pool[randomInt(rng, pool.length)]!).join('');
      const once = stripInvisibleText(text);
      expect(hasInvisibleText(once), JSON.stringify(text)).toBe(false);
      expect(stripInvisibleText(once)).toBe(once);
      expect(hasInvisibleText(text)).toBe(once !== text);
    }
  });

  // The two rules this one replaces, copied from the R3 fix-round-1 sources.
  const DECODER_RULE = /\p{Cc}|(?![\u{FE0E}\u{FE0F}])[\p{Cf}\p{Default_Ignorable_Code_Point}]|(?<!\p{Emoji})[\u{FE0E}\u{FE0F}]/u;
  const SANITIZER_CONTROL = /\p{Cc}/gu;
  const SANITIZER_INVISIBLE = /(?![\u{FE0E}\u{FE0F}])[\p{Cf}\p{Default_Ignorable_Code_Point}]|(?<!\p{Emoji})[\u{FE0E}\u{FE0F}]/gu;

  it('equals the share decoder rule and the bot sanitizer rule on every code point, alone and after an emoji', () => {
    let checked = 0;
    for (let c = 0; c <= 0x10ffff; c += 1) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const ch = String.fromCodePoint(c);
      for (const text of [`a${ch}b`, `${EMOJI}${ch}`]) {
        if (hasInvisibleText(text) !== DECODER_RULE.test(text)) throw new Error(`decoder differs at U+${c.toString(16)}`);
        // The sanitizer turns Cc into a space before removing the rest: the same as stripping after that step.
        const sanitized = text.replace(SANITIZER_CONTROL, ' ').replace(SANITIZER_INVISIBLE, '');
        if (stripInvisibleText(text.replace(SANITIZER_CONTROL, ' ')) !== sanitized) throw new Error(`sanitizer differs at U+${c.toString(16)}`);
      }
      checked += 1;
    }
    expect(checked).toBe(0x110000 - 0x800);
  });
});

describe('RECORD_LIMITS and the exports (R3-L4)', () => {
  it('holds every record text cap, coaching text included', () => {
    expect(RECORD_LIMITS).toEqual({ name: 24, model: 100, thought: 200, botChat: 120, handId: 64, actions: 500, coachingText: 1000 });
  });

  it('@checky/engine/record and @checky/engine/util export the same objects (ai may import only util values)', () => {
    expect(record.RECORD_LIMITS).toBe(RECORD_LIMITS);
    expect(util.RECORD_LIMITS).toBe(RECORD_LIMITS);
    expect([record.hasInvisibleText, record.stripInvisibleText]).toEqual([hasInvisibleText, stripInvisibleText]);
    expect([util.hasInvisibleText, util.stripInvisibleText]).toEqual([hasInvisibleText, stripInvisibleText]);
  });
});
