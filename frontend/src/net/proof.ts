// A-NET-PROOF: proving and checking "this peer holds the room's key" (ADR-0004, protocol.p2p.v1 G.PROBE / H.PROOF).
//
//   guest:  n = createNonce()                     -> G.PROBE{n} to a new peer
//   host:   signHostProof(identity, guestPeerId, n) -> H.PROOF{pub, sig}, s = 0
//   guest:  verifyHostProof(code, mySelfId, n, proof) -> pin that peer as the host
// Signed bytes = UTF-8('checky/proof/v1' || roomCode || guestPeerId || n). Binding the guest's own peer id and a
// fresh nonce means a proof captured by one peer cannot be replayed to another, or later (story AC-3 units).
// This file is one of the four allowed to call crypto.getRandomValues (code-structure section 5).
import { base64urlDecode, base64urlEncode, utf8Encode } from '@checky/engine/util';
import type { HostSigningIdentity } from './host-identity';
import { deriveRoomCode } from './room-code';

const PROOF_DOMAIN = 'checky/proof/v1';
const NONCE_BYTES = 16;
const PUB_BYTES = 65;

export function createNonce(): string {
  return base64urlEncode(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)));
}

const signedBytes = (code: string, guestPeerId: string, n: string): Uint8Array<ArrayBuffer> =>
  utf8Encode(`${PROOF_DOMAIN}${code}${guestPeerId}${n}`);

export async function signHostProof(id: HostSigningIdentity, guestPeerId: string, n: string): Promise<{ pub: string; sig: string }> {
  return { pub: base64urlEncode(id.pubRaw), sig: base64urlEncode(await id.sign(signedBytes(id.code, guestPeerId, n))) };
}

/**
 * True only when `pub` fingerprints to `code` AND `sig` signs (code, guestPeerId, nonce) under `pub`. Never throws:
 * any malformed field is simply "not the host" (E-JOIN-HOST-PROOF is the caller's silent log).
 */
export async function verifyHostProof(code: string, guestPeerId: string, nonce: string, proof: { pub: string; sig: string }): Promise<boolean> {
  try {
    const pub = base64urlDecode(proof.pub);
    if (pub.length !== PUB_BYTES || (await deriveRoomCode(pub)) !== code) return false;
    const key = await crypto.subtle.importKey('raw', new Uint8Array(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, new Uint8Array(base64urlDecode(proof.sig)), signedBytes(code, guestPeerId, nonce));
  } catch {
    return false;
  }
}
