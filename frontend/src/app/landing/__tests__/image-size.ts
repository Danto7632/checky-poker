// Test helper: the pixel size written in an image file's header (PNG IHDR, WebP VP8 / VP8L / VP8X, ICO directory), so a
// test can hold the width/height attributes and the Open Graph size to the files themselves.
const u32be = (b: Uint8Array, at: number) => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const u16le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.slice(at, at + n));

export function imageSize(b: Uint8Array): { type: 'png' | 'webp'; width: number; height: number } {
  if (ascii(b, 1, 3) === 'PNG') return { type: 'png', width: u32be(b, 16), height: u32be(b, 20) };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8 ') return { type: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
      return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { type: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  throw new Error('not a PNG or WebP file');
}

/** ICO directory: the size of each image (0 in the byte means 256). */
export function icoSizes(b: Uint8Array): number[] {
  if (u16le(b, 0) !== 0 || u16le(b, 2) !== 1) throw new Error('not an ICO file');
  return Array.from({ length: u16le(b, 4) }, (_, i) => b[6 + 16 * i] || 256);
}
