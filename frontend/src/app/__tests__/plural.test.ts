// en singular pairs (w5-r3-design-pre §2, MS-R2 O-2 "vs 1 random hands" / "within 1 points"): the 9 `.one` keys of §2.2
// plus `data.export.skipped` (§12.2, R3-L1 ②), the
// countKey choice per language, the ja twins byte-identical, and a static guard so a new "{x} <plural noun>" value
// cannot ship without its singular twin or a listed reason why its number is never 1.
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { countKey } from '../i18n/plural';
import { translate, type MessageKey } from '../i18n/useT';
import { equityDisplay, halfWidthPoints } from '../table/format';

const PAIRS = ['odds.vs', 'calc.vs', 'calc.how.body', 'odds.sr.mc', 'odds.estimate.tip', 'seat.sr', 'seat.sr.left', 'share.inc.bots', 'data.import.progress', 'data.export.skipped'] as const;
// Design-pre §2.3: values whose number cannot be 1.
const NEVER_ONE = ['refill.body', 'refill.done', 'leave.body', 'create.stack.help', 'create.turn.opt.sr', 'table.sr.secondsLeft', 'hostLost.sr', 'notice.N-HOST-ISOLATED', 'usage.warn', 'sizer.exactChips'];

describe('singular pairs', () => {
  it('exactly the 10 pairs exist, en and ja', () => {
    const one = Object.keys(en).filter((k) => k.endsWith('.one')).map((k) => k.slice(0, -4)).sort();
    expect(one).toEqual([...PAIRS].sort());
    for (const k of PAIRS) expect(Object.keys(ja)).toContain(`${k}.one`);
  });

  it('ja `.one` values are byte-identical to the plain ones (never chosen in ja)', () => {
    for (const k of PAIRS) expect((ja as Record<string, string>)[`${k}.one`]).toBe((ja as Record<string, string>)[k]);
  });

  it.each(PAIRS)('%s: en 1 -> singular sentence, 2 -> plural; ja 1 -> the plain key', (k) => {
    expect(countKey('en', k, 1)).toBe(`${k}.one`);
    expect(countKey('en', k, 2)).toBe(k);
    expect(countKey('en', k, 0)).toBe(k);
    expect(countKey('ja', k, 1)).toBe(k);
    expect(translate('en', countKey('en', k, 1) as MessageKey, { n: '1', hw: '1', s: '1', chips: '1', v: '50.0', samples: '10,000', name: 'Kenji', status: '' })).not.toMatch(/\b1 (random )?(hands|points|chips|seconds|bots)\b/);
  });

  it('a key with no twin is returned as is', () => {
    expect(countKey('en', 'history.title', 1)).toBe('history.title');
  });

  it('equityDisplay: hw shown as 1 -> "1 point" (sr + tip), 1.5 -> "1.5 points"', () => {
    expect(halfWidthPoints(0.01)).toBe(1);
    const one = equityDisplay({ method: 'mc', value: 0.5, halfWidth95: 0.01, samples: 10000 }, 'en');
    expect(translate('en', one.srKey, one.vars)).toBe('about 50.0 percent, estimate, usually within 1 point');
    expect(translate('en', one.tipKey!, one.vars)).toBe('Estimated from 10,000 random boards — usually within ±1 point.');
    const more = equityDisplay({ method: 'mc', value: 0.5, halfWidth95: 0.015, samples: 10000 }, 'en');
    expect(translate('en', more.srKey, more.vars)).toBe('about 50.0 percent, estimate, usually within 1.5 points');
    const ja1 = equityDisplay({ method: 'mc', value: 0.5, halfWidth95: 0.01, samples: 10000 }, 'ja');
    expect(ja1.srKey).toBe('odds.sr.mc');
  });
});

describe('static guard: "{x} [adjective] <plural noun>" needs a twin or a reason', () => {
  it('every such en value has `.one` or is listed as never 1', () => {
    const PLURAL = /\{\w+\}\s+(?:\w+\s+)?(hands|points|chips|seconds|bots|boards|calls)\b/;
    const offenders = Object.entries(en)
      .filter(([k, v]) => !k.endsWith('.one') && PLURAL.test(v))
      .map(([k]) => k)
      .filter((k) => !(PAIRS as readonly string[]).includes(k) && !NEVER_ONE.includes(k));
    expect(offenders).toEqual([]);
  });
});
