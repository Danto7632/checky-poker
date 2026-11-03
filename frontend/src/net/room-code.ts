// A-NET-CODE: the room code (routes.v1 room_code, ADR-0004). The code IS the host public key's fingerprint, so a
// guest holding the code can check whoever answers its probe (H.PROOF.guest_check) — no server, no lookup.
//
//   code    = 10 characters of the 31-letter alphabet (DV17), shown as XXXXX-XXXXX
//   derive  = base31( SHA-256('checky/room/v1' || pubRaw)[0..8] read as a big-endian uint64 ), 10 digits,
//             least significant digit first (PH-05). Fixed vector: pub = 0x04 || 0x01..0x40 -> 'MU9YTB22JY'
//             (little-endian would give 'R2K7HAJB68' — the test pins the byte order).
// Pure (WebCrypto digest only), so it lives in the net index's static graph (module_shape).
import { CheckyError } from '@checky/engine/util';
import { defaults } from '@/config';

const ROOM_DOMAIN = new TextEncoder().encode('checky/room/v1');

/**
 * Normalises typed input (upper case, spaces and hyphens removed) and checks it. Throws
 * CheckyError('E-JOIN-CODE-FORMAT') when the result is not exactly 10 letters of the alphabet, so the caller makes
 * no connection attempt. Example: ' mu9yt-b22jy ' -> 'MU9YTB22JY'; 'k7q2m-a9xpO' -> throws (O is not in it).
 */
export function parseRoomCode(input: string): string {
  const { length, alphabet } = defaults.DV17;
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== length || [...code].some((ch) => !alphabet.includes(ch))) throw new CheckyError('E-JOIN-CODE-FORMAT');
  return code;
}

/** 'MU9YTB22JY' -> 'MU9YT-B22JY'. */
export function formatRoomCode(code: string): string {
  const half = defaults.DV17.length / 2;
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

export async function deriveRoomCode(pubRaw: Uint8Array): Promise<string> {
  const { length, alphabet } = defaults.DV17;
  const input = new Uint8Array(ROOM_DOMAIN.length + pubRaw.length);
  input.set(ROOM_DOMAIN, 0);
  input.set(pubRaw, ROOM_DOMAIN.length);
  const digest = new DataView(await crypto.subtle.digest('SHA-256', input));
  let n = digest.getBigUint64(0, false); // big-endian (PH-05)
  const base = BigInt(alphabet.length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += alphabet[Number(n % base)];
    n /= base;
  }
  return code;
}
