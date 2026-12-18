// SC12 / MS-R2-2 screen part (3-3 AC-6, SS18-AC1): a fake key "sk-TEST-" + 24 random characters goes through the whole
// table path — "+" -> AI bot (no key yet) -> the K-01 sheet -> paste -> Save and test -> success -> the sheet closes ->
// AddBotSheet -> Seat bot — and at EVERY step the key string is in none of: the serialised document (outerHTML), any
// input's value ATTRIBUTE, console.* arguments, toasts, location.href, history.state. The SecretField is uncontrolled,
// so the key never becomes a value attribute; it never enters React state either (not observable here — code review).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClient } from '@/session';
import { TableScreen } from '../table/TableScreen';
import { fakeAi, fakeDecider } from '../testing/fake-ai';
import { renderI18n } from '../testing/render';
import { Toaster } from '../ui/Toast';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function fakeKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `sk-TEST-${[...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}

const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
let spies: ReturnType<typeof vi.spyOn>[] = [];
beforeEach(() => {
  spies = METHODS.map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  for (const s of spies) s.mockRestore();
  cleanup();
});

/** Every place SC12 says the key must not be. */
function leaks(key: string): string[] {
  const out: string[] = [];
  if (new XMLSerializer().serializeToString(document.documentElement).includes(key)) out.push('outerHTML');
  for (const input of document.querySelectorAll('input, textarea')) if ((input.getAttribute('value') ?? '').includes(key)) out.push('value attribute');
  for (const s of spies) if (JSON.stringify(s.mock.calls).includes(key)) out.push('console');
  if ([...document.querySelectorAll('[data-sonner-toast]')].some((n) => (n.textContent ?? '').includes(key))) out.push('toast');
  if (window.location.href.includes(key)) out.push('location.href');
  if (JSON.stringify(window.history.state ?? null).includes(key)) out.push('history.state');
  return out;
}

describe('SC12: the key string never reaches the DOM, logs, toasts or the URL (AC-6)', () => {
  it('paste -> save -> test ok -> sheet closes -> AddBotSheet -> seat a bot: 0 leaks at every step', async () => {
    const key = fakeKey();
    const ai = fakeAi();
    const client = createFakeClient('waiting');
    renderI18n(
      <>
        <Toaster />
        <TableScreen
          client={client}
          room={{ role: 'host', host: client, onCloseRoom: vi.fn(), onCancelWait: vi.fn() }}
          computeMetrics={undefined}
          liveOdds={false}
          onLiveOdds={vi.fn()}
          onLeave={vi.fn()}
          onRestart={vi.fn()}
          bots={{ decider: fakeDecider(), ai }}
        />
      </>,
    );
    const steps: [string, string[]][] = [];
    const check = (step: string) => steps.push([step, leaks(key)]);

    const plus = screen.getAllByTestId(/^T-01\.addSeat\d$/)[0]!;
    fireEvent.click(plus);
    expect(screen.getByTestId('T-04.ai').textContent).toContain('Add an AI key first');
    fireEvent.click(screen.getByTestId('T-04.ai'));
    const input = (await screen.findByTestId('K-01.keyOpenai')) as HTMLInputElement;
    check('sheet open');
    fireEvent.change(input, { target: { value: key } });
    check('pasted (the live input holds it, the attribute does not)');
    expect(input.getAttribute('value')).toBeNull();
    fireEvent.click(screen.getByTestId('K-01.keyOpenaiShow'));
    check('shown as text');
    await act(async () => fireEvent.click(screen.getByTestId('K-01.saveTestOpenai')));
    check('saved and tested');
    expect(ai.saved.get('openai')?.key).toBe(key); // it did reach the key store
    // A successful test closes the K-01 sheet and opens AddBotSheet for the seat that asked (C-AC3).
    const seat = await screen.findByTestId('T-04.seatBot');
    check('sheet closed, AddBotSheet open');
    await act(async () => fireEvent.click(seat));
    await waitFor(() => expect(client.calls.some((c) => c.method === 'addBot')).toBe(true));
    check('bot seated');
    expect(steps.filter(([, l]) => l.length > 0)).toEqual([]);
    expect(steps).toHaveLength(6);
    const addBot = client.calls.find((c) => c.method === 'addBot')!;
    expect(JSON.stringify(addBot.args)).not.toContain(key); // the command carries a spec, never a key
  });
});
