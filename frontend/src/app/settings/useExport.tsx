// One export flow for the three places that start one (S-02 "Export my data", V-01 "Export", DeleteAllDialog "Export
// first"): the button's busy state, the "left out" count of the last export, and what a failure says.
//
//   start()   clears the previous count and failure, runs the export (downloadExport), then
//             ok      -> skipped = ExportBlob.skippedRecords. When > 0 the caller shows <ExportSkipped> right below the
//                        control that started it (w5-r3-design-pre §12.2, lead R3-L1 ②): hands that are stored but that
//                        an import would refuse were left out, so the file always imports again
//             refused -> onFailed(code): the E-STO-* code storage rejected with, else null. S-02 and V-01 toast
//                        err.<code>; the dialog writes it on its own alert line (a toast outside a modal dialog is hidden
//                        from screen readers while it is open — and there the next step is an irreversible delete).
// A failure without a storage code has no sentence yet (Thomas 4-3 m-3; w5-r3-design-pre §12.2 leaves it open), so
// onFailed(null) shows nothing new; frontend.md §28 asks the lead for that sentence.
// The count and the failure live in the component that started the export, so leaving the screen drops them; the
// dialog, which stays mounted while closed, calls reset() when it closes (§12.2 "lifetime") — an export still running
// then is not reported any more when it ends.
import { useCallback, useRef, useState } from 'react';
import { countKey } from '../i18n/plural';
import { useI18n } from '../i18n/useT';
import { formatInt } from '../table/format';
import { Banner } from '../ui/Banner';

/** The storage code of a rejected export (E-STO-*), or null for anything else. */
export type ExportFailure = `E-STO-${string}` | null;

export function exportFailure(e: unknown): ExportFailure {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' && code.startsWith('E-STO-') ? (code as `E-STO-${string}`) : null;
}

export interface ExportRun {
  exporting: boolean;
  /** Hands the last finished export left out (0 before any, and while a new one runs). */
  skipped: number;
  start(): void;
  /** Forgets the count, and the outcome of an export still running. */
  reset(): void;
}

/** `save` = downloadExport(...) — resolves with the left-out count. A press while one runs is ignored. */
export function useExport(save: () => Promise<number>, onFailed: (code: ExportFailure) => void): ExportRun {
  const [exporting, setExporting] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const run = useRef(0); // the export whose outcome is still wanted
  const start = useCallback(() => {
    if (exporting) return;
    const mine = ++run.current;
    setExporting(true);
    setSkipped(0);
    save().then(
      (n) => {
        setExporting(false);
        if (mine === run.current) setSkipped(n);
      },
      (e: unknown) => {
        setExporting(false);
        if (mine === run.current) onFailed(exportFailure(e));
      },
    );
  }, [exporting, save, onFailed]);
  const reset = useCallback(() => {
    run.current += 1;
    setSkipped(0);
  }, []);
  return { exporting, skipped, start, reset };
}

/** The warn banner of an export that left `count` hands out; nothing when 0 (role="alert", read once as it appears). */
export function ExportSkipped({ count, testId }: { count: number; testId: string }) {
  const { t, lang } = useI18n();
  if (count <= 0) return null;
  return (
    <Banner tone="warn" testId={testId}>
      {t(countKey(lang, 'data.export.skipped', count), { n: formatInt(count, lang) })}
    </Banner>
  );
}
