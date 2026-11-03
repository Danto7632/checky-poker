// R-04 (AC-5, US17 AC4, SC8): 6 failure codes x en/ja — no technical words outside Details, the code only in Details,
// three ways on (Try again, Practice alone, Connection tips), 2-3 tips, and the diagnostics copy. R1 close
// (w5-r1-design-pre 9.2/9.3): E-NET-HOST-GONE reads as seat; offline when the failure arrives reads as relay.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Lang } from '@checky/engine/protocol';
import type { ErrorCode } from '@/config';
import { en } from '../i18n/en';
import { ja } from '../i18n/ja';
import { renderI18n } from '../testing/render';
import { ConnectFailure, failVariant, splitTips } from './ConnectFailure';

afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

const CODES = ['E-NET-RELAY-UNREACHABLE', 'E-NET-RELAY-REGISTER', 'E-NET-HOST-NOT-FOUND', 'E-NET-ICE-FAILED', 'E-NET-SEAT-TIMEOUT', 'E-NET-HOST-GONE'] as const;
const TECH = /\b(?:ICE|SDP|TURN|NAT|relay|Nostr|MQTT|WebRTC|STUN)\b/i;
const DIAG = { relaysOpen: 7, relaysTotal: 8, natHint: 'symmetric_suspected' as const, turn: 'on' as const, online: true };

function show(code: ErrorCode, lang: Lang = 'en', diagnose = vi.fn(() => Promise.resolve(DIAG))) {
  const onRetry = vi.fn();
  const onPractice = vi.fn();
  const router = createMemoryRouter([{ path: '/join', element: <ConnectFailure code={code} stages={[{ stage: 'finding_room', ms: 820 }, { stage: 'connecting_host', ms: 16020 }]} diagnose={diagnose} onRetry={onRetry} onPractice={onPractice} /> }, { path: '/help/connect', element: <p>tips page</p> }], { initialEntries: ['/join'] });
  renderI18n(<RouterProvider router={router} />, lang);
  return { onRetry, onPractice, diagnose, router };
}

describe('ConnectFailure (R-04)', () => {
  it.each(CODES.flatMap((c) => [[c, 'en'], [c, 'ja']] as const))('%s (%s): plain words, code only inside Details, three ways on', async (code, lang) => {
    const { onRetry, onPractice } = show(code, lang);
    await act(async () => undefined);
    const card = screen.getByTestId(`R-04.${failVariant(code)}`);
    const details = card.querySelector('details')!;
    const outside = [...card.childNodes].filter((n) => n !== details).map((n) => n.textContent).join(' ');
    expect(outside).not.toMatch(TECH);
    expect(outside).not.toContain('E-NET-');
    expect(details.textContent).toContain(code);
    const tips = within(screen.getByTestId('R-04.tips')).getAllByRole('listitem');
    expect(tips.length).toBeGreaterThanOrEqual(2);
    expect(tips.length).toBeLessThanOrEqual(3);
    fireEvent.click(screen.getByTestId('R-04.retry'));
    fireEvent.click(screen.getByTestId('R-04.practice'));
    expect([onRetry.mock.calls.length, onPractice.mock.calls.length]).toEqual([1, 1]);
    expect(screen.getByTestId('R-04.helpLink').getAttribute('href')).toBe('/help/connect');
  });

  it('maps the codes to the four variants (anything else E-NET in failed reads as "no one answered")', () => {
    expect(CODES.map(failVariant)).toEqual(['relay', 'relay', 'room', 'direct', 'seat', 'seat']);
    expect(failVariant('E-NET-OFFLINE')).toBe('relay');
  });

  it.each(['en', 'ja'] as const)('E-NET-HOST-GONE (%s): the seat variant ("The host didn\'t answer"), the code in Details', async (lang) => {
    show('E-NET-HOST-GONE', lang);
    await act(async () => undefined);
    const card = screen.getByTestId('R-04.seat');
    expect(card.textContent).toContain(lang === 'en' ? "The host didn't answer" : 'ホストから応答がありません');
    expect(card.querySelector('details')!.textContent).toContain('E-NET-HOST-GONE');
    expect(screen.queryByTestId('R-04.relay')).toBeNull();
  });

  it('offline when the failure arrives: relay wording whatever the code, the real code in Details; back online keeps it', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    let answer!: (d: typeof DIAG) => void;
    show('E-NET-HOST-NOT-FOUND', 'en', vi.fn(() => new Promise<typeof DIAG>((r) => (answer = r))));
    const card = screen.getByTestId('R-04.relay');
    expect(card.textContent).toContain('Check your internet connection');
    expect(card.querySelector('details')!.textContent).toContain('E-NET-HOST-NOT-FOUND');
    expect(screen.queryByTestId('R-04.room')).toBeNull();
    // Back online, then something re-renders the screen (diagnose answers): the wording chosen at the failure stays.
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await act(async () => answer(DIAG));
    expect(screen.getByTestId('R-04.relay')).toBeTruthy();
    expect(screen.queryByTestId('R-04.room')).toBeNull();
  });

  it('online when the failure arrives: the code picks the variant (room for HOST-NOT-FOUND)', async () => {
    show('E-NET-HOST-NOT-FOUND');
    await act(async () => undefined);
    expect(screen.getByTestId('R-04.room')).toBeTruthy();
  });

  it.each([['en', en], ['ja', ja]] as const)('every variant\'s tips split into 2-3 items (%s)', (_, dict) => {
    for (const v of ['relay', 'room', 'direct', 'seat'] as const) {
      const items = splitTips(dict[`fail.${v}.tips`]);
      expect(items.length, v).toBeGreaterThanOrEqual(2);
      expect(items.length, v).toBeLessThanOrEqual(3);
      expect(items.every((i) => !i.includes('·') && !i.includes('・')), v).toBe(true);
    }
  });

  it('Copy diagnostics: the contract JSON with the steps seen and diagnose() result (turn included) — no room code or IP', async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show('E-NET-ICE-FAILED');
    await act(async () => undefined);
    fireEvent.click(screen.getByTestId('R-04.copyDiag'));
    const copied = JSON.parse(writeText.mock.calls[0]![0]) as Record<string, unknown>;
    expect(copied).toMatchObject({ v: 1, code: 'E-NET-ICE-FAILED', relaysOpen: 7, relaysTotal: 8, natHint: 'symmetric_suspected', turn: 'on', stages: [{ stage: 'finding_room', ms: 820 }, { stage: 'connecting_host', ms: 16020 }] });
    expect(JSON.stringify(copied)).not.toMatch(/K7M2Q|\d+\.\d+\.\d+\.\d+/);
    expect(screen.getByTestId('R-04.stages').textContent).toContain('connecting_host 16 s');
  });

  it('a diagnose() that fails leaves the copy with unknown values (the screen never waits on it)', async () => {
    show('E-NET-RELAY-UNREACHABLE', 'en', vi.fn(() => Promise.reject(new Error('net runtime failed'))));
    await act(async () => undefined);
    const text = (screen.getByRole('textbox', { name: 'Copy diagnostics' }) as HTMLTextAreaElement).value;
    expect(JSON.parse(text)).toMatchObject({ relaysOpen: 0, relaysTotal: 0, natHint: 'unknown', turn: 'unknown' });
  });
});
