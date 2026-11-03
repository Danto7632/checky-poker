// Story 2-1 AC-3 units (ADR-0004 verification): a host proof is accepted only for the room code its key
// fingerprints to, the guest peer id it was made for and the nonce that guest sent. The private key is not
// extractable. Real WebCrypto (P-256 / SHA-256).
import { describe, expect, it } from 'vitest';
import { base64urlDecode, base64urlEncode } from '@checky/engine/util';
import { createHostIdentity } from './host-identity';
import { createNonce, signHostProof, verifyHostProof } from './proof';

describe('host proof', () => {
  it('a genuine proof verifies; the key pair is P-256, the public key 65 bytes, the code its fingerprint', async () => {
    const id = await createHostIdentity();
    expect(id.pubRaw).toHaveLength(65);
    expect(id.pubRaw[0]).toBe(0x04);
    expect(id.code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/);
    const n = createNonce();
    expect(base64urlDecode(n)).toHaveLength(16);
    const proof = await signHostProof(id, 'guest-1', n);
    expect(base64urlDecode(proof.sig)).toHaveLength(64); // IEEE P1363 r || s
    await expect(verifyHostProof(id.code, 'guest-1', n, proof)).resolves.toBe(true);
  });

  it('rejects: a pub of another key (fingerprint mismatch), a bad sig, a sig for another guest, another nonce, junk', async () => {
    const id = await createHostIdentity();
    const other = await createHostIdentity();
    const n = createNonce();
    const proof = await signHostProof(id, 'guest-1', n);
    const otherProof = await signHostProof(other, 'guest-1', n);
    // A different key signing correctly for the same guest/nonce: its pub fingerprints to another code.
    await expect(verifyHostProof(id.code, 'guest-1', n, otherProof)).resolves.toBe(false);
    const sig = base64urlDecode(proof.sig);
    sig[10] = sig[10]! ^ 0xff;
    await expect(verifyHostProof(id.code, 'guest-1', n, { pub: proof.pub, sig: base64urlEncode(sig) })).resolves.toBe(false);
    await expect(verifyHostProof(id.code, 'guest-2', n, proof)).resolves.toBe(false); // replay to another guest
    await expect(verifyHostProof(id.code, 'guest-1', createNonce(), proof)).resolves.toBe(false); // replay later
    await expect(verifyHostProof(id.code, 'guest-1', n, { pub: 'not-a-key', sig: '!!' })).resolves.toBe(false);
  });

  it('nonces are fresh (crypto.getRandomValues)', () => {
    const seen = new Set(Array.from({ length: 200 }, () => createNonce()));
    expect(seen.size).toBe(200);
  });
});
