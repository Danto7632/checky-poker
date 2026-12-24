// Sheet (components.md 1.8): bottom sheet below 768 px; from 768 px a right side sheet (440), or a centred modal (520)
// for a form (`variant="modal"`, R-01 Open a room). Radix Dialog gives
// role="dialog", aria-modal, focus trap and Esc / outside click to close. A visible close button is the non-drag
// alternative (WCAG 2.5.7).
// M-SHEET (theme.css .motion-sheet): in from the bottom below 768 px, from the right above it, the form modal like a
// dialog. Radix keeps a closing sheet mounted until its exit animation ends.
// Focus return to the opener (1.8): this sheet is opened from outside (controlled `open`, e.g. TableHud's menu
// button), so every close — Esc, the close button, a row that closes it (lead review 4 D-R3-2 added Keep playing) —
// gives focus back to the element that had it when the sheet opened, unless focus already went elsewhere (Leave table
// opens its confirmation, which focuses Stay). The rule is shared with ConfirmDialog (ui/return-focus.ts).
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useReturnFocus } from './return-focus';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  closeLabel: string;
  children: ReactNode;
  testId?: string | undefined;
  /** 'side' (default): right side sheet from 768 px. 'modal': centred 520 px dialog from 768 px (forms). */
  variant?: 'side' | 'modal';
}

const PLACE = {
  side: 'md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-110 md:rounded-none',
  modal: 'md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[min(var(--container-gate),calc(100%-var(--s-8)))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-lg',
} as const;

export function Sheet({ open, onOpenChange, title, closeLabel, children, testId, variant = 'side' }: SheetProps) {
  const focus = useReturnFocus();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="motion-overlay fixed inset-0 z-(--z-sheet) bg-background/70" />
        <Dialog.Content
          data-testid={testId}
          aria-describedby={undefined}
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          data-motion="move"
          data-variant={variant}
          className={`motion-sheet fixed inset-x-0 bottom-0 z-(--z-sheet) flex max-h-(--sheet-max-h) flex-col rounded-t-lg bg-surface shadow-e3 ${PLACE[variant]}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
            <Dialog.Title className="text-title-sm font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label={closeLabel}>
              <X aria-hidden="true" width={20} height={20} />
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto px-4 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
