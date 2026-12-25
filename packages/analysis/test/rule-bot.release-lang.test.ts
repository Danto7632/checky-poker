// A release build has no Korean module (frontend/vite.config.ts koSwitch replaces reason-ko.ts with `reasonKo = null`):
// lang 'ko' then gets the English sentence, never an empty one.
import { expect, it, vi } from 'vitest';
import { createSeededRng } from '@checky/engine/util';
import { decideRuleBot } from '../src/bot/rule-bot';
import { randomInput } from './helpers/random-input';

vi.mock('../src/bot/reason-ko', () => ({ reasonKo: null }));

it("lang 'ko' is English without the Korean module", () => {
  for (let i = 0; i < 50; i += 1) {
    const input = randomInput(createSeededRng(`release-lang-${i}`));
    const reason = (lang: 'en' | 'ko') => decideRuleBot({ ...input, lang }, createSeededRng(`r${i}`)).reason;
    expect(reason('ko')).toBe(reason('en'));
    expect(reason('ko')).toMatch(/^Win chance /);
  }
});
