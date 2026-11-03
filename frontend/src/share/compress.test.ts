// AC-11 (W2-R2 follow-up): deflate-raw support is detected by constructing both streams (never by user agent), and
// encodeShare refuses with E-SHR-UNSUPPORTED when either is missing or rejects the format.
import { CheckyError } from '@checky/engine/util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE } from './__tests__/records';
import { deflateRaw, isDeflateRawSupported } from './compress';
import { encodeShare } from './encode';

/** A stream class that exists but knows only gzip (deflate-raw arrived later than gzip in every engine). */
class GzipOnly {
  constructor(format: string) {
    if (format !== 'gzip') throw new TypeError(`Unsupported compression format: '${format}'`);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isDeflateRawSupported', () => {
  it('is true here (the frontend test runtime has both streams)', () => {
    expect(isDeflateRawSupported()).toBe(true);
  });

  it.each([
    ['no CompressionStream', 'CompressionStream', undefined],
    ['no DecompressionStream', 'DecompressionStream', undefined],
    ['CompressionStream without deflate-raw', 'CompressionStream', GzipOnly],
    ['DecompressionStream without deflate-raw', 'DecompressionStream', GzipOnly],
  ])('%s: false, and encodeShare refuses with E-SHR-UNSUPPORTED', async (_, name, value) => {
    vi.stubGlobal(name, value);
    expect(isDeflateRawSupported()).toBe(false);
    const err = await encodeShare(EXAMPLE, { origin: 'https://checkypoker.pages.dev' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CheckyError);
    expect(err).toMatchObject({ code: 'E-SHR-UNSUPPORTED' });
  });
});

describe('deflateRaw', () => {
  it('round-trips through DecompressionStream deflate-raw and shrinks repetitive text', async () => {
    const input = new TextEncoder().encode('checky '.repeat(50));
    const packed = await deflateRaw(input);
    expect(packed.byteLength).toBeLessThan(input.byteLength);
    const back = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    expect(new Uint8Array(back)).toEqual(input);
  });
});
