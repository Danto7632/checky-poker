// One export flow for the three places that start one (S-02 "Export my data", V-01 "Export", DeleteAllDialog "Export
// first"): the button's busy state, the "left out" count of the last export, and what a failure says.
//
//   start()   clears the previous count and failure, runs the export (downloadExport), then
//             ok      -> skipped = ExportBlob.skippedRecords. When > 0 the caller shows <ExportSkipped> right below the
//                        control that started it (w5-r3-design-pre §12.2, lead R3-L1 ②): hands that are stored but that
//                        an import would refuse were left out, so the file always imports again
//             refused -> failure = the E-STO-* code storage rejected with (a read failure is E-STO-BLOCKED — lead R3-L21
//                        (b), backend.md §25), else null; a known code also goes to the diagnostics log (debugLog).
//                        The caller shows <ExportFailed> in the same place as <ExportSkipped>: a critical banner
//                        (role="alert", read once) that always says data.export.err, whatever the code (lead R4-L4,
//                        w5-r4-design-pre §10.7: "couldn't make the file · nothing changed · reload and try again" is
//                        true on every export failure path, while err.E-STO-BLOCKED's "an older tab is open" is false
//                        on a rare storage error) — never silent, and in the dialog it is inside the modal, where a
//                        toast would be hidden from screen readers.
// The count and the failure live in the component that started the export, so leaving the screen drops them; the
// dialog, which stays mounted while closed, calls reset() when it closes (§12.2 "lifetime") — an export still running
// then is not reported any more when it ends.
import { useCallback, useRef, useState } from 'react';
import { debugLog, ERROR_CODES, type ErrorCode } from '@/config';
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
  /** How the last export failed: its storage code, null without one; undefined while none failed. */
  failure: ExportFailure | undefined;
  start(): void;
  /** Forgets the count, and the outcome of an export still running. */
  reset(): void;
}

/** `save` = downloadExport(...) — resolves with the left-out count. A press while one runs is ignored. */
export function useExport(save: () => Promise<number>): ExportRun {
  const [exporting, setExporting] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [failure, setFailure] = useState<ExportFailure | undefined>(undefined);
  const run = useRef(0); // the export whose outcome is still wanted
  const start = useCallback(() => {
    if (exporting) return;
    const mine = ++run.current;
    setExporting(true);
    setSkipped(0);
    setFailure(undefined);
    save().then(
      (n) => {
        setExporting(false);
        if (mine === run.current) setSkipped(n);
      },
      (e: unknown) => {
        setExporting(false);
        const code = exportFailure(e);
        if (code !== null && (ERROR_CODES as readonly string[]).includes(code)) debugLog(code as ErrorCode);
        if (mine === run.current) setFailure(code);
      },
    );
  }, [exporting, save]);
  const reset = useCallback(() => {
    run.current += 1;
    setSkipped(0);
    setFailure(undefined);
  }, []);
  return { exporting, skipped, failure, start, reset };
}

/** The critical banner of a failed export (role="alert"), data.export.err for any failure; nothing while none failed. */
export function ExportFailed({ failure, testId }: { failure: ExportFailure | undefined; testId: string }) {
  const { t } = useI18n();
  if (failure === undefined) return null;
  return (
    <Banner tone="critical" testId={testId}>
      {t('data.export.err')}
    </Banner>
  );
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
