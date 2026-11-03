// Story 2-1 AC-19 ① (D29, T-001): relayOut hands the Worker's bytes to the transport as they are — one send, the
// same ArrayBuffer reference, the same targets — and nothing on the way decodes, parses or logs them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { relayOut } from './host-relay';

afterEach(() => vi.restoreAllMocks());

describe('AC-19 ① relayOut', () => {
  it('one conn.send(bytes, to) with the same reference; no TextDecoder / JSON.parse / console', () => {
    const spies = [
      vi.spyOn(TextDecoder.prototype, 'decode'),
      vi.spyOn(JSON, 'parse'),
      ...(['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m)),
    ];
    const bytes = new TextEncoder().encode('{"v":1,"t":"H.VIEW"}').buffer;
    const to = ['peer-a'];
    const send = vi.fn();
    relayOut({ to, bytes }, { send });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toBe(bytes);
    expect(send.mock.calls[0]![1]).toBe(to);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });

  it('keeps nothing: relaying twice sends twice, each call with its own buffer', () => {
    const send = vi.fn();
    const a = new ArrayBuffer(4);
    const b = new ArrayBuffer(8);
    relayOut({ to: ['x'], bytes: a }, { send });
    relayOut({ to: ['y', 'z'], bytes: b }, { send });
    expect(send.mock.calls.map((c) => c[0] as unknown)).toEqual([a, b]);
    expect(send.mock.calls[1]![0]).toBe(b);
  });
});
