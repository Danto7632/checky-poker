// R-08 close the room (ui-spec-entry R-08, US15 AC6, FS-HOST-7). The host cannot leave, only close: the HUD Leave,
// the menu's "Close room…", the E-ENG-INVARIANT exit and an in-app navigation (router blocker, M3A-17) all open this.
// During a hand (format.handInPlay — IN_HAND or CLOSING_AFTER_HAND): two radios, "After this hand (recommended)"
// selected first -> close('after_hand'); "Now — this hand is cancelled…" -> close('now'), and then the confirm
// button turns danger. No hand (WAITING, BETWEEN_HANDS, PAUSED): no radios, "Everyone will see a summary of their
// chips." and the button -> close('now') (nothing is cancelled when no hand runs).
// alertdialog, Cancel focused first (patterns section 4); closing gives focus back to the opener (ui/return-focus).
// Both variants have a description (MS-R1 D-MS1-1): with radios the two choices are the content, so the radio group is
// the AlertDialog.Description — a reader hears the title and both choices before landing on Cancel. Radix AlertDialog
// warns in every build when aria-describedby points nowhere; the Dialog-only `aria-describedby: undefined` escape does
// not apply to it.
// The group is named by aria-labelledby, never aria-label (review N-1): Chrome builds a description from the
// referenced subtree and takes a descendant's aria-label instead of its content, so an aria-label here made the
// description "Close the room?" — the title twice. aria-labelledby is skipped inside that traversal. It points at a
// span inside the Title: the h2 keeps the id Radix gives it (Content's aria-labelledby and its title check use it).
import { useEffect, useId, useState } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as RadioGroup from '@radix-ui/react-radio-group';
import { useT } from '../i18n/useT';
import { Button } from '../ui/Button';
import { useReturnFocus } from '../ui/return-focus';

export type CloseMode = 'after_hand' | 'now';

export interface CloseRoomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A hand is being played (IN_HAND or CLOSING_AFTER_HAND). */
  handInPlay: boolean;
  onClose: (mode: CloseMode) => void;
  /** ux37 item 18: someone could take the room; "Hand over instead" opens the handover sheet. Absent/null = nobody. */
  onHandover?: (() => void) | null | undefined;
}

export function CloseRoomDialog({ open, onOpenChange, handInPlay, onClose, onHandover = null }: CloseRoomDialogProps) {
  const t = useT();
  const focus = useReturnFocus();
  const titleTextId = useId();
  const [mode, setMode] = useState<CloseMode>('after_hand');
  useEffect(() => {
    if (open) setMode('after_hand'); // every opening starts on the recommended choice
  }, [open]);
  const chosen: CloseMode = handInPlay ? mode : 'now';
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="motion-fade-in fixed inset-0 z-(--z-dialog) bg-background/70" />
        <AlertDialog.Content
          data-testid="R-08.dialog"
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          data-motion="scale"
          className="motion-dialog fixed top-1/2 left-1/2 z-(--z-dialog) w-[calc(100%-var(--s-8))] max-w-dialog -translate-x-1/2 -translate-y-1/2 rounded-lg bg-raised p-6 shadow-e3"
        >
          <AlertDialog.Title className="text-title-sm font-semibold">
            <span id={titleTextId}>{t('close.title')}</span>
          </AlertDialog.Title>
          {handInPlay ? (
            <AlertDialog.Description asChild>
              <div className="mt-4">
                <RadioGroup.Root value={mode} onValueChange={(v) => setMode(v === 'now' ? 'now' : 'after_hand')} aria-labelledby={titleTextId} className="flex flex-col gap-2">
                  {(['after_hand', 'now'] as const).map((m) => (
                    <label key={m} className="press flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border-strong px-3 py-2 text-body has-[[data-state=checked]]:border-foreground">
                      <RadioGroup.Item value={m} data-testid={`R-08.${m === 'now' ? 'now' : 'afterHand'}`} className="inline-flex size-5 shrink-0 items-center justify-center rounded-pill border-2 border-border-strong data-[state=checked]:border-foreground">
                        <RadioGroup.Indicator className="block size-2.5 rounded-pill bg-foreground" />
                      </RadioGroup.Item>
                      {t(m === 'now' ? 'close.now' : 'close.afterHand')}
                    </label>
                  ))}
                </RadioGroup.Root>
              </div>
            </AlertDialog.Description>
          ) : (
            <AlertDialog.Description asChild>
              <p className="mt-2 text-body text-muted-foreground">{t('close.noHand')}</p>
            </AlertDialog.Description>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialog.Cancel>
            {onHandover !== null ? (
              <Button variant="ghost" onClick={onHandover} data-testid="R-08.handover">
                {t('handover.instead')}
              </Button>
            ) : null}
            <AlertDialog.Action asChild>
              <Button variant={chosen === 'now' && handInPlay ? 'danger' : 'primary'} onClick={() => onClose(chosen)} data-testid="R-08.confirm">
                {t('close.cta')}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
