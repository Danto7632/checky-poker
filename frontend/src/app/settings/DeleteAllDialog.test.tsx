// Story 4-3 AC-13 (US37, SS24 rule 4, FS-DATA-3, PH-20, D-43-3): "Delete everything on this browser…" on the REAL
// storage and the REAL key store, with the page's own Web Storages:
//   order     keys.wipeAll -> storage.wipeAll -> location.replace('/app') (full reload, back to G-01)
//   result    the `checky` database deleted (storage reopens a fresh EMPTY one at once — A-STO-WIPE "then a new empty
//             database", and the reloaded app opens it anyway), no cp.* and no aipot_* entry in either Web Storage, no
//             key string anywhere
//   failure   E-STO-BLOCKED and E-STO-WIPE-FAILED -> wipe.err inside the dialog (not the banner), no reload
//   dialog    role alertdialog, Cancel focused first, the four items, Export first saves a file without closing
// D-43-3: the new app never writes aipot_audio_settings — no app module imports the old app/audio.ts (static scan).
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/ai';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { REPLAY_KEY, BOOT_KEY } from '../shell/boot';
import { realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { DataSection } from './DataSection';

const game = vi.hoisted(() => ({ order: [] as string[] }));
vi.mock('../composition', async (importOriginal) => {
  const real = await importOriginal<typeof import('../composition')>();
  const ai = await vi.importActual<typeof import('@/ai')>('@/ai');
  return {
    ...real,
    loadGameServices: () =>
      Promise.resolve({
        ai: {
          keys: {
            ...ai.keys,
            wipeAll: () => {
              game.order.push('keys.wipeAll');
              ai.keys.wipeAll();
            },
          },
        },
      }),
  };
});

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const KEY_A = 'sk-TEST-r3wipeAAAAAAAAAAAAAAAA';
const KEY_B = 'AIzaTEST-r3wipeBBBBBBBBBBBBBB';

beforeEach(() => {
  game.order = [];
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  keys.wipeAll();
});

function names(area: Storage): string[] {
  return Array.from({ length: area.length }, (_, i) => area.key(i)!);
}
function everything(): string {
  return [...names(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`), ...names(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k)}`)].join('\n');
}

async function filled() {
  const real = await realStorage({ local: localStorage, session: sessionStorage });
  real.storage.lang.set('en');
  for (const r of R.many(6, Date.parse('2026-12-01T00:00:00.000Z'))) await real.storage.hands.put(r);
  await real.storage.settings.patch({ sound: true });
  keys.set('openai', KEY_A, { remember: true }); // localStorage
  keys.set('gemini', KEY_B, { remember: false }); // sessionStorage
  sessionStorage.setItem(BOOT_KEY, JSON.stringify({ route: '/join', secret: 'K7M2Q9XRT4' }));
  sessionStorage.setItem(REPLAY_KEY, '1.AAAA');
  return real;
}

async function openDialog(reload = vi.fn()) {
  const real = await filled();
  renderWithStorage([{ path: '/settings', element: <DataSection reload={reload} /> }], '/settings', real.storage);
  fireEvent.click(screen.getByTestId('S-02.wipe'));
  const dialog = await screen.findByRole('alertdialog');
  return { ...real, dialog, reload };
}

describe('delete everything', () => {
  it('alertdialog: the four items, Cancel focused first, Export first keeps it open', async () => {
    const { dialog } = await openDialog();
    expect(dialog.textContent).toContain('Profile and nickname · Hand history · Settings · AI keys');
    // w5-r4-design-pre §3.5 (lead R3-L23 ②): the body says what happens to the other open tabs and rooms.
    expect(dialog.textContent).toContain(
      "This can't be undone. Every open Checky Poker tab starts over from the welcome notice: a room you're hosting closes, and you leave any room you've joined.",
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('S-02.wipeCancel')));
    const create = vi.fn(() => 'blob:x');
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId('S-02.wipeExport'));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('keys first, then storage, then a full reload of /app; nothing of ours is left anywhere', async () => {
    const { storage, idb, reload } = await openDialog();
    const real = storage.wipeAll.bind(storage);
    const deleteDb = vi.spyOn(idb, 'deleteDatabase');
    vi.spyOn(storage, 'wipeAll').mockImplementation(async () => {
      game.order.push('storage.wipeAll');
      await real();
    });
    expect(everything()).toContain(KEY_A);
    await act(async () => fireEvent.click(screen.getByTestId('S-02.wipeConfirm')));
    await waitFor(() => expect(reload).toHaveBeenCalledWith('/app'));
    expect(game.order).toEqual(['keys.wipeAll', 'storage.wipeAll']);
    expect(names(localStorage).filter((k) => k.startsWith('cp.') || k.startsWith('aipot_'))).toEqual([]);
    expect(names(sessionStorage).filter((k) => k.startsWith('cp.') || k.startsWith('aipot_'))).toEqual([]);
    expect(everything()).not.toContain(KEY_A);
    expect(everything()).not.toContain(KEY_B);
    expect(deleteDb).toHaveBeenCalledWith('checky');
    expect(await storage.hands.count()).toBe(0);
    expect(await storage.profile.get()).toBeNull();
    expect((await storage.settings.get()).sound).toBe(false);
  });

  it.each(['E-STO-BLOCKED', 'E-STO-WIPE-FAILED'] as const)('%s -> wipe.err inside the dialog, no reload, Delete again possible', async (code) => {
    const { storage, reload } = await openDialog();
    // Storage rejects with CheckyError; the screen only reads its `code` (app tests may not import engine util).
    vi.spyOn(storage, 'wipeAll').mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    await act(async () => fireEvent.click(screen.getByTestId('S-02.wipeConfirm')));
    expect((await screen.findByTestId('S-02.wipeError')).textContent).toBe("Some data couldn't be deleted. Close other Checky Poker tabs and try again.");
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByTestId('H-01.storageBanner')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('S-02.wipeConfirm')));
    await waitFor(() => expect(reload).toHaveBeenCalledWith('/app'));
  });

  // Thomas 4-3 m-4 T3: "no closing while the deletion runs" — Escape (the one close path Cancel's disabled state does
  // not cover) leaves the dialog and its outcome in place; the outcome still arrives there.
  it('while the deletion runs, Escape does not close the dialog; the reload still follows', async () => {
    const { storage, reload } = await openDialog();
    let finish: () => void = () => undefined;
    vi.spyOn(storage, 'wipeAll').mockImplementationOnce(() => new Promise<void>((ok) => (finish = ok)));
    await act(async () => fireEvent.click(screen.getByTestId('S-02.wipeConfirm')));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await act(async () => undefined);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(screen.getByTestId('S-02.wipeConfirm').getAttribute('aria-busy')).toBe('true');
    await act(async () => finish());
    await waitFor(() => expect(reload).toHaveBeenCalledWith('/app'));
  });
});

describe('aipot_audio_settings is never created by the new app (D-43-3)', () => {
  it('no app module imports app/audio.ts (legacy excluded)', () => {
    const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../legacy/**', '!../**/*.test.{ts,tsx}'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
    const importers = Object.entries(sources)
      .filter(([, src]) => /from\s+['"][^'"]*\/audio(\.ts)?['"]/.test(src))
      .map(([f]) => f);
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    expect(importers).toEqual([]);
  });
});
