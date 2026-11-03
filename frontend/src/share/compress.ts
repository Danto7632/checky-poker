// deflate-raw via the platform streams (ADR-0011, build-plan section 10: Chrome/Edge 103, Firefox 113,
// Safari/iOS 16.4, no polyfill). Support is detected by constructing both streams, never by user agent.

/** True when this browser can both compress and decompress deflate-raw (decoding a link needs the second). */
export function isDeflateRawSupported(): boolean {
  try {
    new CompressionStream('deflate-raw');
    new DecompressionStream('deflate-raw');
    return true;
  } catch {
    // ReferenceError (no such global) or TypeError (format not supported).
    return false;
  }
}

export async function deflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
