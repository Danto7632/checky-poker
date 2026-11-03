// A-NET-HOSTKEY: the host's signing key for one room (ADR-0004). A fresh ECDSA P-256 pair per room; the private
// key is created non-extractable and lives only in this object (never stored, logged or posted). WebCrypto always
// lets the public key be exported — it is the room code's source and is sent in every H.PROOF.
import { deriveRoomCode } from './room-code';

export interface HostSigningIdentity {
  /** The room code = fingerprint of pubRaw. */
  code: string;
  /** Uncompressed P-256 public key, 65 bytes (0x04 || x || y). */
  pubRaw: Uint8Array;
  /** ECDSA-SHA256 over `data`, IEEE P1363 (r || s, 64 bytes). */
  sign(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array>;
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export async function createHostIdentity(): Promise<HostSigningIdentity> {
  const pair = await crypto.subtle.generateKey(ALG, false, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    code: await deriveRoomCode(pubRaw),
    pubRaw,
    sign: async (data) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, data)),
  };
}
