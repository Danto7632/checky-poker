// Amounts in chips or big blinds: the formatter's table of cases, what the bet sizer reads from typed text, and the
// fallback to chips where no big blind is known.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderI18n } from '../testing/render';
import { BigBlindProvider, useChipFormat } from './chips';
import { chipFormatter, readAmount, sizerText, type SizerRange } from './format';

afterEach(cleanup);

const NB = '\u00a0';
const MINUS = '\u2212';

describe('chipFormatter in BB', () => {
  it.each([
    // amount, big blind, en, ja
    [1250, 100, '12.5', '12.5'],
    [1200, 100, '12', '12'],
    [0, 100, '0', '0'],
    [50, 100, '0.5', '0.5'],
    [5, 100, '0.1', '0.1'], // exactly half a tenth rounds up
    [4, 100, '<0.1', '<0.1'], // chips that exist never read as 0
    [115, 100, '1.2', '1.2'], // 1.15 has no exact binary form; the tenths are rounded from whole chips
    [1234, 75, '16.5', '16.5'],
    [12_345_600, 100, '123,456', '123,456'],
    [12_345_650, 100, '123,456.5', '123,456.5'],
  ])('%d at %d', (n, bb, en, ja) => {
    expect(chipFormatter('bb', bb, 'en').format(n)).toBe(`${en}${NB}BB`);
    expect(chipFormatter('bb', bb, 'ja').format(n)).toBe(`${ja}${NB}BB`);
  });

  it.each([
    [2400, `+24${NB}BB`],
    [-1250, `${MINUS}12.5${NB}BB`],
    [-1, `${MINUS}<0.1${NB}BB`],
    [1, `+<0.1${NB}BB`],
    [0, `0${NB}BB`],
  ])('delta %d', (n, text) => {
    expect(chipFormatter('bb', 100, 'en').delta(n)).toBe(text);
  });

  it('compact changes nothing in BB; a negative amount uses the same minus as delta', () => {
    const f = chipFormatter('bb', 100, 'en');
    expect(f.format(1_250_000, { compact: true })).toBe(f.format(1_250_000));
    expect(f.format(-300)).toBe(`${MINUS}3${NB}BB`);
  });
});

describe('chipFormatter in chips', () => {
  it('is formatChips / formatDelta', () => {
    const en = chipFormatter('chips', 100, 'en');
    expect([en.unit, en.format(12_500), en.format(12_500, { compact: true }), en.delta(-1200)]).toEqual(['chips', '12,500', '12.5k', `${MINUS}1,200`]);
    expect(chipFormatter('chips', 100, 'ja').format(12_500, { compact: true })).toBe('12,500');
  });

  it.each([null, 0, -100, Number.NaN])('BB with a big blind of %s falls back to chips, and says so in `unit`', (bb) => {
    const f = chipFormatter('bb', bb, 'en');
    expect([f.unit, f.format(1250), f.delta(1250)]).toEqual(['chips', '1,250', '+1,250']);
  });
});

describe('readAmount: typed text -> whole chips', () => {
  const range: SizerRange = { kind: 'raise', min: 1234, max: 9712 };
  it.each([
    ['25', 2500],
    ['12.5', 1250],
    ['12.34', 1234],
    ['12.345', 1235], // finer than a chip: rounded to one
    ['.5', 50],
    ['25.', 2500], // half-way through typing a decimal
    ['1,000', 100_000], // a comma groups digits, as in chips
    ['２５．５', 2550], // full-width digits and point from a Japanese IME
    ['12.3', 1234], // the minimum as the screen shows it is the minimum, not 4 chips short of it
    ['12.2', 1220], // really below the minimum: left alone, the sizer refuses it
    ['12.35', 1235],
    ['97.1', 9712], // the all-in as the screen shows it
    ['97.08', 9708], // typed finer than the screen shows: taken literally
    ['200', 20_000],
    ['', 'empty'],
    ['  ', 'empty'],
    ['.', 'bad'],
    ['1.2.3', 'bad'],
    ['-5', 'bad'],
    ['2.5k', 'bad'],
    ['25。5', 'bad'], // like '、' in chips: refused, not guessed
  ] as const)('BB %j -> %s', (text, expected) => {
    expect(readAmount(text, 'bb', 100, range)).toBe(expected);
  });

  it('an amount above the minimum is never pulled down to it', () => {
    expect(readAmount('12.3', 'bb', 100, { ...range, min: 1226 })).toBe(1230);
  });

  it.each([
    ['2,500', 2500],
    ['２５００', 2500],
    ['2.5', 'bad'],
    ['', 'empty'],
  ] as const)('chips %j -> %s', (text, expected) => {
    expect(readAmount(text, 'chips', 100, range)).toBe(expected);
  });

  it('sizerText fills the field without grouping or unit', () => {
    expect([sizerText(12_500, 'chips', 100), sizerText(12_500, 'bb', 100), sizerText(1234, 'bb', 100), sizerText(125_000, 'bb', 50)]).toEqual(['12500', '125', '12.3', '2500']);
  });
});

describe('useChipFormat without providers', () => {
  function Amount() {
    const chips = useChipFormat();
    return <p data-testid="X-01.amount">{`${chips.unit} ${chips.format(1250)}`}</p>;
  }
  it('reads as chips (no settings: bare unit trees, the landing demo)', () => {
    renderI18n(
      <BigBlindProvider bigBlind={100}>
        <Amount />
      </BigBlindProvider>,
    );
    expect(screen.getByTestId('X-01.amount').textContent).toBe('chips 1,250');
  });
});
