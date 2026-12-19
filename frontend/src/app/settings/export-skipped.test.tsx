// Lead R3-L1 ② (w5-r3-design-pre §12.2) and Thomas 4-3 m-3 for the three places that start an export — S-02 "Export
// my data", V-01 "Export", DeleteAllDialog "Export first":
//   left out   storage's ExportBlob.skippedRecords > 0 -> a warn banner right below that control ("{n} damaged hand(s)
//              were left out…", en singular / plural, ja); 0 -> no banner; the next export's start removes it; closing
//              the dialog removes it; in the dialog it sits above the alert line and the buttons
//   refused    exportAll rejecting with a storage code -> its err.<code> sentence: a toast on S-02 and V-01, the
//              dialog's own alert line inside the dialog (the next step there is the irreversible delete)
// One case runs the REAL storage end to end: rows an older build stored (protocol-valid views a modified host sent,
// engine helper hostPoisonRecords) are counted by exportAll and the screen says how many.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summarizeRecord, type HandRecordV1 } from '@checky/engine/record';
import type { ExportBlob, StorageApi } from '@/storage';
import { practiceRecords } from '../../../../packages/engine/test/helpers/records';
import { hostPoisonRecords, regressionRecords } from '../../../../packages/engine/test/helpers/regression';
import HistoryRoute from '../history/HistoryRoute';
import { realStorage, recordSet, renderWithStorage } from '../testing/review-fixtures';
import { installDomShims } from '../testing/setup-dom';
import { Toaster } from '../ui/Toast';
import { DataSection } from './DataSection';

installDomShims();
const R = recordSet(() => practiceRecords(60, 'andrew-r3c'), () => regressionRecords('andrew-r3c'));
const T0 = Date.parse('2026-12-19T00:00:00.000Z');

let names: string[] = [];
beforeEach(() => {
  names = [];
  URL.createObjectURL = vi.fn(() => 'blob:test/1');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  sessionStorage.clear();
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const blobWith = (skippedRecords: number): ExportBlob => Object.assign(new Blob(['{}'], { type: 'application/json' }), { skippedRecords });
const toasts = () => [...document.querySelectorAll('[data-sonner-toast]')].map((n) => n.textContent);

/** A held export: the test decides when (and how) it ends, to see what the screen shows meanwhile. */
function heldExport(storage: StorageApi) {
  let settle: { ok: (b: ExportBlob) => void; fail: (e: unknown) => void } | null = null;
  const spy = vi.spyOn(storage, 'exportAll').mockImplementation(
    () =>
      new Promise<ExportBlob>((ok, fail) => {
        settle = { ok, fail };
      }),
  );
  return {
    spy,
    resolve: (n: number) => act(async () => settle!.ok(blobWith(n))),
    reject: (e: unknown) => act(async () => settle!.fail(e)),
  };
}

/** Writes rows the way an older build stored them (no record check on put) — the test-only path around hands.put. */
async function putRawRows(idb: IDBFactory, records: HandRecordV1[]): Promise<void> {
  const db = await new Promise<IDBDatabase>((ok, fail) => {
    const r = idb.open('checky');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error ?? new Error('open failed'));
  });
  const tx = db.transaction('hands', 'readwrite');
  for (const rec of records) tx.objectStore('hands').put({ id: rec.id, v: 1, playedAt: rec.playedAt, mode: rec.mode, fav: 0, summary: summarizeRecord(rec), body: rec });
  await new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error ?? new Error('put failed'));
  });
  db.close();
}

const S02 = (storage: StorageApi, lang: 'en' | 'ja' = 'en') => renderWithStorage([{ path: '/settings', element: <DataSection reload={vi.fn()} /> }], '/settings', storage, lang, <Toaster />);
const V01 = (storage: StorageApi) => renderWithStorage([{ path: '/history', element: <HistoryRoute /> }], '/history', storage, 'en', <Toaster />);

describe('R3-L1 ② the export left hands out (real storage)', () => {
  it('rows an older build stored that the import refuses: the file leaves them out and S-02 says how many', async () => {
    const { storage, idb } = await realStorage();
    for (const r of R.many(4, T0)) await storage.hands.put(r);
    const poisons = hostPoisonRecords('andrew-r3c')
      .filter((x) => x.name !== 'control')
      .map((x, i) => ({ ...x.rec, id: `poison${i}`, handId: `poison${i}`, playedAt: new Date(T0 + 3_600_000 + i * 1000).toISOString() }));
    for (const p of poisons) await expect(storage.hands.put(p)).rejects.toBeInstanceOf(TypeError); // put refuses them now
    await putRawRows(idb, poisons);
    expect(await storage.hands.count()).toBe(4 + poisons.length);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.export'));
    const banner = await screen.findByTestId('S-02.exportSkipped');
    expect(names).toHaveLength(1); // the file was still saved
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.textContent).toBe(`${poisons.length} damaged hands were left out of the file. They're still in this browser's history.`);
    expect(await storage.hands.count()).toBe(4 + poisons.length); // exporting deletes nothing
  });

  it('a clean history: the download is the only feedback (no banner)', async () => {
    const { storage } = await realStorage();
    for (const r of R.many(3, T0)) await storage.hands.put(r);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.export'));
    await waitFor(() => expect(names).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('S-02.export').getAttribute('aria-busy')).toBeNull());
    expect(screen.queryByTestId('S-02.exportSkipped')).toBeNull();
  });
});

describe('R3-L1 ② the banner on each screen (design-pre §12.2)', () => {
  it.each([
    [1, 'en', "1 damaged hand was left out of the file. It's still in this browser's history."],
    [3, 'en', "3 damaged hands were left out of the file. They're still in this browser's history."],
    [1, 'ja', '壊れている1ハンドはファイルに含めませんでした。このブラウザの履歴には残っています。'],
    [1200, 'en', "1,200 damaged hands were left out of the file. They're still in this browser's history."],
  ] as const)('S-02: %i left out (%s) -> the sentence under data.export.sub; the next export removes it at its start', async (n, lang, text) => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    S02(storage, lang);
    fireEvent.click(screen.getByTestId('S-02.export'));
    await held.resolve(n);
    const banner = await screen.findByTestId('S-02.exportSkipped');
    expect(banner.textContent).toBe(text);
    // Right below the line that describes the export (§12.2 placement).
    const sub = screen.getByText(lang === 'en' ? 'One file with your profile, settings and hand history. AI keys are never included.' : 'プロフィール・設定・ハンド履歴を1つのファイルに。AIキーは含まれません。');
    expect(sub.nextElementSibling).toBe(banner);
    fireEvent.click(screen.getByTestId('S-02.export'));
    expect(screen.queryByTestId('S-02.exportSkipped')).toBeNull(); // gone while the new export runs
    await held.resolve(0);
    await waitFor(() => expect(screen.getByTestId('S-02.export').getAttribute('aria-busy')).toBeNull());
    expect(screen.queryByTestId('S-02.exportSkipped')).toBeNull();
  });

  it('V-01: under the title block, above the filter chips', async () => {
    const { storage } = await realStorage();
    for (const r of R.many(2, T0)) await storage.hands.put(r);
    const held = heldExport(storage);
    V01(storage);
    fireEvent.click(await screen.findByTestId('V-01.export'));
    await held.resolve(2);
    const banner = await screen.findByTestId('V-01.exportSkipped');
    expect(banner.textContent).toBe("2 damaged hands were left out of the file. They're still in this browser's history.");
    const title = screen.getByRole('heading', { level: 1, name: 'History' });
    const filters = screen.getByTestId('V-01.filters');
    expect(title.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('DeleteAllDialog "Export first": inside the dialog, above the alert line and the delete button; closing removes it', async () => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByTestId('S-02.wipeExport'));
    await held.resolve(1);
    const banner = await screen.findByTestId('S-02.wipeExportSkipped');
    expect(dialog.contains(banner)).toBe(true);
    expect(banner.textContent).toBe("1 damaged hand was left out of the file. It's still in this browser's history.");
    for (const after of [screen.getByTestId('S-02.wipeError'), screen.getByTestId('S-02.wipeConfirm')]) {
      expect(banner.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.queryByTestId('S-02.exportSkipped')).toBeNull(); // only where the export started
    fireEvent.click(screen.getByTestId('S-02.wipeCancel'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    await screen.findByRole('alertdialog');
    expect(screen.queryByTestId('S-02.wipeExportSkipped')).toBeNull();
  });

  it('closing the dialog while "Export first" still runs: its count is not shown on the next opening', async () => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByTestId('S-02.wipeExport'));
    fireEvent.click(screen.getByTestId('S-02.wipeCancel'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await held.resolve(4);
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    await screen.findByRole('alertdialog');
    expect(screen.queryByTestId('S-02.wipeExportSkipped')).toBeNull();
  });
});

describe('m-3 a refused export says why (no more silent end)', () => {
  const BLOCKED = Object.assign(new Error('blocked'), { code: 'E-STO-BLOCKED' });
  const SENTENCE = 'An older Checky Poker tab is open. Close other tabs and reload.';

  it('S-02 (S-01 has no storage banner): a toast with the storage sentence; the button is usable again', async () => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.export'));
    await held.reject(BLOCKED);
    await waitFor(() => expect(toasts()).toEqual([SENTENCE]));
    expect(screen.getByTestId('S-02.export').getAttribute('aria-busy')).toBeNull();
    expect(names).toEqual([]);
  });

  it('V-01: the same toast (the storage banner only carries storage.issue())', async () => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    V01(storage);
    fireEvent.click(await screen.findByTestId('V-01.export'));
    await held.reject(BLOCKED);
    await waitFor(() => expect(toasts()).toEqual([SENTENCE]));
  });

  it('"Export first": the sentence on the dialog\'s alert line (not a toast hidden behind the modal); the next press clears it', async () => {
    const { storage } = await realStorage();
    const held = heldExport(storage);
    S02(storage);
    fireEvent.click(screen.getByTestId('S-02.wipe'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByTestId('S-02.wipeExport'));
    await held.reject(Object.assign(new Error('quota'), { code: 'E-STO-QUOTA' }));
    const line = screen.getByTestId('S-02.wipeError');
    await waitFor(() => expect(line.textContent).toBe('Storage is full. Export your history, then free up browser storage.'));
    expect(dialog.contains(line) && line.getAttribute('role') === 'alert').toBe(true);
    expect(toasts()).toEqual([]);
    fireEvent.click(screen.getByTestId('S-02.wipeExport'));
    expect(line.textContent).toBe('');
    await held.resolve(0);
  });
});
