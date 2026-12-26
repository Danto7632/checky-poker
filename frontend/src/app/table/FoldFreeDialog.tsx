// FoldFreeDialog (play comfort 8): folding when checking costs nothing asks once — "You can check for free" with
// Check (safe, focused first) and Fold anyway. Esc or the overlay only closes it and sends nothing.
// Built on Radix AlertDialog like ui/Dialog's ConfirmDialog, because here the safe button acts too (it checks).
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import { useReturnFocus } from '../ui/return-focus';

export interface FoldFreeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCheck: () => void;
  onFold: () => void;
}

export function FoldFreeDialog({ open, onOpenChange, onCheck, onFold }: FoldFreeDialogProps) {
  const t = useT();
  const focus = useReturnFocus();
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="motion-fade-in fixed inset-0 z-(--z-dialog) bg-background/70" />
        <AlertDialog.Content
          data-testid="T-12.dialog"
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          data-motion="scale"
          className="motion-dialog fixed inset-x-4 top-1/2 z-(--z-dialog) mx-auto max-w-dialog -translate-y-1/2 rounded-lg bg-raised p-6 shadow-e3"
        >
          <AlertDialog.Title className="text-title-sm font-semibold">{t('comfort.foldFree.title')}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-body text-muted-foreground">{t('comfort.foldFree.body')}</AlertDialog.Description>
          <div className="mt-6 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" onClick={onCheck} data-testid="T-12.check">
                {t('comfort.foldFree.check')}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant="danger" onClick={onFold} data-testid="T-12.fold">
                {t('comfort.foldFree.fold')}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
