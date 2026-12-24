// DeleteAllDialog (components.md 8, ui-spec S-02, US37, SS24 rule 4, FS-DATA-3): delete everything this browser keeps
// for Checky Poker — profile, hand history, settings, AI keys.
// Order (api.storage.v1 A-STO-WIPE): AI keys first (keys.wipeAll — storage never reads cp.byok.*), then storage.wipeAll
// (the `checky` database + the non-key cp.* entries of both Web Storages), then a FULL reload of /app, so profile,
// consent and language cached in memory go too and the welcome notice (G-01) comes back (design-pre §7.5).
// A failure — E-STO-WIPE-FAILED, or E-STO-BLOCKED while another tab holds the database (PH-20) — stays in this dialog
// as the inline wipe.err line (not the app banner) and nothing navigates; pressing again continues (both calls are
// safe to repeat). "Export first" saves the export file without closing; hands it left out (R3-L1 ②) show as a warn
// banner under the body, and a refusal with a storage code is written on the same alert line as a wipe failure —
// the backup's problem is seen inside the dialog, before the irreversible step (w5-r3-design-pre §12.2, Thomas m-3).
// Closing the dialog clears both.
// role="alertdialog" with Cancel focused first (patterns §4); the danger button is NOT Radix's Action, which would close
// the dialog before the outcome is known. Focus goes back to the opener on close (ui/return-focus).
import { useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useI18n } from '../i18n/useT';
import { Button } from '../ui/Button';
import { useReturnFocus } from '../ui/return-focus';
import { ExportFailed, ExportSkipped, useExport } from './useExport';

export interface DeleteAllDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** keys.wipeAll (A-AI-KEYS) — resolved before storage is touched. */
  wipeKeys: () => Promise<void>;
  /** storage.wipeAll (A-STO-WIPE). */
  wipeAll: () => Promise<void>;
  /** downloadExport — resolves with the hands the file left out. */
  onExport: () => Promise<number>;
  /** location.replace — injected for tests. */
  reload: (path: string) => void;
}

export function DeleteAllDialog({ open, onOpenChange, wipeKeys, wipeAll, onExport, reload }: DeleteAllDialogProps) {
  const { t } = useI18n();
  const focus = useReturnFocus();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // "Export first": its left-out count and its failure banner sit in the body, above the alert line of the deletion
  // (w5-r4-design-pre §3.2). A failed backup leaves "Delete everything" enabled — the user sees there is no backup and
  // decides; only an export still running holds the deletion back (N-1).
  const exp = useExport(onExport);
  const exportFirst = () => exp.start();
  const confirm = () => {
    setBusy(true);
    setFailed(false);
    wipeKeys()
      .then(wipeAll)
      .then(
        () => reload('/app'),
        () => {
          setBusy(false);
          setFailed(true);
        },
      );
  };
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(o) => {
        if (busy) return; // no closing while the deletion runs
        setFailed(false);
        if (!o) exp.reset();
        onOpenChange(o);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="motion-fade-in fixed inset-0 z-(--z-dialog) bg-background/70" />
        <AlertDialog.Content
          data-testid="S-02.wipeDialog"
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          data-motion="scale"
          className="motion-dialog fixed top-1/2 left-1/2 z-(--z-dialog) w-[calc(100%-var(--s-8))] max-w-dialog -translate-x-1/2 -translate-y-1/2 rounded-lg bg-raised p-6 shadow-e3"
        >
          <AlertDialog.Title className="text-title-sm font-semibold">{t('wipe.title')}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 flex flex-col gap-2 text-body text-muted-foreground">
              <p className="text-foreground">{t('wipe.items')}</p>
              <p>{t('wipe.body')}</p>
            </div>
          </AlertDialog.Description>
          <div className="mt-3 flex flex-col gap-2 empty:hidden">
            <ExportSkipped count={exp.skipped} testId="S-02.wipeExportSkipped" />
            <ExportFailed failure={exp.failure} testId="S-02.wipeExportErr" />
          </div>
          <p role="alert" className="mt-3 text-small text-critical" data-testid="S-02.wipeError">
            {failed ? t('wipe.err') : null}
          </p>
          <div className="mt-6 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={busy} data-testid="S-02.wipeCancel">
                {t('common.cancel')}
              </Button>
            </AlertDialog.Cancel>
            <Button onClick={exportFirst} loading={exp.exporting} disabled={busy} data-testid="S-02.wipeExport">
              {t('wipe.exportFirst')}
            </Button>
            {/* N-1 (Thomas 4-3 r2): not while "Export first" runs — the backup's outcome (left out, failed) is seen first. */}
            <Button variant="danger" onClick={confirm} loading={busy} disabled={exp.exporting} data-testid="S-02.wipeConfirm">
              {t('wipe.cta')}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
