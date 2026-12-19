// device store (A-STO-DEVICE, ADR-0016): one 32-byte secret per browser, created once, never exported, and the
// per-room player key rpk = base64url(SHA-256('checky/rpk/v1' || secret || roomCode)) cut to 22 characters.
// A room only ever sees its rpk, so two rooms cannot link the same player. This file is one of the four allowed
// to call crypto.getRandomValues directly (code-structure section 5).
import { base64urlEncode, utf8Encode } from '@checky/engine/util';
import type { Backend } from './db';
import type { DeviceStore } from './types';

const RPK_DOMAIN = utf8Encode('checky/rpk/v1');

function newSecret(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

export function createDeviceStore(backend: () => Promise<Backend>): DeviceStore {
  // One read per backend so concurrent first calls share the same secret. The cache is tied to the backend object:
  // after a wipe (here or in another tab) storage opens a new, empty database and the secret must be read — and so
  // created — afresh, never served from the deleted one.
  let cache: { from: Backend; secret: Promise<Uint8Array> } | null = null;
  const getSecret = async (): Promise<Uint8Array> => {
    const b = await backend();
    if (cache === null || cache.from !== b) {
      const secret = (async () => {
        const row = await b.getOrCreate('device', 'secret', () => ({ key: 'secret', secret: newSecret() }));
        const value = row.secret;
        if (!(value instanceof Uint8Array) || value.length !== 32) throw new TypeError('stored device secret is invalid');
        return value;
      })();
      const entry = { from: b, secret };
      cache = entry;
      secret.catch(() => {
        if (cache === entry) cache = null;
      });
    }
    return cache.secret;
  };
  return {
    getSecret: async () => new Uint8Array(await getSecret()),
    async roomPlayerKey(code) {
      const secret = await getSecret();
      const room = utf8Encode(code);
      const input = new Uint8Array(RPK_DOMAIN.length + secret.length + room.length);
      input.set(RPK_DOMAIN, 0);
      input.set(secret, RPK_DOMAIN.length);
      input.set(room, RPK_DOMAIN.length + secret.length);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
      return base64urlEncode(digest).slice(0, 22);
    },
    async regenerate() {
      const secret = newSecret();
      const b = await backend();
      await b.put('device', { key: 'secret', secret });
      cache = { from: b, secret: Promise.resolve(secret) };
    },
  };
}
