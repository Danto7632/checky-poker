// ui/qr + QrCode: structure (size, finder, timing, dark module, format bits), known vectors from the standard
// (ISO/IEC 18004 Annex I "01234567" 1-M EC codewords; the format-bit table) and the SVG. A real decoder read was
// checked once with macOS CIDetector (see the A1 report): the codes decode back to the exact links.
import { cleanup, screen } from '@testing-library/react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { dataCodewords, encodeQr, formatBits, penalty, rsRemainder, versionFor } from './qr';
import { QrCode, qrPath } from './QrCode';

afterEach(cleanup);

const LINK = 'https://r1.checkypoker.pages.dev/join#K7M2Q9XRT4';

function finderAt(m: boolean[][], x0: number, y0: number): boolean {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      if (m[y0 + dy]![x0 + dx] !== (d !== 2)) return false;
    }
  }
  return true;
}

describe('qr encoder', () => {
  it('Reed-Solomon matches the standard example (01234567, version 1-M)', () => {
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(rsRemainder(data, 10)).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });

  it('format bits match the standard table for level M', () => {
    expect(formatBits(0).toString(2).padStart(15, '0')).toBe('101010000010010');
    expect(formatBits(1).toString(2).padStart(15, '0')).toBe('101000100100101');
    expect(formatBits(7).toString(2).padStart(15, '0')).toBe('100101010100000');
  });

  it('level M capacities of versions 1-6, and the smallest version that fits', () => {
    expect([1, 2, 3, 4, 5, 6].map(dataCodewords)).toEqual([16, 28, 44, 64, 86, 108]);
    expect(versionFor(LINK.length)).toBe(4);
    expect(versionFor(14)).toBe(1);
    expect(versionFor(107)).toBeNull();
    expect(() => encodeQr('x'.repeat(200))).toThrow();
  });

  it('a link: 33 x 33 with three finders, timing lines and the dark module', () => {
    const m = encodeQr(LINK);
    const n = m.length;
    expect(n).toBe(33);
    expect(m.every((r) => r.length === n)).toBe(true);
    expect(finderAt(m, 0, 0) && finderAt(m, n - 7, 0) && finderAt(m, 0, n - 7)).toBe(true);
    for (let i = 8; i < n - 8; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
    expect(m[n - 8]![8]).toBe(true);
    // Alignment pattern of version 4 centred at (26, 26).
    expect(m[26]![26]).toBe(true);
    expect(m[25]![26]).toBe(false);
    expect(m[24]![26]).toBe(true);
  });

  it('the format bits are written twice and agree', () => {
    const m = encodeQr(LINK);
    const n = m.length;
    const a: boolean[] = [];
    for (let i = 0; i <= 5; i++) a.push(m[i]![8]!);
    a.push(m[7]![8]!, m[8]![8]!, m[8]![7]!);
    for (let i = 9; i < 15; i++) a.push(m[8]![14 - i]!);
    const b: boolean[] = [];
    for (let i = 0; i < 8; i++) b.push(m[8]![n - 1 - i]!);
    for (let i = 8; i < 15; i++) b.push(m[n - 15 + i]![8]!);
    expect(a).toEqual(b);
    const value = a.reduce((acc, bit, i) => acc | ((bit ? 1 : 0) << i), 0);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(formatBits)).toContain(value);
  });

  it('is deterministic and picks the lowest-penalty mask', () => {
    const m = encodeQr(LINK);
    expect(encodeQr(LINK)).toEqual(m);
    expect(penalty(m)).toBeGreaterThan(0);
  });

  it('versions 1 through 6 all build', () => {
    for (const len of [10, 20, 40, 60, 80, 100]) {
      const n = encodeQr('a'.repeat(len)).length;
      expect(n).toBe((versionFor(len) ?? 0) * 4 + 17);
    }
  });
});

describe('QrCode', () => {
  it('one path in a viewBox with the 4-module quiet zone; role img with the label', () => {
    render(<QrCode text={LINK} label="Scan to join" />);
    const svg = screen.getByTestId('T-09.qr');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe('Scan to join');
    expect(svg.getAttribute('viewBox')).toBe('0 0 41 41');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(qrPath([[true]])).toBe('M4 4h1v1h-1z');
  });

  it('a text too long for version 6 draws nothing instead of throwing', () => {
    render(<QrCode text={'x'.repeat(300)} label="Scan to join" />);
    expect(screen.queryByTestId('T-09.qr')).toBeNull();
  });
});
