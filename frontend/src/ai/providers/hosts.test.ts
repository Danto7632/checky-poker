// AC-1 (I-15, C10): PROVIDER_HOSTS from the ai index equals byok.providers.v1 csp_connect, in order, read-only.
import { describe, expect, it } from 'vitest';
import { PROVIDER_HOSTS } from '@/ai';

describe('PROVIDER_HOSTS (I-15)', () => {
  it('is exactly the contract csp_connect list, in contract order', () => {
    expect(PROVIDER_HOSTS).toEqual([
      'https://api.openai.com',
      'https://generativelanguage.googleapis.com',
      'https://api.anthropic.com',
      'http://localhost:*',
      'http://127.0.0.1:*',
      'http://[::1]:*',
    ]);
  });

  it('cannot be changed at run time', () => {
    expect(Object.isFrozen(PROVIDER_HOSTS)).toBe(true);
    expect(() => (PROVIDER_HOSTS as unknown as string[]).push('https://evil.example')).toThrow(TypeError);
  });
});
