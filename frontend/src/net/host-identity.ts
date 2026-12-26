// A-NET-HOSTKEY: the host's signing key for one room (ADR-0004). A fresh ECDSA P-256 pair per room. The private key
// lives only in this object: never stored, logged, posted to the Worker or put in a snapshot. It is created
// extractable for one purpose only, the host handover (H.HANDOVER): `exportForHandover()` gives its PKCS#8 bytes to the
// session, which sends them once to the chosen guest over its DataChannel; the guest imports them with
// `importHostIdentity()` so the room keeps its code (the code is the public key's fingerprint). WebCrypto always lets
// the public key be exported — it is the room code's source and is sent in every H.PROOF.
import { base64urlDecode, base64urlEncode } from '@checky/engine/util';
import { deriveRoomCode } from './room-code';

export interface HostSigningIdentity {
  /** The room code = fingerprint of pubRaw. */
  code: string;
  /** Uncompressed P-256 public key, 65 bytes (0x04 || x || y). */
  pubRaw: Uint8Array;
  /** ECDSA-SHA256 over `data`, IEEE P1363 (r || s, 64 bytes). */
  sign(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array>;
  /** The key pair for H.HANDOVER only (PKCS#8 and raw public key, base64url). Never log or store the result. */
  exportForHandover(): Promise<{ pkcs8: string; pub: string }>;
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const;

async function identityOf(privateKey: CryptoKey, pubRaw: Uint8Array): Promise<HostSigningIdentity> {
  return {
    code: await deriveRoomCode(pubRaw),
    pubRaw,
    sign: async (data) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data)),
    exportForHandover: async () => ({
      pkcs8: base64urlEncode(new Uint8Array(await crypto.subtle.exportKey('pkcs8', privateKey))),
      pub: base64urlEncode(pubRaw),
    }),
  };
}

export async function createHostIdentity(): Promise<HostSigningIdentity> {
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return identityOf(pair.privateKey, pubRaw);
}

/**
 * The identity a previous host handed over (H.HANDOVER.key). Throws when the bytes are not a P-256 key; the caller
 * also checks that `code` is the room it joined, so a guest cannot be given another room's key.
 */
export async function importHostIdentity(key: { pkcs8: string; pub: string }): Promise<HostSigningIdentity> {
  const privateKey = await crypto.subtle.importKey('pkcs8', new Uint8Array(base64urlDecode(key.pkcs8)), ALG, true, ['sign']);
  return identityOf(privateKey, new Uint8Array(base64urlDecode(key.pub)));
}
