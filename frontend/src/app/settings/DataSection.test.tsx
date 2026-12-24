// Story 4-3 AC-11 (US35, FS-DATA-1, SC12 R3 part) and AC-12 (US36, MS-R3-4 S-02 part, FS-DATA-2) on the REAL storage
// (fake-indexeddb) and the REAL key store (@/ai keys, fake key strings only):
//   export   checky-poker-export-YYYYMMDD.json (local date) via an object URL that is revoked; the file text holds no
//            saved AI key (remembered or tab-only)
//   import   export -> wipe -> import: same ids, each record equal; the same file again adds 0; a damaged, foreign or
//            newer file changes nothing and says so; progress has no value until the first onProgress, then
//            checked / total; when the file's profile was applied the screen reads profile and language again
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keys } from '@/ai';
import type { ImportReport, StorageApi } from '@/storage';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import { realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { DataSection } from './DataSection';
import { SettingsScreen } from './SettingsScreen';

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3'), () => regressionRecords('andrew-r3'));
const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const KEY_A = 'sk-TEST-r3exportAAAAAAAAAAAAAA';
const KEY_B = 'sk-ant-TEST-r3exportBBBBBBBBBBBB';

let blobs: Blob[] = [];
let names: string[] = [];
let revoked: string[] = [];
beforeEach(() => {
  blobs = [];
  names = [];
  revoked = [];
  URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), `blob:test/${blobs.length}`));
  URL.revokeObjectURL = vi.fn((u: string) => void revoked.push(u));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  keys.wipeAll();
});

function screenWith(storage: StorageApi, lang: 'en' | 'ja' = 'en') {
  return renderWithStorage([{ path: '/settings', element: <DataSection reload={vi.fn()} /> }], '/settings', storage, lang);
}
const pick = (file: File) => fireEvent.change(screen.getByTestId('S-02.file'), { target: { files: [file] } });
const asFile = (b: Blob | string, name = 'checky-poker-export-20261218.json') => new File([b], name, { type: 'application/json' });

describe('export (AC-11)', () => {
  it('local-date file name, object URL revoked, and no saved key string in the file', async () => {
    keys.set('openai', KEY_A, { remember: true });
    keys.set('anthropic', KEY_B, { remember: false });
    const { storage } = await realStorage();
    for (const r of R.many(5, T0)) await storage.hands.put(r);
    screenWith(storage);
    vi.setSystemTime(new Date(2026, 11, 18, 23, 30));
    fireEvent.click(screen.getByTestId('S-02.export'));
    await waitFor(() => expect(names).toHaveLength(1));
    vi.useRealTimers();
    expect(names[0]).toBe('checky-poker-export-20261218.json');
    const text = await blobs[0]!.text();
    expect(JSON.parse(text)).toMatchObject({ format: 'checky-poker-export', formatVersion: 1 });
    expect(text).not.toContain(KEY_A);
    expect(text).not.toContain(KEY_B);
    expect(text).not.toContain('sk-');
    await waitFor(() => expect(revoked).toEqual(['blob:test/1']), { timeout: 2000 });
  });
});

describe('import (AC-12)', () => {
  async function exported(storage: StorageApi): Promise<Blob> {
    return storage.exportAll();
  }

  it('export -> wipe -> import: same ids and records, favourites kept; the same file again adds 0', async () => {
    const { storage } = await realStorage();
    const recs = R.many(12, T0);
    for (const r of recs) await storage.hands.put(r);
    await storage.hands.setFavorite(recs[3]!.id, true);
    const before = await Promise.all(recs.map((r) => storage.hands.get(r.id)));
    const file = asFile(await exported(storage));
    await storage.wipeAll();
    expect(await storage.hands.count()).toBe(0);
    screenWith(storage);
    pick(file);
    expect(await screen.findByText('Hands imported: 12. Already in this browser and skipped: 0.')).toBeTruthy();
    expect(await storage.hands.count()).toBe(12);
    expect(await Promise.all(recs.map((r) => storage.hands.get(r.id)))).toEqual(before);
    expect((await storage.hands.list({ favorite: true })).items.map((i) => i.id)).toEqual([recs[3]!.id]);
    fireEvent.click(screen.getByTestId('S-02.importClose'));
    await waitFor(() => expect(screen.queryByTestId('S-02.importResult')).toBeNull());
    pick(file);
    expect(await screen.findByText('Hands imported: 0. Already in this browser and skipped: 12.')).toBeTruthy();
    expect(await storage.hands.count()).toBe(12);
  });

  it.each([
    ['damaged', async (ok: Blob) => (await ok.text()).slice(0, 200), "The file is damaged and couldn't be read."],
    ['not an export', async () => JSON.stringify({ hello: 'world' }), "This file isn't a Checky Poker export."],
    ['newer', async (ok: Blob) => JSON.stringify({ ...JSON.parse(await ok.text()), formatVersion: 99 }), 'This file is from a newer version. Reload the page to update, then import again.'],
  ] as const)('%s file -> its sentence + "Nothing was changed.", and nothing changed', async (_, make, text) => {
    const { storage } = await realStorage();
    for (const r of R.many(4, T0)) await storage.hands.put(r);
    const good = await exported(storage);
    const before = (await storage.hands.list()).items;
    screenWith(storage);
    pick(asFile(await make(good)));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByTestId('S-02.importUnchanged').textContent).toBe('Nothing was changed.');
    expect((await storage.hands.list()).items).toEqual(before);
  });

  it('progress: no value and "Checking your hands…" before the first onProgress, then checked / total ("Checking 1,200 hands…")', async () => {
    const { storage } = await realStorage();
    let progress: ((p: { checked: number; total: number }) => void) | undefined;
    let finish: (r: ImportReport) => void = () => undefined;
    const importAll = vi.spyOn(storage, 'importAll').mockImplementation((_, o) => {
      progress = o?.onProgress;
      return new Promise((resolve) => (finish = resolve));
    });
    screenWith(storage);
    fireEvent.click(screen.getByTestId('S-02.withProfile')); // off
    pick(asFile('{}'));
    expect(importAll.mock.calls[0]![1]).toMatchObject({ withProfileSettings: false });
    const bar = await screen.findByRole('progressbar');
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(screen.getByText('Checking your hands…')).toBeTruthy();
    act(() => progress!({ checked: 0, total: 1200 }));
    act(() => progress!({ checked: 500, total: 1200 }));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('500');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('1200');
    expect(screen.getByText('Checking 1,200 hands…')).toBeTruthy();
    act(() => progress!({ checked: 1, total: 1 }));
    expect(screen.getByText('Checking 1 hand…')).toBeTruthy(); // en singular (design-pre §2)
    await act(async () => finish({ added: 1, skippedDuplicate: 0, profileApplied: false, settingsApplied: false }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(await screen.findByText('Hands imported: 1. Already in this browser and skipped: 0.')).toBeTruthy();
  });

  it('a file whose settings are applied: sound and chip unit on the screen follow without a reload', async () => {
    const { storage: other } = await realStorage();
    await other.settings.patch({ musicVolume: 15, muted: true, chipUnit: 'bb' });
    const { storage } = await realStorage();
    renderWithStorage([{ path: '/settings', element: <SettingsScreen /> }], '/settings', storage, 'en');
    await screen.findByTestId('S-02.file');
    expect((screen.getByTestId('S-01.musicVolume') as HTMLInputElement).value).toBe('40');
    pick(asFile(await exported(other)));
    await waitFor(() => expect((screen.getByTestId('S-01.musicVolume') as HTMLInputElement).value).toBe('15'));
    expect(screen.getByTestId('S-01.mute').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('S-01.unitBb').getAttribute('aria-checked')).toBe('true');
  });

  it('a file whose profile is applied: the screen reads profile and language again (ja here)', async () => {
    const { storage } = await realStorage();
    await storage.profile.save({ nickname: 'Yuki', avatarSeed: 3, lang: 'ja' });
    const file = asFile(await exported(storage));
    await storage.profile.save({ nickname: 'Mina', avatarSeed: 7, lang: 'en' });
    renderWithStorage([{ path: '/settings', element: <SettingsScreen /> }], '/settings', storage);
    expect(await screen.findByText('Your data')).toBeTruthy();
    await screen.findByTestId('S-02.file'); // the #data body is its own chunk: wait for it, not just the heading
    pick(asFile(file));
    await waitFor(() => expect(screen.getByText('データ')).toBeTruthy());
    expect((await storage.profile.get())?.nickname).toBe('Yuki');
  });
});
