// ImportResultDialog (components.md 8, ui-spec S-02, US36, FS-DATA-2): how an import ended.
//   ok     "Hands imported: {added}. Already in this browser and skipped: {skipped}." (skipped = skippedDuplicate)
//   error  the code's sentence (E-STO-IMPORT-FORMAT / NEWER / CORRUPT, or E-STO-QUOTA) + "Nothing was changed." — import
//          is all or nothing (A-STO-IMPORT), so that line is always true when it rejects
// A plain dialog (information, not a choice): the sentence is its title, focus starts on Close and returns to the
// opener ("Import…") when it closes.
import * as Dialog from '@radix-ui/react-dialog';
import type { ImportReport } from '@/storage';
import { useI18n } from '../i18n/useT';
import { formatInt } from '../table/format';
import { Button } from '../ui/Button';
import { useReturnFocus } from '../ui/return-focus';

export type ImportOutcome = { ok: true; report: ImportReport } | { ok: false; code: string };

const KNOWN = new Set(['E-STO-IMPORT-FORMAT', 'E-STO-IMPORT-NEWER', 'E-STO-IMPORT-CORRUPT', 'E-STO-QUOTA']);

export function ImportResultDialog({ outcome, onClose }: { outcome: ImportOutcome | null; onClose: () => void }) {
  const { t, td, lang } = useI18n();
  const focus = useReturnFocus();
  const title =
    outcome === null
      ? ''
      : outcome.ok
        ? t('data.import.ok', { added: formatInt(outcome.report.added, lang), skipped: formatInt(outcome.report.skippedDuplicate, lang) })
        : td(`err.${KNOWN.has(outcome.code) ? outcome.code : 'E-STO-IMPORT-CORRUPT'}`);
  return (
    <Dialog.Root open={outcome !== null} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="motion-fade-in fixed inset-0 z-(--z-dialog) bg-background/70" />
        <Dialog.Content
          data-testid="S-02.importResult"
          // With a description (errors) Radix links it; without one the dialog is named by its title only.
          {...(outcome !== null && !outcome.ok ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          data-motion="scale"
          className="motion-dialog fixed top-1/2 left-1/2 z-(--z-dialog) w-[calc(100%-var(--s-8))] max-w-dialog -translate-x-1/2 -translate-y-1/2 rounded-lg bg-raised p-6 shadow-e3"
        >
          <Dialog.Title className="text-body font-semibold" data-testid="S-02.importMessage">
            {title}
          </Dialog.Title>
          {outcome !== null && !outcome.ok ? (
            <Dialog.Description className="mt-2 text-body text-muted-foreground" data-testid="S-02.importUnchanged">
              {t('data.import.unchanged')}
            </Dialog.Description>
          ) : null}
          <div className="mt-6 flex justify-end">
            <Dialog.Close asChild>
              <Button variant="primary" data-testid="S-02.importClose">
                {t('common.close')}
              </Button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
