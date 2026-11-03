// A-NET-CODE (story 2-1 AC-9 ⑤, task 3.1) and I-13 relays (AC-13). The fixed vector pins the derivation byte order:
// a little-endian read of the same digest gives 'R2K7HAJB68', which this test would reject.
import { describe, expect, it } from 'vitest';
import { CheckyError } from '@checky/engine/util';
import { RELAYS, relayOrigins } from './relays';
import { deriveRoomCode, formatRoomCode, parseRoomCode } from './room-code';

const vectorPub = (): Uint8Array => Uint8Array.from([0x04, ...Array.from({ length: 64 }, (_, i) => i + 1)]);

describe('room code', () => {
  it('derives the contract vector MU9YTB22JY (big-endian uint64, least significant digit first)', async () => {
    const code = await deriveRoomCode(vectorPub());
    expect(code).toBe('MU9YTB22JY');
    expect(code).not.toBe('R2K7HAJB68');
    expect(formatRoomCode(code)).toBe('MU9YT-B22JY');
  });

  it('differs for a different key and always uses 10 alphabet letters', async () => {
    const other = vectorPub();
    other[64] = 0xff;
    const code = await deriveRoomCode(other);
    expect(code).not.toBe('MU9YTB22JY');
    expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/);
  });

  it.each([
    [' mu9yt-b22jy ', 'MU9YTB22JY'],
    ['MU9YT B22JY', 'MU9YTB22JY'],
    ['Mu9Yt-B22jY', 'MU9YTB22JY'],
  ])('normalises %j', (input, out) => {
    expect(parseRoomCode(input)).toBe(out);
  });

  it.each(['k7q2m-a9xpO', 'MU9YT-B22J', 'MU9YT-B22JYY', 'MU9YT-B22J1', '', 'MU9YT_B22JY'])('rejects %j with E-JOIN-CODE-FORMAT', (input) => {
    let err: unknown;
    try {
      parseRoomCode(input);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CheckyError);
    expect((err as CheckyError).code).toBe('E-JOIN-CODE-FORMAT');
  });
});

describe('I-13 relays', () => {
  it('5 Nostr + 3 MQTT, all wss', () => {
    expect(RELAYS.nostr).toHaveLength(5);
    expect(RELAYS.mqtt).toHaveLength(3);
    for (const u of [...RELAYS.nostr, ...RELAYS.mqtt]) expect(u.startsWith('wss://')).toBe(true);
  });

  it('relayOrigins() = URL.origin of each, user info and path dropped, unique, sorted', () => {
    const o = relayOrigins();
    expect(o).toContain('wss://public.cloud.shiftr.io');
    expect(o).toContain('wss://broker.emqx.io:8084');
    expect(o.some((x) => x.includes('@') || x.includes('/mqtt'))).toBe(false);
    expect(o).toHaveLength(8);
    expect([...o].sort()).toEqual(o);
  });
});
