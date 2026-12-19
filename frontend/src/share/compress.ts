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

/**
 * deflate-raw inflate that stops at `maxBytes` of output, so a small hostile link cannot inflate into megabytes
 * (deflate reaches ~1,000:1). Returns null for data that is not valid deflate-raw (truncated, garbage, trailing
 * junk: the stream errors) or that inflates past the cap.
 */
export async function inflateRaw(bytes: Uint8Array<ArrayBuffer>, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
