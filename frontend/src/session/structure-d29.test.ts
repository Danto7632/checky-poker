// Story 2-1 AC-19 ③ (D29 structure check, Q2-003): in session/** product code, only host-relay.ts may read the
// `bytes` of a Worker W.OUT — by property access, bracket access or destructuring. Other code names a received
// frame `frame`. A test, not a shell grep, so it runs the same in CI and on macOS. Comments are stripped first.
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('./**/*.ts', { query: '?raw', import: 'default', eager: true });
const BYTES_READ = /\.bytes\b|\[\s*['"]bytes['"]\s*\]|\{[^}]*\bbytes\b[^}]*\}\s*=/;
const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('AC-19 ③ D29 structure', () => {
  it('host-relay.ts is the only session file that reads W.OUT bytes', () => {
    const files = Object.entries(sources).filter(([p]) => !p.endsWith('.test.ts'));
    expect(files.length).toBeGreaterThan(10);
    const readers = files.filter(([, src]) => BYTES_READ.test(stripComments(src))).map(([p]) => p);
    expect(readers).toEqual(['./host-relay.ts']);
  });

  it('the pattern catches the three access forms (so the check above can fail)', () => {
    for (const bad of ['send(msg.bytes)', "const b = msg['bytes'];", 'const { to, bytes } = msg;']) expect(BYTES_READ.test(bad)).toBe(true);
    const commented = 'relayOut(raw as unknown as RelayMsg, conn); // msg.bytes stays opaque';
    expect(BYTES_READ.test(commented)).toBe(true);
    expect(BYTES_READ.test(stripComments(commented))).toBe(false); // a comment is not a read
  });
});
